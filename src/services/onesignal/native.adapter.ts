import OneSignal, { LogLevel } from '@onesignal/capacitor-plugin'
import { captureMessage } from '@sentry/nextjs'
import posthog from 'posthog-js'
import type { NotificationClickEvent, PushSubscriptionChangedState } from '@onesignal/capacitor-plugin'
import type {
    NotificationClickInfo,
    NotificationPermissionState,
    OneSignalAdapter,
    PushSubscriptionChange,
} from './types'
import { isOneSignalDebug } from './debug'
import { OneSignalConfigError, isPermanentOneSignalInitError } from './errors'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'

async function nativePermission(): Promise<NotificationPermissionState> {
    if (await OneSignal.Notifications.hasPermission()) return 'granted'
    // not granted: 'default' while a prompt is still possible, 'denied' once it isn't
    const canRequest = await OneSignal.Notifications.canRequestPermission()
    return canRequest ? 'default' : 'denied'
}

let initPromise: Promise<void> | null = null

const permissionListeners = new Set<(state: NotificationPermissionState) => void>()
const subscriptionListeners = new Set<(change: PushSubscriptionChange) => void>()
const notificationReceivedListeners = new Set<() => void>()
const clickListeners = new Set<(info: NotificationClickInfo) => void>()
/**
 * Cold-start tap buffer. Capacitor retains the click event only until the first
 * JS listener attaches — which happens inside init() (attachUnderlyingListeners),
 * driven by useNotifications. useNativeAppLinks registers its routing callback on
 * a separate async path, so if init() wins that race the retained event would be
 * consumed with an empty listener set and the tap silently dropped. Hold the
 * last unconsumed click here and replay it to the next listener that registers.
 */
let pendingClick: NotificationClickInfo | null = null
let underlyingListenersAttached = false

const snapshotTriggersFired = new Set<string>()
const SENT_SNAPSHOT_KEY = 'onesignal-subscription-snapshot-sent'

/** FNV-1a: a comparison fingerprint so subscription/OneSignal ids never sit in plaintext in localStorage. */
function snapshotFingerprint(value: string): string {
    let hash = 0x811c9dc5
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i)
        hash = Math.imul(hash, 0x01000193)
    }
    return (hash >>> 0).toString(36)
}

function readSentSnapshot(): string | null {
    try {
        return window.localStorage.getItem(SENT_SNAPSHOT_KEY)
    } catch {
        return null
    }
}

function writeSentSnapshot(value: string): void {
    try {
        window.localStorage.setItem(SENT_SNAPSHOT_KEY, value)
    } catch {}
}

/**
 * Fleet-visibility snapshot for debugging push without OneSignal dashboard
 * access: hasToken distinguishes "device never registered with FCM/APNs"
 * from "registered but nothing delivered" (a dashboard-credentials problem),
 * and linked shows whether login() attached the external_id pushes target.
 * Checked once per session per trigger — ~10s after init (token registration
 * and login are async) and again on the first subscription change (opt-in
 * often lands after the init snapshot) — and deduplicated across app opens via
 * a localStorage fingerprint so unchanged push state does not re-emit on every
 * cold start (TASK-26079). Deliberately omits the raw token.
 *
 * This is a state fact, not a fault, so it goes to PostHog. Only a failure to
 * read the state is an error worth Sentry.
 */
function captureSubscriptionSnapshot(trigger: string) {
    if (snapshotTriggersFired.has(trigger)) return
    snapshotTriggersFired.add(trigger)
    void (async () => {
        try {
            const [subscriptionId, token, optedIn, onesignalId, externalId, permission] = await Promise.all([
                OneSignal.User.pushSubscription.getIdAsync(),
                OneSignal.User.pushSubscription.getTokenAsync(),
                OneSignal.User.pushSubscription.getOptedInAsync(),
                OneSignal.User.getOnesignalId(),
                OneSignal.User.getExternalId(),
                nativePermission(),
            ])
            const state = {
                permission,
                has_token: !!token,
                opted_in: optedIn,
                linked: !!externalId,
                subscription_id: subscriptionId,
                onesignal_id: onesignalId,
            }
            const distinctId = typeof posthog.get_distinct_id === 'function' ? posthog.get_distinct_id() : ''
            const sent = snapshotFingerprint(`${distinctId}:${externalId ?? ''}:${JSON.stringify(state)}`)
            if (readSentSnapshot() === sent) return
            posthog.capture(ANALYTICS_EVENTS.NOTIFICATION_SUBSCRIPTION_SNAPSHOT, {
                trigger,
                ...state,
            })
            writeSentSnapshot(sent)
        } catch (err) {
            captureMessage('onesignal subscription snapshot failed', {
                level: 'warning',
                tags: { feature: 'onesignal', onesignal: 'subscription-snapshot', 'onesignal.trigger': trigger },
                extra: { error: String(err) },
            })
        }
    })()
}

