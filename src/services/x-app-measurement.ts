import type { paths } from '@/types/api.generated'
import { customDecoder, decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { authReady, getAuthToken, tokenUserId } from '@/utils/auth-token'
import { isAndroidNative, isNativeBridge } from '@/utils/capacitor'
import { isDemoMode } from '@/utils/demo'
import { installReferrerCapability as installInfo } from '@/utils/install-referrer-capability'
import { isAnalyticsCaptureBuild } from '@/utils/posthog-setup'
import { captureSessionFence } from '@/utils/session-fence'

// Direct X app events, TASK-25637. The API owns eligibility, identifiers and
// delivery, and enforces every rule; no X token lives here. The app reports
// the Android install once, enrols once at sign-up, and flips the preference.
const INSTALL_KEY = 'peanut.x-app-events.installation'
// The API never accepts a new install report older than this (policy.ts INSTALL_MAX_AGE_MS),
// and never binds an install older than ENROLLMENT_WINDOW_MS to an account.
const INSTALL_REPORT_WINDOW_MS = 24 * 60 * 60_000
const ENROLLMENT_WINDOW_MS = 7 * 24 * 60 * 60_000
const PREFERENCE_PATH = '/users/me/ad-measurement'

export type AdMeasurement = paths['/users/me/ad-measurement']['get']['responses'][200]['content']['application/json']
// `enrol` names the user whose sign-up enrollment has not been answered yet.
type StoredInstall = { id: string; accepted: boolean; enrol?: string }

export const supportsXAppMeasurement = () =>
    isAndroidNative() && isNativeBridge() && isAnalyticsCaptureBuild() && !isDemoMode()

const meta = (route: string, method: string) => ({ route, method, fallbackMessage: 'App measurement request failed' })
// The generated runtime validators cover 200/201; this endpoint acknowledges with 202.
const installReceipt = customDecoder('POST /app-events/install', (value) =>
    value && typeof value === 'object' && 'accepted' in value && typeof value.accepted === 'boolean'
        ? { accepted: value.accepted }
        : null
)
const preferenceDecoders = {
    GET: openApiDecoder('GET /users/me/ad-measurement'),
    PUT: openApiDecoder('PUT /users/me/ad-measurement'),
}

let registering: Promise<string | null> | null = null

/**
 * The installation id the API accepted, reporting the install at most once.
 * Never throws. Web, iOS, preview builds and binaries without the native
 * method get null and make no request.
 */
export function startXAppMeasurement(): Promise<string | null> {
    if (!supportsXAppMeasurement()) return Promise.resolve(null)
    registering ??= registerInstall()
        .catch(() => null)
        .then((id) => {
            // Only an accepted install is final; anything else is tried again on the next call.
            if (!id) registering = null
            return id
        })
    return registering
}

async function registerInstall(): Promise<string | null> {
    const { Preferences } = await import('@capacitor/preferences')
    const stored = parseStoredInstall((await Preferences.get({ key: INSTALL_KEY })).value)
    if (stored?.accepted) {
        if (stored.enrol) void resendSignup(stored.enrol, stored.id).catch(() => undefined)
        return stored.id
    }
    const { installedAt } = await installInfo.call('getInstallInfo', undefined, () => ({ installedAt: null }))
    // Settled without a request: an old binary, or an install the API can no longer use. A stored id was
    // already offered, and the API answers a known id whatever its age, so it retries until it cannot bind.
    if (!installedAt || installedAt < Date.now() - (stored ? ENROLLMENT_WINDOW_MS : INSTALL_REPORT_WINDOW_MS))
        return null
    const id = stored?.id ?? crypto.randomUUID()
    if (!stored) {
        const config = await decodeApiResponseOrThrow(
            await apiFetch('/app-events/config', { includeAuth: false, redactTelemetry: true }),
            openApiDecoder('GET /app-events/config'),
            meta('/app-events/config', 'GET')
        )
        // An update of an app installed before the rollout is never a new install.
        if (!config.enabled || !config.startedAt || !(installedAt >= Date.parse(config.startedAt))) return null
        // Persist before the request, so a lost response retries the same installation.
        await saveInstall({ id, accepted: false })
    }
    const { accepted } = await decodeApiResponseOrThrow(
        await apiFetch('/app-events/install', {
            method: 'POST',
            includeAuth: false,
            redactTelemetry: true,
            body: JSON.stringify({
                installationId: id,
                installedAt: new Date(installedAt).toISOString(),
                platform: 'ANDROID',
            }),
        }),
        installReceipt,
        meta('/app-events/install', 'POST')
    )
    if (!accepted) return null
    await saveInstall({ id, accepted: true })
    return id
}

async function saveInstall(install: StoredInstall): Promise<void> {
    const { Preferences } = await import('@capacitor/preferences')
    await Preferences.set({ key: INSTALL_KEY, value: JSON.stringify(install) })
}

function parseStoredInstall(value: string | null): StoredInstall | null {
    try {
        const parsed: unknown = JSON.parse(value ?? 'null')
        if (parsed && typeof parsed === 'object' && 'id' in parsed && typeof parsed.id === 'string')
            return {
                id: parsed.id,
                accepted: 'accepted' in parsed && parsed.accepted === true,
                ...('enrol' in parsed && typeof parsed.enrol === 'string' ? { enrol: parsed.enrol } : {}),
            }
    } catch {
        // An unreadable value starts a new installation.
    }
    return null
}

/** The stored choice and whether it can be turned on now. Throws when unknown (offline, or an API without the route). */
export async function getAdMeasurement(userId: string): Promise<AdMeasurement> {
    const installationId = await startXAppMeasurement()
    return preferenceRequest(userId, 'GET', installationId ? `?installationId=${installationId}` : '')
}

/** The user's own switch, on any client. Answers with the stored state: a refused opt-in is a state, not an error. */
export async function setAdMeasurement(userId: string, enabled: boolean): Promise<AdMeasurement> {
    const installationId = enabled ? await startXAppMeasurement() : null
    return preferenceRequest(userId, 'PUT', '', {
        enabled,
        source: 'settings',
        ...(installationId ? { installationId } : {}),
    })
}

/**
 * Default-on enrollment when an Android sign-up completes. Fire and forget: it
 * never throws or delays sign-up. Until the API answers, the installation key
 * names the user, and a later cold start with that user signed in sends it again;
 * on the server a stored choice always wins, so a repeat is harmless.
 */
export async function logXSignup(userId: string): Promise<void> {
    try {
        const id = await startXAppMeasurement()
        if (!id) return
        await saveInstall({ id, accepted: true, enrol: userId })
        await enrol(userId, id)
    } catch {
        // Retried on a later cold start.
    }
}

async function resendSignup(userId: string, id: string): Promise<void> {
    await authReady()
    if (tokenUserId(getAuthToken()) === userId) await enrol(userId, id)
}

async function enrol(userId: string, id: string): Promise<void> {
    await preferenceRequest(userId, 'PUT', '', { enabled: true, installationId: id, source: 'signup' })
    await saveInstall({ id, accepted: true })
}

async function preferenceRequest(
    userId: string,
    method: 'GET' | 'PUT',
    query: string,
    body?: object
): Promise<AdMeasurement> {
    // Never read or write another account's choice after a session change.
    const fence = captureSessionFence(userId)
    if (fence.ready) await fence.ready
    const response = await apiFetch(PREFERENCE_PATH + query, {
        method,
        redactTelemetry: true,
        beforeDispatch: fence.current,
        ...(body && { body: JSON.stringify(body) }),
    })
    return decodeApiResponseOrThrow<AdMeasurement>(response, preferenceDecoders[method], meta(PREFERENCE_PATH, method))
}
