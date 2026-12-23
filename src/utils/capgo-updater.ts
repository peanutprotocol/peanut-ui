// capgo ota update management.
// only imported when isCapacitor() is true — uses dynamic import in the hook.

import type { BundleInfo, CapacitorUpdaterPlugin } from '@capgo/capacitor-updater'
import { getBinaryInfo } from '@/utils/app-version'
import { isAndroidNativeBridge } from '@/utils/capacitor'
import { hasDeepLinkNavigated } from '@/utils/deep-link-state'
import { isDemoMode } from '@/utils/demo'
import { isNativePrerelease } from '@/utils/native-prerelease'
import {
    bundlePredatesBinary,
    forgetStagedFloors,
    needsStoreUpdate,
    rememberStagedFloors,
    stagedFloors,
} from '@/utils/ota-native-gate'
import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'

export interface OtaUpdateCallbacks {
    /** a bundle finished downloading and is saved for a later safe launch */
    onUpdateAvailable?: (bundle: BundleInfo) => void
    onDownloadProgress?: (percent: number) => void
    onUpdateFailed?: (error: string) => void
    /** the served bundle targets a newer native binary — only the store can update */
    onStoreUpdateRequired?: () => void
}

// initialize capgo updater: call notifyAppReady(), set up listeners, and run a
// single update check for this launch. autoUpdate is disabled in the native
// config, so the check happens here exactly once per app start (instead of the
// plugin polling on every foreground, which tripped Capgo's cloud rate limit).
// returns a cleanup function to remove all listeners.
export async function initCapgoUpdater(callbacks: OtaUpdateCallbacks = {}): Promise<() => void> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')

    // critical: must be called every app launch within appReadyTimeout (15s),
    // even in demo mode — otherwise capgo auto-rolls back a previously-set bundle.
    await CapacitorUpdater.notifyAppReady()
    await reportPendingApply(CapacitorUpdater)
    await reportFailedUpdate(CapacitorUpdater)

    const listeners: Array<{ remove: () => void }> = []

    listeners.push(
        await CapacitorUpdater.addListener('download', (res: { percent: number }) => {
            callbacks.onDownloadProgress?.(res.percent)
        })
    )

    listeners.push(
        await CapacitorUpdater.addListener('downloadComplete', (res: { bundle: BundleInfo }) => {
            console.log('[capgo] download complete:', res.bundle.version)
        })
    )

    listeners.push(
        await CapacitorUpdater.addListener('appReloaded', () => {
            console.log('[capgo] app reloaded with new bundle')
        })
    )

    // Demo sessions are the app-store review sandbox — no OTA, and skipping the
    // check keeps the reviewer's device from adding to the Capgo rate limit.
    // The check itself is deferred past first paint so its network round-trip
    // and bundle download don't contend with app startup (notifyAppReady above
    // stays immediate — it must land within appReadyTimeout).
    let updateCheckTimer: ReturnType<typeof setTimeout> | undefined
    if (!isDemoMode() && !isNativePrerelease()) {
        updateCheckTimer = setTimeout(() => void queueUpdateCheck(callbacks), UPDATE_CHECK_DELAY_MS)
    }

    return () => {
        clearTimeout(updateCheckTimer)
        listeners.forEach((l) => l.remove())
    }
}

const UPDATE_CHECK_DELAY_MS = 5_000

// What one update check actually achieved. The launch path ignores it; the beta
// opt-in needs it, because "channel switched" and "beta bundle waiting" are not
// the same thing and a tester told to restart for nothing chases a ghost.
export type OtaCheckOutcome = 'staged' | 'up-to-date' | 'store-update-required' | 'failed'

// One OTA operation at a time, whoever asks. The launch check can still be
// downloading when a tester flips the beta switch, and an unserialized check
// saves a bundle chosen for the channel the device is leaving — which is how
// a device ends up booting beta code with the channel already
// unset, the one state no production OTA can repair.
//
// Queueing rather than sharing the in-flight promise matters: the join needs a
// check made AFTER its setChannel, not the launch check's verdict on the old
// channel.
let pendingOtaWork: Promise<void> = Promise.resolve()

function queueOtaWork<T>(task: () => Promise<T>): Promise<T> {
    const result = pendingOtaWork.then(task, task)
    pendingOtaWork = result.then(
        () => undefined,
        () => undefined
    )
    return result
}

function queueUpdateCheck(callbacks: OtaUpdateCallbacks = {}): Promise<OtaCheckOutcome> {
    return queueOtaWork(() => checkAndStageUpdate(callbacks))
}

/**
 * Triggers an immediate serialized Capgo update check + download without waiting
 * for the launch delay or a second cold start (used by emergencyGate mode="ota_now").
 */
export function triggerImmediateOtaCheck(callbacks: OtaUpdateCallbacks = {}): Promise<OtaCheckOutcome> {
    return queueUpdateCheck(callbacks)
}

