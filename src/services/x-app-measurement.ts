import type { paths } from '@/types/api.generated'
import { customDecoder, decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { isAndroidNative, isNativeBridge } from '@/utils/capacitor'
import { isDemoMode } from '@/utils/demo'
import { installReferrerCapability as installInfo } from '@/utils/install-referrer-capability'
import { isAnalyticsCaptureBuild } from '@/utils/posthog-setup'
import { captureSessionFence } from '@/utils/session-fence'

// Direct X app events, TASK-25637. The API owns country/rollout eligibility,
// identifiers, event delivery and the settled-deposit event. No X token lives here.
const INSTALLATION_KEY = 'peanut.x-app-events.installation'
const optOutKey = (userId: string) => `peanut.x-app-events.opt-out.${userId}`
const pendingKey = (userId: string) => `peanut.x-app-events.pending.${userId}`
const preferences = async () => (await import('@capacitor/preferences')).Preferences
const queues = new Map<string, Promise<boolean>>()
const revisions = new Map<string, number>()
let installation: Promise<string | null> | null = null

export const supportsXAppMeasurement = () =>
    isAndroidNative() && isNativeBridge() && isAnalyticsCaptureBuild() && !isDemoMode()

type InstallReceipt = paths['/app-events/install']['post']['responses'][202]['content']['application/json']
// The generated runtime validators cover 200/201; this endpoint acknowledges with 202.
const installReceiptDecoder = customDecoder<InstallReceipt>('POST /app-events/install', (value) => {
    if (!value || typeof value !== 'object' || !('accepted' in value) || typeof value.accepted !== 'boolean')
        return null
    return { accepted: value.accepted }
})
const decodeMeta = (route: string, method = 'GET') => ({
    route,
    method,
    fallbackMessage: 'App measurement request failed',
})

/** Safe on old binaries: a missing native method produces no install event. */
export function startXAppMeasurement(): Promise<string | null> {
    if (!supportsXAppMeasurement()) return Promise.resolve(null)
    installation ??= registerInstall().catch(() => {
        installation = null
        return null
    })
    return installation
}

async function registerInstall(): Promise<string | null> {
    const config = await decodeApiResponseOrThrow(
        await apiFetch('/app-events/config', { includeAuth: false, redactTelemetry: true }),
        openApiDecoder('GET /app-events/config'),
        decodeMeta('/app-events/config')
    )
    if (config.enabled !== true || typeof config.startedAt !== 'string') return null
    const rollout = Date.parse(config.startedAt)
    const { installedAt } = await installInfo.call('getInstallInfo', undefined, () => ({ installedAt: null }))
    if (!Number.isFinite(rollout) || !installedAt || installedAt < rollout || installedAt > Date.now()) return null
    const Preferences = await preferences()
    let id = (await Preferences.get({ key: INSTALLATION_KEY })).value
    if (!id) {
        id = crypto.randomUUID()
        // Persist before the request. A lost response retries the same install.
        await Preferences.set({ key: INSTALLATION_KEY, value: id })
    }
    const body = await decodeApiResponseOrThrow(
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
        installReceiptDecoder,
        decodeMeta('/app-events/install', 'POST')
    )
    return body.accepted === true ? id : null
}

export async function getAdMeasurement(userId: string): Promise<boolean> {
    const fence = captureSessionFence(userId)
    if (fence.ready) await fence.ready
    const body = await decodeApiResponseOrThrow(
        await apiFetch('/users/me/ad-measurement', { redactTelemetry: true, beforeDispatch: fence.current }),
        openApiDecoder('GET /users/me/ad-measurement'),
        decodeMeta('/users/me/ad-measurement')
    )
    if (!fence.current() || typeof body.enabled !== 'boolean') throw new Error('App measurement settings unavailable')
    return body.enabled
}

/** Only account completion creates an automatic enrollment request. */
export async function logXSignup(userId: string): Promise<void> {
    if (!supportsXAppMeasurement()) return
    try {
        await queuePreference(userId, async (lastResult) => {
            const Preferences = await preferences()
            if ((await Preferences.get({ key: optOutKey(userId) })).value === '1') return false
            await Preferences.set({ key: pendingKey(userId), value: 'signup' })
            return flushPreference(userId, lastResult)
        })
    } catch {
        // The persisted request can be retried after reconnect or next launch.
    }
}

/** Persist withdrawal before networking, so an outage never restores an old opt-in. */
export async function setAdMeasurement(userId: string, enabled: boolean): Promise<boolean> {
    if (!supportsXAppMeasurement()) return false
    revisions.set(userId, (revisions.get(userId) ?? 0) + 1)
    return queuePreference(userId, async (lastResult) => {
        const Preferences = await preferences()
        await Preferences.set({ key: optOutKey(userId), value: enabled ? '0' : '1' })
        await Preferences.set({ key: pendingKey(userId), value: enabled ? 'enable' : 'disable' })
        return flushPreference(userId, lastResult)
    })
}

export function retryXAppMeasurement(userId: string): Promise<boolean> {
    if (!supportsXAppMeasurement()) return Promise.resolve(false)
    return queuePreference(userId, (lastResult) => flushPreference(userId, lastResult))
}

function queuePreference(userId: string, write: (lastResult: boolean) => Promise<boolean>): Promise<boolean> {
    // Serialize persistence as well as requests: a delayed native signup write
    // must not replace a withdrawal's pending marker.
    const previous = queues.get(userId) ?? Promise.resolve(false)
    const next = previous.catch(() => false).then(write)
    queues.set(userId, next)
    void next
        .finally(() => {
            if (queues.get(userId) === next) queues.delete(userId)
        })
        .catch(() => undefined)
    return next
}

async function flushPreference(userId: string, lastResult: boolean): Promise<boolean> {
    const fence = captureSessionFence(userId)
    if (fence.ready) await fence.ready
    const revision = revisions.get(userId) ?? 0
    const current = () => fence.current() && (revisions.get(userId) ?? 0) === revision
    const Preferences = await preferences()
    const pending = (await Preferences.get({ key: pendingKey(userId) })).value
    if (!pending) return lastResult
    if (!current()) return false
    const enabled = pending !== 'disable'
    if (enabled && (await Preferences.get({ key: optOutKey(userId) })).value === '1') return false
    const installationId = enabled ? await startXAppMeasurement() : null
    if (enabled && !installationId) return false
    const body = await decodeApiResponseOrThrow(
        await apiFetch('/users/me/ad-measurement', {
            method: 'PUT',
            redactTelemetry: true,
            beforeDispatch: current,
            body: JSON.stringify({
                enabled,
                ...(installationId ? { installationId, source: pending === 'signup' ? 'signup' : 'settings' } : {}),
            }),
        }),
        openApiDecoder('PUT /users/me/ad-measurement'),
        decodeMeta('/users/me/ad-measurement', 'PUT')
    )
    if (!current() || typeof body.enabled !== 'boolean') throw new Error('App measurement settings unavailable')
    // A newer choice belongs to the next queued write, never this response.
    if ((await Preferences.get({ key: pendingKey(userId) })).value === pending) {
        await Preferences.remove({ key: pendingKey(userId) })
    }
    return body.enabled
}
