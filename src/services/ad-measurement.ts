import { ApiError } from '@/services/api-error'
import type { paths } from '@/types/api.generated'
import { customDecoder, decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { authReady, getAuthToken, tokenUserId } from '@/utils/auth-token'
import { isAndroidNative, isIOSNative, isNativeBridge } from '@/utils/capacitor'
import { isDemoMode } from '@/utils/demo'
import { installReferrerCapability as installInfo } from '@/utils/install-referrer-capability'
import { type AttResult, getAdServicesAttributionToken } from '@/utils/ios-attribution'
import { isAnalyticsCaptureBuild } from '@/utils/posthog-setup'
import { captureSessionFence } from '@/utils/session-fence'
import { getIosFirstLaunchAt } from '@/utils/skan-conversion'

// Unified Android ad measurement (TASK-25637). The API owns eligibility,
// identifiers and delivery, and enforces every rule; no ad-network token lives
// here. The app reports the Android install once, enrols once at sign-up, and
// flips the preference.
const INSTALL_KEY = 'peanut.ad-measurement.installation'
// The API never accepts a new install report older than this (policy.ts INSTALL_MAX_AGE_MS),
// and never binds an install older than ENROLLMENT_WINDOW_MS to an account.
const INSTALL_REPORT_WINDOW_MS = 24 * 60 * 60_000
const ENROLLMENT_WINDOW_MS = 7 * 24 * 60 * 60_000
const PREFERENCE_PATH = '/users/me/ad-measurement'
// An accepted iOS install whose Apple Search Ads lookup failed transiently is reported again on a
// later launch with a fresh AdServices token, at most this often, within this long of the failure.
const ASA_RETRY_MAX_ATTEMPTS = 3
const ASA_RETRY_WINDOW_MS = 24 * 60 * 60_000

export type AdMeasurement = paths['/users/me/ad-measurement']['get']['responses'][200]['content']['application/json']
// The one stored key, on every client: the Android installation, and per user the preference the API
// has not answered yet. Keyed by user, so one account's choice never erases another's on a shared device.
// An opt-out always replaces a pending sign-up enrollment.
// asaRetry: iOS only, while the API answers appleSearchAdsRetryable for the accepted install.
type AsaRetry = { attempts: number; since: number }
type Stored = {
    id?: string
    accepted?: boolean
    metaAppId?: string
    pending?: Record<string, boolean>
    asaRetry?: AsaRetry
}

export const supportsAdMeasurement = () =>
    isAndroidNative() && isNativeBridge() && isAnalyticsCaptureBuild() && !isDemoMode()

export const supportsIosAdMeasurement = () =>
    isIOSNative() && isNativeBridge() && isAnalyticsCaptureBuild() && !isDemoMode()

const meta = (route: string, method: string) => ({ route, method, fallbackMessage: 'App measurement request failed' })
// The generated runtime validators cover 200/201; this endpoint acknowledges with 202.
// installationId is the API's canonical id: an earlier report of the same install keeps its own.
const installReceipt = customDecoder('POST /app-events/install', (value) =>
    value && typeof value === 'object' && 'accepted' in value && typeof value.accepted === 'boolean'
        ? {
              accepted: value.accepted,
              installationId:
                  'installationId' in value && typeof value.installationId === 'string'
                      ? value.installationId
                      : undefined,
              // Optional: an older API never sends it.
              appleSearchAdsRetryable: 'appleSearchAdsRetryable' in value && value.appleSearchAdsRetryable === true,
          }
        : null
)
const preferenceDecoders = {
    GET: openApiDecoder('GET /users/me/ad-measurement'),
    PUT: openApiDecoder('PUT /users/me/ad-measurement'),
}

let registering: Promise<string | null> | null = null
let registeringIos: Promise<string | null> | null = null
// A refusal or a 429 holds until the next launch: the API caps install reports per IP, and every repeat counts.
let refused = false
let refusedIos = false
let storing: Promise<unknown> = Promise.resolve()
let writing: Promise<unknown> = Promise.resolve()

/**
 * Fetches `/app-events/config` to check whether ad measurement is enabled in the caller's country
 * (returns `enabled: false` in EU/EEA/UK/CH where GDPR consent applies). Never throws.
 */
export async function isAdMeasurementRegionEnabled(): Promise<boolean> {
    try {
        const config = await decodeApiResponseOrThrow(
            await apiFetch('/app-events/config', { includeAuth: false, redactTelemetry: true }),
            openApiDecoder('GET /app-events/config'),
            meta('/app-events/config', 'GET')
        )
        return config.enabled === true
    } catch {
        return false
    }
}

/**
 * Silently reports the native iOS first open along with the Apple Search Ads (AdServices)
 * attribution token (no ATT prompt required). Runs at most once per launch and never throws.
 * The install is reported once; it is reported again only to retry a transient Apple lookup failure.
 */
export function startIosInstallAttribution(): Promise<string | null> {
    if (!supportsIosAdMeasurement()) return Promise.resolve(null)
    registeringIos ??= registerIosInstall()
        .catch((error) => {
            if (error instanceof ApiError && error.status === 429) refusedIos = true
            return null
        })
        .then((id) => {
            if (!id && !refusedIos) registeringIos = null
            return id
        })
    return registeringIos
}

async function registerIosInstall(): Promise<string | null> {
    const stored = await readStored()
    if (stored.id && stored.accepted) return retryIosAppleSearchAds(stored.id, stored.asaRetry)

    const [firstLaunchIso, appleAttributionToken] = await Promise.all([
        getIosFirstLaunchAt(),
        getAdServicesAttributionToken(),
    ])
    const installedAtMs = firstLaunchIso ? Date.parse(firstLaunchIso) : Date.now()
    if (
        Number.isNaN(installedAtMs) ||
        installedAtMs < Date.now() - (stored.id ? ENROLLMENT_WINDOW_MS : INSTALL_REPORT_WINDOW_MS)
    ) {
        return null
    }

    const id = stored.id ?? crypto.randomUUID()
    if (!stored.id) {
        const config = await decodeApiResponseOrThrow(
            await apiFetch('/app-events/config', { includeAuth: false, redactTelemetry: true }),
            openApiDecoder('GET /app-events/config'),
            meta('/app-events/config', 'GET')
        )
        if (!config.enabled || !config.startedAt || !(installedAtMs >= Date.parse(config.startedAt))) return null
        await updateStored((s) => ({ ...s, id, accepted: false }))
    }

    const receipt = await reportIosInstall(id, installedAtMs, appleAttributionToken)
    if (!receipt.accepted) {
        refusedIos = true
        return null
    }
    const canonical = receipt.installationId ?? id
    const asaRetry = receipt.appleSearchAdsRetryable ? { attempts: 0, since: Date.now() } : undefined
    await updateStored((s) => ({ ...s, id: canonical, accepted: true, asaRetry }))
    return canonical
}

function reportIosInstall(id: string, installedAtMs: number, appleAttributionToken: string | null) {
    return apiFetch('/app-events/install', {
        method: 'POST',
        includeAuth: false,
        redactTelemetry: true,
        body: JSON.stringify({
            installationId: id,
            installedAt: new Date(installedAtMs).toISOString(),
            platform: 'IOS',
            userAgent: navigator.userAgent,
            ...(appleAttributionToken ? { appleAttributionToken } : {}),
        }),
    }).then((response) => decodeApiResponseOrThrow(response, installReceipt, meta('/app-events/install', 'POST')))
}

/**
 * Reports an accepted iOS install again with a fresh AdServices token, so the API backfills
 * the Apple Search Ads attribution its earlier lookup missed. Stops once the API stops asking,
 * after ASA_RETRY_MAX_ATTEMPTS reports, or ASA_RETRY_WINDOW_MS after the failure. Returns the id
 * whatever the retry does: the install itself is already accepted.
 */
async function retryIosAppleSearchAds(id: string, retry: AsaRetry | undefined): Promise<string> {
    if (!retry) return id
    if (retry.attempts >= ASA_RETRY_MAX_ATTEMPTS || Date.now() - retry.since >= ASA_RETRY_WINDOW_MS) {
        await updateStored((s) => ({ ...s, asaRetry: undefined }))
        return id
    }
    const [firstLaunchIso, appleAttributionToken] = await Promise.all([
        getIosFirstLaunchAt(),
        getAdServicesAttributionToken(),
    ])
    if (!appleAttributionToken) return id
    const installedAtMs = firstLaunchIso ? Date.parse(firstLaunchIso) : Number.NaN
    // Counted before the request, so a report that fails or never returns still uses an attempt.
    await updateStored((s) => ({ ...s, asaRetry: { ...retry, attempts: retry.attempts + 1 } }))
    try {
        const receipt = await reportIosInstall(
            id,
            Number.isNaN(installedAtMs) ? Date.now() : installedAtMs,
            appleAttributionToken
        )
        if (receipt.accepted && !receipt.appleSearchAdsRetryable) {
            await updateStored((s) => ({ ...s, asaRetry: undefined }))
        }
    } catch {
        // A later launch tries again within the cap.
    }
    return id
}

/**
 * Persists the user's iOS ATT decision (and IDFA ONLY when `status === 'authorized'`)
 * to `PUT /users/me/ad-measurement`. Never throws; returns null on failure.
 */
export async function persistIosAttPreference(userId: string, result: AttResult): Promise<AdMeasurement | null> {
    try {
        const installationId = (await readStored()).id ?? (await startIosInstallAttribution())
        const authorized = result.status === 'authorized'
        return await queueWrite(() =>
            preferenceRequest(userId, 'PUT', '', {
                enabled: authorized,
                source: 'att',
                attStatus: result.status,
                ...(authorized && result.idfa ? { idfa: result.idfa } : {}),
                ...(installationId ? { installationId } : {}),
                userAgent: navigator.userAgent,
            })
        )
    } catch {
        return null
    }
}

/**
 * The installation id the API accepted, reporting the install at most once.
 * Never throws. Web, iOS, preview builds and binaries without the native
 * method get null and make no request.
 */
export function startAdMeasurement(): Promise<string | null> {
    if (!supportsAdMeasurement()) return Promise.resolve(null)
    registering ??= registerInstall()
        .catch((error) => {
            if (error instanceof ApiError && error.status === 429) refused = true
            return null
        })
        .then((id) => {
            // Only an accepted install or a refusal is final this launch; anything else is tried again on the next call.
            if (!id && !refused) registering = null
            return id
        })
    return registering
}

async function registerInstall(): Promise<string | null> {
    const stored = await readStored()
    if (stored.id && stored.accepted) return stored.id
    const [info, playRef] = await Promise.all([
        installInfo.call('getInstallInfo', undefined, () => ({ installedAt: null })),
        installInfo.call('getReferrer', undefined, () => ({ referrer: null })),
    ])
    const { installedAt, advertisingIdState = 'unknown', advertisingId } = info
    // Settled without a request: an old binary, or an install the API can no longer use. A stored id was
    // already offered, and the API answers a known id whatever its age, so it retries until it cannot bind.
    if (!installedAt || installedAt < Date.now() - (stored.id ? ENROLLMENT_WINDOW_MS : INSTALL_REPORT_WINDOW_MS))
        return null
    const id = stored.id ?? crypto.randomUUID()
    let metaAppId: string | null = stored.metaAppId ?? null
    if (!stored.id) {
        const config = await decodeApiResponseOrThrow(
            await apiFetch('/app-events/config', { includeAuth: false, redactTelemetry: true }),
            openApiDecoder('GET /app-events/config'),
            meta('/app-events/config', 'GET')
        )
        // An update of an app installed before the rollout is never a new install.
        if (!config.enabled || !config.startedAt || !(installedAt >= Date.parse(config.startedAt))) return null
        metaAppId = typeof config.metaAppId === 'string' && config.metaAppId.length > 0 ? config.metaAppId : null
        // Persist before the request (including metaAppId), so a lost response retries with the same Meta lookup.
        await updateStored((s) => ({ ...s, id, accepted: false, ...(metaAppId ? { metaAppId } : {}) }))
    }
    const metaRef = metaAppId
        ? await installInfo.call('getMetaInstallReferrer', { appId: metaAppId }, () => ({ installReferrer: null }))
        : null
    const playInstallReferrer =
        typeof playRef?.referrer === 'string' && playRef.referrer.length > 0 ? playRef.referrer : undefined
    const playReferrerClickTimestampSeconds =
        typeof playRef?.referrerClickTimestampSeconds === 'number' && playRef.referrerClickTimestampSeconds > 0
            ? playRef.referrerClickTimestampSeconds
            : undefined
    const playInstallBeginTimestampSeconds =
        typeof playRef?.installBeginTimestampSeconds === 'number' && playRef.installBeginTimestampSeconds > 0
            ? playRef.installBeginTimestampSeconds
            : undefined
    const metaInstallReferrer =
        metaRef && typeof metaRef.installReferrer === 'string' && metaRef.installReferrer.length > 0
            ? {
                  installReferrer: metaRef.installReferrer,
                  ...(typeof metaRef.actualTimestamp === 'number' && { actualTimestamp: metaRef.actualTimestamp }),
                  ...(typeof metaRef.isCt === 'number' && { isCt: metaRef.isCt }),
                  ...(metaRef.provider && { provider: metaRef.provider }),
              }
            : undefined

    const receipt = await decodeApiResponseOrThrow(
        await apiFetch('/app-events/install', {
            method: 'POST',
            includeAuth: false,
            redactTelemetry: true,
            body: JSON.stringify({
                installationId: id,
                installedAt: new Date(installedAt).toISOString(),
                platform: 'ANDROID',
                // The WebView's own user agent: this tokenless request goes over native HTTP first, which sends Dalvik's.
                userAgent: navigator.userAgent,
                // 'none' (deleted or limited) and 'unknown' (the read failed) tell the API why no ID came.
                advertisingIdState,
                ...(advertisingIdState === 'present' && advertisingId && { advertisingId }),
                ...(playInstallReferrer && { playInstallReferrer }),
                ...(playReferrerClickTimestampSeconds !== undefined && { playReferrerClickTimestampSeconds }),
                ...(playInstallBeginTimestampSeconds !== undefined && { playInstallBeginTimestampSeconds }),
                ...(metaInstallReferrer && { metaInstallReferrer }),
            }),
        }),
        installReceipt,
        meta('/app-events/install', 'POST')
    )
    if (!receipt.accepted) {
        refused = true
        return null
    }
    const canonical = receipt.installationId ?? id
    await updateStored((s) => {
        const { metaAppId: _done, ...rest } = s
        return { ...rest, id: canonical, accepted: true }
    })
    return canonical
}

async function readStored(): Promise<Stored> {
    const { Preferences } = await import('@capacitor/preferences')
    try {
        const parsed = JSON.parse((await Preferences.get({ key: INSTALL_KEY })).value ?? '{}')
        const { id, accepted, metaAppId, pending, asaRetry } = parsed && typeof parsed === 'object' ? parsed : {}
        const choices = Object.entries(pending && typeof pending === 'object' ? pending : {}).filter(
            (choice): choice is [string, boolean] => typeof choice[1] === 'boolean'
        )
        return {
            ...(typeof id === 'string' && { id, accepted: accepted === true }),
            ...(typeof metaAppId === 'string' && metaAppId.length > 0 && { metaAppId }),
            ...(choices.length > 0 && { pending: Object.fromEntries(choices) }),
            ...(isAsaRetry(asaRetry) && { asaRetry }),
        }
    } catch {
        // An unreadable value starts a new installation.
        return {}
    }
}

function isAsaRetry(value: unknown): value is AsaRetry {
    if (!value || typeof value !== 'object') return false
    const { attempts, since } = value as Record<string, unknown>
    return Number.isInteger(attempts) && Number.isFinite(since)
}

/** Writes one change at a time, so a read-modify-write never loses another one. */
function updateStored(change: (stored: Stored) => Stored): Promise<void> {
    const write = storing.then(async () => {
        const { Preferences } = await import('@capacitor/preferences')
        await Preferences.set({ key: INSTALL_KEY, value: JSON.stringify(change(await readStored())) })
    })
    storing = write.catch(() => undefined)
    return write
}

/** Stores or (with `undefined`) forgets one user's pending preference, leaving every other user's. */
function withPending(stored: Stored, userId: string, enabled: boolean | undefined): Stored {
    const { [userId]: _replaced, ...others } = stored.pending ?? {}
    const pending = enabled === undefined ? others : { ...others, [userId]: enabled }
    return { ...stored, pending: Object.keys(pending).length > 0 ? pending : undefined }
}

/** Forgets a pending preference once the API answered it, unless a newer one replaced it. */
const settle = (userId: string, enabled: boolean) =>
    updateStored((s) => (s.pending?.[userId] === enabled ? withPending(s, userId, undefined) : s))

/** The stored choice and whether it can be turned on now. Throws when unknown (offline, or an API without the route). */
export async function getAdMeasurement(userId: string): Promise<AdMeasurement> {
    const installationId = await startAdMeasurement()
    const [answer, { pending }] = await Promise.all([
        preferenceRequest(userId, 'GET', installationId ? `?installationId=${installationId}` : ''),
        readStored(),
    ])
    // An opt-out the API has not answered yet already counts.
    return pending?.[userId] === false ? { ...answer, enabled: false } : answer
}

/** Sends preference writes one at a time in call order, so the latest choice always lands last. */
function queueWrite<T>(write: () => Promise<T>): Promise<T> {
    const next = writing.then(write)
    writing = next.catch(() => undefined)
    return next
}

/** The user's own switch, on any client. Answers with the stored state: a refused opt-in is a state, not an error. */
export function setAdMeasurement(userId: string, enabled: boolean): Promise<AdMeasurement> {
    // Persist an opt-out before the request, so a lost one is sent again; this user's opt-in withdraws it.
    // Storage is best effort here: a browser that blocks it still gets the request.
    const stored = updateStored((s) => withPending(s, userId, enabled ? undefined : false)).catch(() => undefined)
    return queueWrite(async () => {
        await stored
        return sendSetting(userId, enabled)
    })
}

async function sendSetting(userId: string, enabled: boolean): Promise<AdMeasurement> {
    const installationId = enabled ? await startAdMeasurement() : null
    const answer = await preferenceRequest(userId, 'PUT', '', {
        enabled,
        source: 'settings',
        ...(installationId ? { installationId, userAgent: navigator.userAgent } : {}),
    })
    if (!enabled) await settle(userId, false).catch(() => undefined)
    return answer
}

/** Sends an unanswered preference again, only while its own user is signed in. Never throws. */
export async function resendPendingPreference(): Promise<void> {
    try {
        if (!(await readStored()).pending) return
        await authReady()
        const userId = tokenUserId(getAuthToken())
        const enabled = userId ? (await readStored()).pending?.[userId] : undefined
        if (!userId || enabled === undefined) return
        if (!enabled) {
            // In write order, and dropped when a newer choice replaced or withdrew it while it waited.
            await queueWrite(async () => {
                await storing
                if ((await readStored()).pending?.[userId] === false) await sendSetting(userId, false)
            })
            return
        }
        // Waits for the install report this launch makes, so an enrollment stored before it was accepted goes out.
        const id = await startAdMeasurement()
        if (id) await enrol(userId, id)
    } catch {
        // Sent again on the next launch or reconnect.
    }
}

/**
 * Default-on enrollment as soon as an Android account exists. Fire and forget: it
 * never throws or delays sign-up. It is stored first and stays pending for the user
 * until the API answers, also while the install report is not accepted yet; a later
 * launch with that user signed in sends it again. On the server a stored choice
 * always wins, so a repeat is harmless.
 */
export async function logAdSignup(userId: string): Promise<void> {
    try {
        if (!supportsAdMeasurement()) return
        await updateStored((s) => (s.pending?.[userId] === false ? s : withPending(s, userId, true)))
        const id = await startAdMeasurement()
        if (id) await enrol(userId, id)
    } catch {
        // Retried on a later cold start.
    }
}

function enrol(userId: string, id: string): Promise<void> {
    // On the server a stored choice wins over a sign-up enrollment, so this one only keeps its place in line.
    return queueWrite(async () => {
        // The body names the WebView's user agent: a rejected WebView fetch is retried over native HTTP, which sends Dalvik's.
        await preferenceRequest(userId, 'PUT', '', {
            enabled: true,
            installationId: id,
            source: 'signup',
            userAgent: navigator.userAgent,
        })
        await settle(userId, true)
    })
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
        ...(isIOSNative() && { headers: { 'x-peanut-client-platform': 'ios' } }),
        ...(body && { body: JSON.stringify(body) }),
    })
    return decodeApiResponseOrThrow<AdMeasurement>(response, preferenceDecoders[method], meta(PREFERENCE_PATH, method))
}