function requireSignedSessionKey(sessionKey: unknown): void {
    // Capgo v2 carries a base64 AES IV and an RSA-encrypted AES key. All
    // supported Peanut binaries embed the same 2048-bit RSA public key.
    // Older Android updaters accept plaintext when sessionKey is absent;
    // reject that downgrade here for ZIP and manifest downloads alike.
    // This checks the wire format only. The native plugin verifies the key,
    // signed checksums and bundle contents; it still needs the native upgrade.
    const parts = typeof sessionKey === 'string' ? sessionKey.split(':') : []
    const isBase64Block = (value: string, bytes: number): boolean => {
        if (value.length !== 4 * Math.ceil(bytes / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false
        try {
            return atob(value).length === bytes
        } catch {
            return false
        }
    }
    if (parts.length !== 2 || !isBase64Block(parts[0], 16) || !isBase64Block(parts[1], 256)) {
        throw new Error('OTA signing metadata is missing or invalid')
    }
}

async function checkAndStageUpdate(callbacks: OtaUpdateCallbacks = {}): Promise<OtaCheckOutcome> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    try {
        const latest = await getLatestAfterLegacyChannelRecovery(CapacitorUpdater)
        // Since 8.45.11 the plugin can resolve policy outcomes instead of
        // rejecting. Classify them before the URL branch: blocked/failed
        // responses deliberately have no download URL, and treating every
        // no-URL response as up to date hides the store-update path.
        if (latest.kind === 'up_to_date') {
            removeStoredValue(FAILURE_STREAK_KEY)
            return 'up-to-date'
        }
        if (latest.kind === 'blocked' || latest.kind === 'failed') {
            const message = latest.error || latest.message || `update_check_${latest.kind}`
            if (isNewerBinaryRejection(message)) {
                removeStoredValue(FAILURE_STREAK_KEY)
                callbacks.onStoreUpdateRequired?.()
                return 'store-update-required'
            }
            throw new Error(message)
        }
        // getLatest can offer a different version even when its number is lower
        // than the running OTA. This matters for the iOS 1.5.x recovery bridge.
        if (latest.url && latest.version) {
            if (await bundlePredatesBinary(latest.version)) {
                console.info(`[capgo] ignoring bundle ${latest.version} — it predates this native release`)
                removeStoredValue(FAILURE_STREAK_KEY)
                return 'up-to-date'
            }
            // Refused before the download, not after: a bundle built for a newer
            // binary must never reach the device's disk or launch cache. Capgo's
            // own floor is the server-side half of this rule and
            // only applies under one channel strategy, in a dashboard nothing here
            // can read — so the client decides too.
            if (await needsStoreUpdate(latest.version, latest.comment)) {
                console.info(`[capgo] bundle ${latest.version} needs a newer binary — store update only`)
                removeStoredValue(FAILURE_STREAK_KEY)
                callbacks.onStoreUpdateRequired?.()
                return 'store-update-required'
            }
            requireSignedSessionKey(latest.sessionKey)
            const existing = await readStagedBundleImpl()
            if (existing?.version === latest.version) {
                callbacks.onUpdateAvailable?.(existing)
                removeStoredValue(FAILURE_STREAK_KEY)
                return 'staged'
            }
            const bundle = await CapacitorUpdater.download({
                url: latest.url,
                version: latest.version,
                checksum: latest.checksum,
                sessionKey: latest.sessionKey,
                manifest: latest.manifest,
            })
            // next() also installs on background, which includes Android
            // passkey prompts. Keep the download on disk without arming that
            // native path; a later launch applies it under the splash.
            rememberStagedFloors(bundle.id, latest.comment)
            writeStoredValue(STAGED_BUNDLE_KEY, bundle.id)
            if (readStoredValue(STAGED_BUNDLE_KEY) !== bundle.id) {
                forgetStagedFloors()
                throw new Error('could not persist downloaded OTA bundle for the next launch')
            }
            callbacks.onUpdateAvailable?.(bundle)
            removeStoredValue(FAILURE_STREAK_KEY)
            return 'staged'
        }
        removeStoredValue(FAILURE_STREAK_KEY)
        return 'up-to-date'
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err ?? '')
        if (isUpToDateRejection(message)) {
            removeStoredValue(FAILURE_STREAK_KEY)
            return 'up-to-date'
        }
        if (isNewerBinaryRejection(message)) {
            removeStoredValue(FAILURE_STREAK_KEY)
            callbacks.onStoreUpdateRequired?.()
            return 'store-update-required'
        }
        // captureConsoleIntegration turns console.error into a Sentry event, and
        // this updater runs on every launch — transient CDN/network failures that
        // simply retry next launch were worth ~95 events/day. Only failures that
        // mean OTA is actually dead for this build get error level immediately;
        // anything else escalates once the same failure repeats launch after
        // launch, so a persistent unknown outage still reaches Sentry.
        const streak = recordFailureStreak(message)
        if (OTA_BROKEN_ERRORS.some((pattern) => message.includes(pattern))) {
            if (await firstBrokenReportForBinary(message)) console.error('[capgo] update check failed:', message)
            else console.info('[capgo] update check failed:', message)
        } else if (streak >= PERSISTENT_FAILURE_THRESHOLD) {
            console.error(`[capgo] update check failed on ${streak} consecutive launches:`, message)
        } else {
            console.info('[capgo] update check failed:', message)
        }
        callbacks.onUpdateFailed?.(message)
        return 'failed'
    }
}