function attachUnderlyingListeners() {
    if (underlyingListenersAttached) return
    underlyingListenersAttached = true

    OneSignal.Notifications.addEventListener('permissionChange', () => {
        nativePermission().then((state) => permissionListeners.forEach((cb) => cb(state)))
    })

    OneSignal.User.pushSubscription.addEventListener('change', (event: PushSubscriptionChangedState) => {
        const change: PushSubscriptionChange = {
            optedIn: !!event.current?.optedIn,
            previousOptedIn: !!event.previous?.optedIn,
        }
        captureSubscriptionSnapshot('subscription-change')
        subscriptionListeners.forEach((cb) => cb(change))
    })

    /*
     * Attaching ANY foregroundWillDisplay listener changes plugin behavior:
     * @onesignal/capacitor-plugin (1.0.6) then calls preventDefault() natively
     * and re-displays the banner only after the JS listeners return, with no
     * timeout fallback. Accepted for the badge refresh — but a listener that
     * throws would suppress the banner entirely, so each callback is guarded
     * and must stay synchronous and cheap.
     */
    OneSignal.Notifications.addEventListener('foregroundWillDisplay', () => {
        notificationReceivedListeners.forEach((cb) => {
            try {
                cb()
            } catch (e) {
                console.warn('notification received listener failed:', e)
            }
        })
    })

    OneSignal.Notifications.addEventListener('click', (event: NotificationClickEvent) => {
        const info: NotificationClickInfo = {
            deepLink: event?.result?.url ?? event?.notification?.launchURL,
            additionalData: (event?.notification?.additionalData ?? {}) as Record<string, unknown>,
        }
        if (clickListeners.size === 0) {
            pendingClick = info
            return
        }
        clickListeners.forEach((cb) => cb(info))
    })
}

export const nativeOneSignalAdapter: OneSignalAdapter = {
    init() {
        if (initPromise) return initPromise
        const attempt = (async () => {
            const appId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID
            if (!appId) {
                // captured here too so a swallowed init() rejection can't hide a broken build config
                captureMessage('OneSignal init failed: NEXT_PUBLIC_ONESIGNAL_APP_ID is missing', {
                    level: 'warning',
                    tags: { feature: 'onesignal', onesignal: 'missing-app-id' },
                })
                throw new OneSignalConfigError(
                    'OneSignal configuration missing: NEXT_PUBLIC_ONESIGNAL_APP_ID is required'
                )
            }
            if (isOneSignalDebug()) OneSignal.Debug.setLogLevel(LogLevel.Verbose)
            await OneSignal.initialize(appId)
            attachUnderlyingListeners()
            setTimeout(() => captureSubscriptionSnapshot('init'), 10_000)
        })()
        initPromise = attempt
        // initialize() and the guarded listener attach are safe to repeat, so only a permanent failure sticks
        attempt.catch((error) => {
            if (initPromise === attempt && !isPermanentOneSignalInitError(error)) initPromise = null
        })
        return attempt
    },

    async login(externalId) {
        await OneSignal.login(externalId)
    },

    async logout() {
        await OneSignal.logout()
    },

    async requestPermission() {
        // fallbackToSettings: true routes an already-denied user to the OS settings prompt
        const granted = await OneSignal.Notifications.requestPermission(true)
        // the dialog's own answer: a grant the SDK has not settled yet must not read as unanswered
        return granted ? 'granted' : nativePermission()
    },

    getPermission() {
        return nativePermission()
    },

    // a failed read rejects: answered as false it would read as "not subscribed", and Home would ask
    isOptedIn() {
        return OneSignal.User.pushSubscription.getOptedInAsync()
    },

    onPermissionChange(listener) {
        permissionListeners.add(listener)
        return () => permissionListeners.delete(listener)
    },

    onSubscriptionChange(listener) {
        subscriptionListeners.add(listener)
        return () => subscriptionListeners.delete(listener)
    },

    onNotificationReceived(listener) {
        notificationReceivedListeners.add(listener)
        return () => notificationReceivedListeners.delete(listener)
    },

    onNotificationClick(listener) {
        clickListeners.add(listener)
        if (pendingClick) {
            const buffered = pendingClick
            pendingClick = null
            listener(buffered)
        }
        return () => clickListeners.delete(listener)
    },
}