// The old mobile updater persisted `production` locally. That channel is now
// Electron-only, so Capgo answers no_channel before it can offer the platform
// default. unsetChannel() clears only that local preference (never a dashboard
// override); retry exactly once so a genuinely missing default remains an error.
async function getLatestAfterLegacyChannelRecovery(updater: CapacitorUpdaterPlugin) {
    let latest: Awaited<ReturnType<CapacitorUpdaterPlugin['getLatest']>> | undefined
    let originalError: unknown
    try {
        latest = await updater.getLatest()
    } catch (err) {
        if (!isMissingChannel(err instanceof Error ? err.message : String(err ?? ''))) throw err
        originalError = err
    }
    if (latest && !isMissingChannel(`${latest.error ?? ''} ${latest.message ?? ''}`)) return latest
    // no_channel can also mean a removed beta channel or a broken cloud
    // default. Only the known legacy production preference is ours to clear.
    const channel = await updater.getChannel().catch(() => null)
    if (channel?.channel !== 'production' || channel.status === 'override') {
        if (latest) return latest
        throw originalError
    }
    await updater.unsetChannel({})
    return updater.getLatest()
}

function isMissingChannel(message: string): boolean {
    return /no_channel|no (default )?channel or override/i.test(message)
}

// The bundle Capgo serves was built for a newer native version than the one
// installed, so no OTA can land until the store binary does. The metadata case
// is the explicit per-bundle min_update_version floor; it is an expected refusal,
// not an updater failure worth escalating to Sentry.
const NEWER_BINARY_ERRORS = [
    'disable_auto_update_to_major',
    'disable_auto_update_to_minor',
    'disable_auto_update_to_metadata',
]

function isNewerBinaryRejection(message: string): boolean {
    return NEWER_BINARY_ERRORS.some((pattern) => message.includes(pattern))
}

// Restart-to-apply. set() reloads the app at once and its promise never
// settles, so whether the apply worked can only be read on the next launch —
// against this marker (reportPendingApply). A rejected set() (bundle folder
// gone, no index.html) re-stages through the normal check and reloads.
const PENDING_APPLY_KEY = 'capgoPendingApply'

export function markPendingApply(bundleId: string): void {
    writeStoredValue(PENDING_APPLY_KEY, bundleId)
}

export function clearPendingApply(): void {
    removeStoredValue(PENDING_APPLY_KEY)
}

/*
 * Capacitor Android runs every plugin call on one shared handler thread
 * (Bridge.callPluginMethod -> taskHandler.post). Before plugin 8.46.0, set()
 * ran inline on that thread and blocked there in _reload() for up to 30 s
 * waiting for notifyAppReady() — a plugin call queued behind it on the SAME
 * thread, so it could never arrive. The reloaded page therefore sat blank
 * (every plugin call it made was stuck in that queue too) until Capgo gave up
 * and rolled the bundle back. 8.46.0 wraps set()/reload() in startNewThread().
 *
 * The version is read from the plugin, not from package.json: this JS ships
 * over the air onto binaries built months apart, and only the native half of
 * the pair decides whether an in-place restart deadlocks.
 */
const THREADED_SET_MIN_PLUGIN_VERSION = [8, 46, 0]

function meetsMinimum(version: string, minimum: number[]): boolean {
    const parts = version.split('.').map((part) => Number.parseInt(part, 10))
    if (parts.length < minimum.length || parts.some(Number.isNaN)) return false
    for (const [index, floor] of minimum.entries()) {
        if (parts[index] !== floor) return parts[index] > floor
    }
    return true
}

/**
 * Whether this binary can apply a staged bundle by reloading in place. False
 * only on the Android binaries whose plugin deadlocks; those need an explicit
 * exit, with next() armed immediately before the exit.
 */
export async function canRestartInPlace(): Promise<boolean> {
    if (!isAndroidNativeBridge()) return true
    try {
        const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
        const { version } = await CapacitorUpdater.getPluginVersion()
        return meetsMinimum(version, THREADED_SET_MIN_PLUGIN_VERSION)
    } catch {
        // A version we cannot read is treated as the deadlocking one: quitting
        // costs a relaunch, an in-place restart that hangs costs the bundle.
        return false
    }
}

/**
 * Whether the page was actually handed over to the plugin. `reloading` is the
 * only outcome a restart watchdog may act on: everything else means the app
 * is still running the bundle it started with and nothing is coming.
 */
export type OtaApplyOutcome = 'reloading' | 'failed'

export async function applyStagedBundle(
    bundleId: string,
    hooks: { onSetRejected?: () => void; onRestaged?: (bundle: BundleInfo) => void } = {}
): Promise<OtaApplyOutcome> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    markPendingApply(bundleId)
    const abandon = (reason: string, err: unknown): OtaApplyOutcome => {
        console.warn(`[capgo] ${reason}:`, err instanceof Error ? err.message : String(err ?? ''))
        // The marker is the next launch's evidence that an apply was attempted
        // and lost; an apply that never left the ground would report as a
        // silent failure at error level on every subsequent start.
        removeStoredValue(PENDING_APPLY_KEY)
        return 'failed'
    }
    try {
        await CapacitorUpdater.set({ id: bundleId })
        return 'reloading'
    } catch (err) {
        console.warn(
            '[capgo] set() rejected, re-staging before reload:',
            err instanceof Error ? err.message : String(err)
        )
        hooks.onSetRejected?.()
        // The rejected id never reaches the plugin, and the re-stage below can
        // outlive the process. Drop the marker now or a kill during the recovery
        // download makes the next launch report a failed apply, at error level,
        // for a bundle nothing ever tried to activate.
        removeStoredValue(PENDING_APPLY_KEY)
        if (readStoredValue(STAGED_BUNDLE_KEY) === bundleId) {
            removeStoredValue(STAGED_BUNDLE_KEY)
            forgetStagedFloors()
        }
        // Only a freshly staged bundle earns a reload. Offline, up-to-date and
        // store-update-required all leave the device on the bundle it is
        // already running, so reloading would restart the app for nothing.
        let outcome: OtaCheckOutcome
        let restaged: BundleInfo | undefined
        try {
            // The re-stage mints a NEW bundle id; the caller has to learn it or a
            // retry would hand set() the same dead id it just rejected.
            outcome = await queueUpdateCheck({
                onUpdateAvailable: (bundle) => {
                    restaged = bundle
                    hooks.onRestaged?.(bundle)
                },
            })
        } catch (checkErr) {
            return abandon('re-stage threw, apply abandoned', checkErr)
        }
        if (outcome !== 'staged') return abandon(`re-stage returned ${outcome}, apply abandoned`, null)
        // Normal downloads no longer arm next(), so reload() would only reload
        // the old bundle. Apply the fresh download directly instead.
        if (restaged) writeStoredValue(PENDING_APPLY_KEY, restaged.id)
        try {
            if (!restaged) return abandon('re-stage returned no bundle, apply abandoned', null)
            await CapacitorUpdater.set({ id: restaged.id })
        } catch (reloadErr) {
            return abandon('re-staged set() rejected, apply abandoned', reloadErr)
        }
        return 'reloading'
    }
}

// A '[capgo]' prefix would be dropped as updater noise (sentry.utils); a
// restart that did NOT apply its bundle is worth an event.
async function reportPendingApply(updater: Pick<CapacitorUpdaterPlugin, 'current'>): Promise<void> {
    const expected = readStoredValue(PENDING_APPLY_KEY)
    if (expected === null) return
    removeStoredValue(PENDING_APPLY_KEY)
    const current = await updater.current().catch(() => null)
    const running = current?.bundle?.id ?? 'unknown'
    if (running === expected) console.warn(`[capgo-apply] restart applied bundle ${expected}`)
    else console.error(`[capgo-apply] restart did not apply bundle ${expected}; running ${running}`)
}

/**
 * Report a rollback the plugin performed while nothing could hear it.
 *
 * Capgo's own logs reach Sentry only through bridge.eval("console.error(…)")
 * into the WebView (Logger.java), and a background apply destroys the page that
 * would receive them — the rollback line is emitted ~20 ms before performReset
 * tears the next one down too. So the whole failure population reported as one
 * event over 90 days. getFailedUpdate() reads the plugin's own SharedPreferences
 * record instead, which survives the reload, the rollback and a process kill,
 * and it self-clears on read. The `[capgo-apply]` prefix is deliberate: the
 * `[capgo]` / `[CapgoUpdater]` prefixes are dropped as updater noise
 * (sentry.utils.ts), which is exactly what hid this.
 */
async function reportFailedUpdate(updater: Pick<CapacitorUpdaterPlugin, 'getFailedUpdate'>): Promise<void> {
    let failed
    try {
        failed = await updater.getFailedUpdate()
    } catch (err) {
        // Binaries older than plugin 7.22 have no such method. This JS ships
        // over the air onto them, and a missing method is not a failure.
        console.info('[capgo] failed-update read unavailable:', err instanceof Error ? err.message : String(err))
        return
    }
    if (!failed?.bundle) return
    console.error(
        `[capgo-apply] plugin rolled back bundle ${failed.bundle.version} (${failed.bundle.id}); notifyAppReady never landed`
    )
}

// Capgo's id for the JS baked into the binary. Both native implementations
// exempt it from setNextBundle's "does this bundle exist" check, so it is the
// one queue entry that can always be armed.
const BUILTIN_BUNDLE_ID = 'builtin'
const STAGED_BUNDLE_KEY = 'capgoDownloadedBundleId'

/** Arm a bundle only immediately before an explicit exit on old Android plugins. */
export async function armStagedBundleForExit(bundleId: string): Promise<boolean> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    try {
        await CapacitorUpdater.next({ id: bundleId })
        if ((await CapacitorUpdater.getNextBundle())?.id === bundleId) return true
    } catch (err) {
        console.error('[capgo-apply] could not arm bundle for explicit restart:', err)
    }
    // next() can resolve without changing the queue, or the verification can
    // fail after it succeeds. Never leave an unconfirmed background install.
    if (!(await disarmBackgroundApply())) {
        console.error('[capgo-apply] could not clear an unconfirmed restart queue')
    }
    return false
}

/** Leave a downloaded bundle intact while removing a legacy background queue. */
export async function disarmBackgroundApply(): Promise<boolean> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    const current = await CapacitorUpdater.current().catch(() => null)
    const id = current?.bundle?.id ?? BUILTIN_BUNDLE_ID
    try {
        await CapacitorUpdater.next({ id })
        const queued = await CapacitorUpdater.getNextBundle()
        if (!queued || queued.id === id) return true
        console.error(`[capgo-apply] background OTA queue still points at ${queued.id}`)
        return false
    } catch (err) {
        console.error('[capgo-apply] could not disarm background OTA apply:', err)
        return false
    }
}

/**
 * The downloaded bundle waiting for a safe launch, or null when none is
 * compatible with this binary.
 *
 * A queue left by older JS outlives it and can still install from native
 * appMovedToBackground(). Migrate compatible entries into the local download
 * marker and disarm the queue; discard incompatible entries.
 *
 * A queue entry naming the RUNNING bundle is not an update, and reporting one
 * would be self-inflicted: installNext() clears NEXT_VERSION only when it
 * installs a different bundle, so the sentinel disarmStagedBundle leaves behind
 * persists across launches. Returning it would put "Update available" in the
 * profile permanently, behind a restart that reloads the version already
 * running.
 */
export async function readStagedBundle(
    callbacks: Pick<OtaUpdateCallbacks, 'onStoreUpdateRequired'> = {}
): Promise<BundleInfo | null> {
    return queueOtaWork(() => readStagedBundleImpl(callbacks))
}

async function readStagedBundleImpl(
    callbacks: Pick<OtaUpdateCallbacks, 'onStoreUpdateRequired'> = {}
): Promise<BundleInfo | null> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    const [nextResult, current] = await Promise.all([
        CapacitorUpdater.getNextBundle().then(
            (bundle) => ({ bundle, readable: true }),
            () => ({ bundle: null, readable: false })
        ),
        CapacitorUpdater.current().catch(() => null),
    ])
    const next = nextResult.bundle
    const stagedId = readStoredValue(STAGED_BUNDLE_KEY)
    if (stagedId && stagedId === current?.bundle?.id) {
        // After set() starts the saved bundle, Capgo can retain the old
        // running bundle as the native disarm sentinel. Rewrite that sentinel
        // to the NEW running bundle before treating any queue entry as an OTA.
        if (!nextResult.readable) return null
        if (next?.id && next.id !== stagedId && !(await disarmBackgroundApply())) {
            console.error('[capgo-apply] could not clear the previous bundle after a successful OTA apply')
            return null
        }
        removeStoredValue(STAGED_BUNDLE_KEY)
        forgetStagedFloors()
        return null
    }
    if (next?.version && next.id !== current?.bundle?.id) {
        // A prior JS release may have armed next(). Migrate it before any
        // passkey or external app switch can trigger native installation.
        if (await bundlePredatesBinary(next.version)) {
            return disarmStagedBundle(CapacitorUpdater, next, current?.bundle?.id)
        }
        if (await needsStoreUpdate(next.version, stagedFloors(next.id))) {
            callbacks.onStoreUpdateRequired?.()
            return disarmStagedBundle(CapacitorUpdater, next, current?.bundle?.id)
        }
        writeStoredValue(STAGED_BUNDLE_KEY, next.id)
        const saved = readStoredValue(STAGED_BUNDLE_KEY) === next.id
        if (!(await disarmBackgroundApply())) return null
        if (!saved) {
            console.error('[capgo-apply] could not save the legacy OTA after disarming it')
            return null
        }
        return next
    }

    if (!stagedId) return null
    // Native app upgrades and rollback cleanup can remove downloaded files.
    const bundles = await CapacitorUpdater.list().catch(() => null)
    const staged = bundles?.bundles.find((bundle) => bundle.id === stagedId)
    if (!staged) {
        if (bundles) {
            removeStoredValue(STAGED_BUNDLE_KEY)
            forgetStagedFloors()
        }
        return null
    }
    const predatesBinary = await bundlePredatesBinary(staged.version)
    if (!predatesBinary) {
        if (!(await needsStoreUpdate(staged.version, stagedFloors(staged.id)))) return staged
        callbacks.onStoreUpdateRequired?.()
    }
    removeStoredValue(STAGED_BUNDLE_KEY)
    forgetStagedFloors()
    await CapacitorUpdater.delete({ id: staged.id }).catch(() => undefined)
    return null
}

/**
 * Stop the plugin installing a queued bundle this binary must not run.
 *
 * installNext() skips a queue entry whose id equals the running bundle's
 * (verified in both native implementations), so pointing `next` back at the
 * running bundle is what actually disarms the background apply. There is no
 * JS-reachable clear-next — `next()` rejects without an id — and setBundleError
 * needs an `allowManualBundleError` config flag no shipped binary sets.
 *
 * `builtin` is the fallback for a running bundle whose id cannot be read, not
 * the first choice: arming it while a good OTA is running would install the
 * binary's older JS on the next background. As a fallback it is still the safe
 * side of the trade — the binary's own JS is by definition JS the binary can
 * run, and the queued bundle is not.
 *
 * The rewrite is verified rather than assumed. A next() that resolved against a
 * queue it did not change, or one that rejected, leaves the unsafe bundle
 * installing on the next background — the whole thing this exists to prevent —
 * so an unconfirmed disarm is reported at error level under a prefix Sentry
 * keeps (`[capgo]` is dropped as updater noise, see sentry.utils.ts).
 */
async function disarmStagedBundle(
    updater: Pick<CapacitorUpdaterPlugin, 'next' | 'delete' | 'getNextBundle'>,
    staged: BundleInfo,
    runningId: string | undefined
): Promise<null> {
    console.info(`[capgo] dropping staged bundle ${staged.version} — it is not eligible for this binary`)
    forgetStagedFloors()
    const sentinels =
        runningId && runningId !== BUILTIN_BUNDLE_ID ? [runningId, BUILTIN_BUNDLE_ID] : [BUILTIN_BUNDLE_ID]

    for (const id of sentinels) {
        try {
            await updater.next({ id })
        } catch (err) {
            console.warn(`[capgo] could not queue ${id}:`, err instanceof Error ? err.message : String(err))
            continue
        }
        // An unreadable queue counts as still armed: a disarm nothing can
        // confirm is not one to act on.
        const queued = await updater.getNextBundle().catch(() => staged)
        if (queued?.id === staged.id) continue
        if (readStoredValue(STAGED_BUNDLE_KEY) === staged.id) removeStoredValue(STAGED_BUNDLE_KEY)
        // Only now — delete() refuses while the bundle is still queued.
        await updater
            .delete({ id: staged.id })
            .catch((err) =>
                console.warn(
                    '[capgo] staged bundle disarmed but not deleted:',
                    err instanceof Error ? err.message : String(err)
                )
            )
        return null
    }

    console.error(
        `[capgo-apply] could not disarm staged bundle ${staged.version} (${staged.id}); the plugin may still install it`
    )
    return null
}

// One launch-time apply per staged bundle. A set() that never lands must not
// turn every subsequent launch into a reload.
const LAUNCH_APPLY_KEY = 'capgoLaunchApplyAttempt'

/**
 * Apply a bundle downloaded by an earlier launch while the splash is visible.
 *
 * A bundle downloaded during this launch stays unarmed until a later launch;
 * a background transition never applies it, and neither does a launch that a
 * deep link opened.
 *
 * Returns the staged bundle (whether or not it was applied) so the caller can
 * still offer a manual restart, or null when nothing is staged.
 */
export async function applyStagedBundleOnLaunch(): Promise<BundleInfo | null> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    // Reads through both native-version gates and answers null for a bundle
    // that is ineligible or already running.
    const next = await readStagedBundle()
    if (!next) return null
    // Old Android binaries cannot set() safely. Keep the bundle downloaded
    // until the user explicitly asks to restart.
    if (readStoredValue(LAUNCH_APPLY_KEY) === next.id || !(await canRestartInPlace())) return next
    // The reload boots at `/`, and a launch URL is dispatched once per process
    // (useNativeAppLinks), so a link or push tap that opened this launch would
    // end on Home. Yield like every other boot redirect; a later launch applies.
    // Read last, after the awaits above, so a link that landed meanwhile wins.
    if (hasDeepLinkNavigated()) return next

    writeStoredValue(LAUNCH_APPLY_KEY, next.id)
    markPendingApply(next.id)
    try {
        // Never resolves when it works: the page is torn down mid-call.
        await CapacitorUpdater.set({ id: next.id })
    } catch (err) {
        // The download remains saved for a later safe launch. Drop the marker
        // or the next launch reports a failure for an apply
        // that never reached the plugin.
        removeStoredValue(PENDING_APPLY_KEY)
        console.warn('[capgo] launch apply rejected:', err instanceof Error ? err.message : String(err))
    }
    return next
}

// The normal up-to-date path, not a failure. Plugin 8.45+ rejects getLatest()
// with the server's error code; older builds used the sentence the docs list.
function isUpToDateRejection(message: string): boolean {
    return message === 'No new version available' || message.includes('no_new_version_available')
}

// disable_auto_update_under_native: the served bundle semver-sorts below the
// installed binary, so every device refuses it. Checksum mismatch: the bundle
// arrived corrupt. Neither retries its way out.
const OTA_BROKEN_ERRORS = ['disable_auto_update_under_native', 'Checksum mismatch', 'OTA signing metadata']

const FAILURE_STREAK_KEY = 'capgoUpdateFailureStreak'
const BROKEN_REPORTED_KEY = 'capgoBrokenOtaReported'

// A broken OTA stays broken for that binary until a bundle is published for it,
// so one report per device per build says which builds are affected; every
// further launch would only repeat it (PEANUT-UI-TCJ).
async function firstBrokenReportForBinary(message: string): Promise<boolean> {
    const binary = await getBinaryInfo()
    const key = `${binary?.appVersion ?? ''}+${binary?.appBuild ?? ''}|${message}`
    if (readStoredValue(BROKEN_REPORTED_KEY) === key) return false
    writeStoredValue(BROKEN_REPORTED_KEY, key)
    return true
}
const PERSISTENT_FAILURE_THRESHOLD = 3

function recordFailureStreak(message: string): number {
    let count = 1
    try {
        const previous = JSON.parse(readStoredValue(FAILURE_STREAK_KEY) ?? '')
        if (previous?.message === message && typeof previous.count === 'number') count = previous.count + 1
    } catch {
        // no stored streak, or an unreadable one — start over at 1
    }
    writeStoredValue(FAILURE_STREAK_KEY, JSON.stringify({ message, count }))
    return count
}

// The channel used for opt-in beta updates. Testers opt in from the About screen;
// every other install stays on the app's platform default channel and never
// sees these bundles.
export const BETA_OTA_CHANNEL = 'staging'

// Server defaults required by all production release workflows. Beta exit
// unsets local routing and verifies the effective default without assigning one.
export const PRODUCTION_OTA_CHANNELS = { ios: 'ios-mobile-release', android: 'android-mobile-release' } as const

export interface OtaChannelStatus {
    channel: string | null
    bundleVersion: string | null
    deviceId: string | null
    // The exit is only finished when the store bundle is the one running: the
    // channel alone cannot say so, and a half-finished exit leaves a device on
    // beta code with a default channel.
    onBuiltinBundle: boolean
}

// A leave that started but was never confirmed. Written before the channel is
// cleared, because after that the device looks like it is on the default channel
// while it still runs the beta bundle — invisible, and unreachable by any
// production OTA. The value is the beta bundle that was running, so a later
// launch can tell "still on it" from "replaced by the store bundle or any
// production OTA" — a bare flag could only recognise the builtin bundle, and
// the JS reading it after the reset may be a shell that has never seen the key.
const PENDING_EXIT_KEY = 'capgoPendingBetaExit'
export const UNKNOWN_BETA_EXIT_BUNDLE = '1'

export function pendingBetaExitBundle(): string | null {
    return readStoredValue(PENDING_EXIT_KEY)
}

export function hasPendingBetaExit(): boolean {
    return pendingBetaExitBundle() !== null
}

export function clearPendingBetaExit(): void {
    removeStoredValue(PENDING_EXIT_KEY)
}

// Capgo rejects setChannel() unless the channel allows self-assignment. That is
// a standing configuration fact the tester can act on ("ask an admin"), unlike a
// timeout — so it must not swallow every other rejection, or a flaky network
// sends people chasing a dashboard toggle that is already correct.
export class OtaChannelClosedError extends Error {}

// Both platforms reject setChannel() with a CapacitorException carrying
// `data.error`: iOS normalises the private-channel case to `channel_private`,
// Android passes the backend's own code straight through. `disabled_by_config`
// (allowSetDefaultChannel off) and `channel_not_found` arrive in the message.
const CLOSED_CHANNEL_CODES = [
    'channel_private',
    'cannot_update_via_private_channel',
    'channel_self_set_not_allowed',
    'disabled_by_config',
    'channel_not_found',
]

function isClosedChannel(reason: unknown): boolean {
    const code = (reason as { data?: { error?: unknown } } | null)?.data?.error
    const message = reason instanceof Error ? reason.message : String(reason ?? '')
    return CLOSED_CHANNEL_CODES.some((closed) => code === closed || message.includes(closed))
}

export async function readOtaChannelStatus(): Promise<OtaChannelStatus> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    let [channel, current, device] = await Promise.all([
        CapacitorUpdater.getChannel().catch(() => null),
        CapacitorUpdater.current().catch(() => null),
        CapacitorUpdater.getDeviceId().catch(() => null),
    ])
    // getChannel() itself persists the channel it reads in plugin 8.51.14.
    // Merely opening About could therefore re-pin the retired mobile channel.
    // Clear it and show the resulting platform default when possible.
    if (channel?.channel === 'production' && channel.status !== 'override') {
        try {
            await CapacitorUpdater.unsetChannel({})
            channel = await CapacitorUpdater.getChannel().catch(() => channel)
        } catch (err) {
            console.warn('[capgo] legacy channel migration failed:', err)
        }
    }
    return {
        channel: channel?.channel ?? null,
        bundleVersion: current?.bundle?.version ?? null,
        deviceId: device?.deviceId ?? null,
        onBuiltinBundle: current?.bundle?.id === 'builtin',
    }
}

// Join the beta channel and pull its bundle straight away. The bundle applies on
// a later safe launch, like every other OTA. The returned
// outcome is what the switch reports: a device whose binary already outranks the
// beta bundle joins the channel and downloads nothing.
export async function joinBetaOtaChannel(): Promise<OtaCheckOutcome> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    let result
    try {
        result = await CapacitorUpdater.setChannel({ channel: BETA_OTA_CHANNEL })
    } catch (err) {
        if (isClosedChannel(err)) throw new OtaChannelClosedError(err instanceof Error ? err.message : String(err))
        throw err
    }
    if (result.error) {
        if (isClosedChannel(result.error)) throw new OtaChannelClosedError(result.error)
        throw new Error(result.error)
    }
    return queueUpdateCheck()
}

// A device that unset its channel but kept the beta bundle is the worst state of
// the two: production versions sort below it, so nothing will ever replace it.
export class OtaResetFailedError extends Error {}

// Capgo explicitly reports an override that wins over the local channel unset.
export class OtaChannelOverrideError extends Error {}

// Capgo could not say which channel it will serve. Resetting on that guess is how
// a forced tester gets reloaded onto the store bundle and quietly routed back to
// beta on the next check, with the reload having eaten the explanation.
export class OtaChannelUnknownError extends Error {}

// Beta bundles carry a higher version than production's, so no production OTA
// can ever overwrite one: reset() back to the store bundle is the only way out,
// and it reloads the app on the spot. reset() resolving is therefore the unusual
// path (the device was already on the builtin bundle) — a rejection means the
// channel is gone but the beta code is still running, so retry once and say so
// rather than reporting a clean exit.
//
// Queued with the checks: a check still in flight would otherwise stage the beta
// bundle it had already chosen right after the reset cleared it.
export async function leaveBetaOtaChannel(): Promise<void> {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
    return queueOtaWork(async () => {
        // Before the unset, not after: everything below can fail, and once the
        // channel is cleared nothing else records that an exit is owed.
        const running = await CapacitorUpdater.current().catch(() => null)
        writeStoredValue(PENDING_EXIT_KEY, running?.bundle?.version || UNKNOWN_BETA_EXIT_BUNDLE)
        try {
            await CapacitorUpdater.unsetChannel({})
        } catch (err) {
            clearPendingBetaExit()
            throw err
        }

        // unsetChannel returns to the platform's server-selected default.
        // Assigning the retired shared production channel here would override
        // platform routing. Explicit dashboard overrides are checked below.

        // getChannel() asks the backend what it will actually serve, and only a
        // successful platform channel or explicit default answer licenses reset. Offline, rate
        // limited, or an error field means indeterminate — not "clear".
        let effective = await CapacitorUpdater.getChannel().catch(() => null)
        if (!effective || effective.error) {
            throw new OtaChannelUnknownError(effective?.error ?? 'the effective channel could not be read')
        }
        const expected = isAndroidNativeBridge() ? PRODUCTION_OTA_CHANNELS.android : PRODUCTION_OTA_CHANNELS.ios
        // getChannel() persists its answer locally. If a stale channel answer
        // re-pins the device just after unsetChannel(), clear it and verify once
        // more before deciding that beta cannot be left.
        if (effective.channel && effective.channel !== expected && effective.status !== 'override') {
            await CapacitorUpdater.unsetChannel({})
            effective = await CapacitorUpdater.getChannel().catch(() => null)
            if (!effective || effective.error) {
                throw new OtaChannelUnknownError(effective?.error ?? 'the effective channel could not be read')
            }
        }
        if (effective.channel && effective.channel !== expected) {
            const message = `expected ${expected}, but ${effective.channel} is assigned`
            if (effective.status === 'override') throw new OtaChannelOverrideError(message)
            throw new OtaChannelUnknownError(message)
        }

        if (!effective.channel && effective.status !== 'default') {
            throw new OtaChannelUnknownError('the platform default could not be confirmed')
        }

        // A downloaded beta bundle is no longer eligible once the channel has
        // changed. It must not be applied on the next launch after reset().
        removeStoredValue(STAGED_BUNDLE_KEY)
        forgetStagedFloors()
        const queued = await CapacitorUpdater.getNextBundle().catch(() => null)
        if (queued && queued.id !== running?.bundle?.id && !(await disarmBackgroundApply())) {
            throw new OtaResetFailedError('could not disarm the queued beta bundle')
        }

        try {
            await CapacitorUpdater.reset()
            // Usually unreachable — reset() reloads the app. The next launch
            // clears the marker instead, once the builtin bundle is running.
            clearPendingBetaExit()
        } catch {
            try {
                await CapacitorUpdater.reset()
                clearPendingBetaExit()
            } catch (err) {
                throw new OtaResetFailedError(err instanceof Error ? err.message : String(err ?? ''))
            }
        }
    })
}
