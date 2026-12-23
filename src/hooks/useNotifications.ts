'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { addBreadcrumb, captureException, captureMessage } from '@sentry/nextjs'
import { getOneSignalAdapter, type NotificationPermissionState, type OneSignalAdapter } from '@/services/onesignal'
import { initializeNotificationIdentity, syncNotificationIdentityFromHook } from '@/services/onesignal/identity'
import { reportPushIdentityFailure } from '@/services/onesignal/identity-report'
import { PushIdentityTimeoutError } from '@/services/onesignal/identity-sync'
import { isPermanentOneSignalInitError } from '@/services/onesignal/errors'
import { isChunkLoadError } from '@/utils/chunk-error-recovery'
import { getUserPreferences, updateUserPreferences } from '@/utils/general.utils'
import { isCapacitor } from '@/utils/capacitor'
import { isDemoMode } from '@/utils/demo'
import { inferSentryEnvironment } from '@/utils/sentry-env'
import { onForegroundPushDelivered } from '@/utils/notifications-events'
import { useAuth } from '@/context/authContext'
import { useAppLocked } from '@/hooks/useAppLocked'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS, MODAL_TYPES } from '@/constants/analytics.consts'
import { NOTIF_PROMPT_SNOOZE_DAYS } from '@/constants/migration.consts'
import {
    PUSH_PROMPT_TRIGGERS,
    type PermissionRequestTrigger,
    type PushPromptTrigger,
} from '@/constants/push-prompt.consts'
import { UTM_SOURCES, UTM_MEDIUMS } from '@/utils/utm.utils'
import { messageTypeOfLink } from '@/utils/notification-message'
import { redactNativePath } from '@/utils/native-routes'
import { notificationsApi, toPushPermission, type NotificationPreferences } from '@/services/notifications'
import { isAttentionInterruptOpen } from '@/features/attention/interruptState'
import { ledgerActions } from '@/features/attention/ledger'
import { countSession } from '@/features/attention/sessionCount'

const NOTIF_PROMPT_SNOOZE_MS = NOTIF_PROMPT_SNOOZE_DAYS * 24 * 60 * 60 * 1000

const EXPECTED_PERMISSION_ERRORS: Record<string, NotificationPermissionState> = {
    'permission dismissed': 'default',
    'permission blocked': 'denied',
}

const expectedPermissionAnswer = (error: unknown): NotificationPermissionState | undefined => {
    const message = error instanceof Error ? error.message : String(error ?? '')
    return EXPECTED_PERMISSION_ERRORS[message.toLowerCase().trim().replace(/\.$/, '')]
}

export function isExpectedNotificationPermissionError(error: unknown): boolean {
    return expectedPermissionAnswer(error) !== undefined
}

/*
 * Notification state lives in a module-level store shared by every
 * useNotifications() consumer. The hook used to keep per-instance useState and
 * register adapter callbacks behind a window flag, so only the first-mounted
 * instance ever received permission/subscription events — and if it unmounted,
 * the callbacks pointed at a dead component forever. The store initializes
 * OneSignal once and fans events out to all subscribed instances.
 */
interface NotificationsState {
    permissionState: NotificationPermissionState
    isPushOptedIn: boolean
    sdkReady: boolean
    oneSignalInitialized: boolean
    /** permission and opt-in were read at least once; until then they are guesses */
    pushStatusRead: boolean
    showPermissionModal: boolean
    /** the moment that opened the pre-prompt; kept after it closes so the
     *  closing modal keeps its copy */
    promptTrigger: PushPromptTrigger | null
    /** a money moment asked this session: the manager's Home ask stands down */
    promptShownThisSession: boolean
    isRequestingPermission: boolean
}

const INITIAL_STATE: NotificationsState = {
    permissionState: 'default',
    isPushOptedIn: false,
    sdkReady: false,
    oneSignalInitialized: false,
    pushStatusRead: false,
    showPermissionModal: false,
    promptTrigger: null,
    promptShownThisSession: false,
    isRequestingPermission: false,
}

let state: NotificationsState = INITIAL_STATE
const storeSubscribers = new Set<() => void>()

function setState(partial: Partial<NotificationsState>) {
    state = { ...state, ...partial }
    storeSubscribers.forEach((notify) => notify())
}

function subscribe(notify: () => void): () => void {
    storeSubscribers.add(notify)
    return () => storeSubscribers.delete(notify)
}

const getSnapshot = () => state

/**
 * Permission state without mounting `useNotifications` — that hook initializes
 * OneSignal as a side effect, which the support snapshot has no business
 * triggering. Reads the same module store the hook fans out from.
 */
export const getNotificationPermissionSnapshot = (): NotificationPermissionState => state.permissionState
const getServerSnapshot = () => INITIAL_STATE

let currentExternalId: string | null | undefined
let heldContextualPromptUser: string | null = null

export function holdContextualPrompt(hold: boolean) {
    heldContextualPromptUser = hold ? (currentExternalId ?? null) : null
}
let disableExternalIdLogin = false
// A session is one app load. One pre-prompt per session at most, and the
// session count gates the Home fallback.
let promptShownThisSession = false
export function markPushPromptShownThisSession(trigger?: PushPromptTrigger): void {
    promptShownThisSession = true
    setState({ promptShownThisSession: true, ...(trigger ? { promptTrigger: trigger } : {}) })
}
const startupPreferenceReads = new Map<string, ReturnType<typeof notificationsApi.getPreferences>>()
const startupPermissionReported = new Set<string>()
// moments that came before OneSignal init or the user id (a cold deep link
// into Add money or add-to-wallet), in order; offered once both are ready. A
// list, not one slot: the first may turn out snoozed while a later one is not.
let pendingPromptTriggers: PushPromptTrigger[] = []
// the moment behind the OS dialog, for a later change event when the ask itself got no answer
let permissionRequestTrigger: PermissionRequestTrigger | null = null
/*
 * OneSignal's permissionChange carries a boolean, so a default → denied answer
 * never fires it: denials only show in what requestPermission() returns. A
 * request reports that answer itself, and the change event reports only
 * changes made elsewhere (OS or browser settings), never the same state twice.
 */
let permissionRequestsInFlight = 0
let reportedPermission: NotificationPermissionState | null = null

const PERMISSION_ANSWER_EVENTS = {
    granted: ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_GRANTED,
    denied: ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_DENIED,
    default: ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_DISMISSED,
} as const

// analytics only: a failed read must never fail OneSignal init or the prompt
async function readPermission(adapter: OneSignalAdapter): Promise<NotificationPermissionState | null> {
    try {
        return await adapter.getPermission()
    } catch {
        return null
    }
}

function reportPermissionAnswer(
    answer: NotificationPermissionState,
    via: 'request' | 'change',
    trigger: PermissionRequestTrigger | null,
    previous: NotificationPermissionState | null
) {
    reportedPermission = answer
    posthog.capture(PERMISSION_ANSWER_EVENTS[answer], { trigger, via, previous_permission: previous })
    if (answer === 'denied' && currentExternalId) void reportDeniedPermission(currentExternalId)
}

/*
 * The server saw `null` for most users who refused push, because only grants were reported (TASK-22683). A denial
 * fills that gap but never replaces a grant or a denial already recorded: another device may hold the grant.
 */
function deniedFillsGap(recorded: NotificationPreferences['pushPermission']): boolean {
    return recorded !== 'granted' && recorded !== 'denied'
}

async function reportDeniedPermission(userId: string) {
    try {
        const preferences = await notificationsApi.getPreferences()
        if (currentExternalId !== userId || !deniedFillsGap(preferences.pushPermission)) return
        await notificationsApi.savePreferences({ pushPermission: 'denied' }, userId)
    } catch {
        // Best effort: the next app load reports it again.
    }
}
let initializationPromise: Promise<void> | null = null
const MAX_INIT_ATTEMPTS = 3
let initAttempts = 0
let initRetryArmed = false

function handleLoginError(err: unknown) {
    // A slow or blocked OneSignal network is transient: it must not disable login, and the identity
    // layer already reports it once per document, with its stage.
    if (err instanceof PushIdentityTimeoutError) {
        void reportPushIdentityFailure('Push identity login failed', 'push_identity_login', err)
        return
    }
    const msg = err instanceof Error ? err.message : String(err ?? '')
    // disable login on identity verification errors
    if (msg.toLowerCase().includes('identity') || msg.toLowerCase().includes('verify')) {
        if (disableExternalIdLogin) return
        disableExternalIdLogin = true
        console.warn('OneSignal external_id login disabled due to identity verification error')
        // silently disabling login unlinks the device from the user, so pushes target no one
        captureMessage('OneSignal external_id login disabled after identity verification error', {
            level: 'warning',
            tags: { feature: 'onesignal', onesignal: 'login-disabled' },
            extra: { error: msg },
        })
    }
    /*
     * A failed login() means the device subscription never gets the external_id
     * the backend targets by — pushes silently reach zero recipients. Keep this
     * loud in Sentry.
     */
    captureException(err, {
        tags: { source: 'onesignal_login' },
        extra: { disabledExternalIdLogin: disableExternalIdLogin },
    })
}

// link/unlink the OneSignal subscription to the logged-in user
async function syncExternalIdLink() {
    // AuthProvider owns null reconciliation: this hook sees null both while
    // the profile is unresolved and after a confirmed sign-out.
    if (!state.oneSignalInitialized || !currentExternalId) return
    const id = currentExternalId
    if (disableExternalIdLogin) return
    try {
        await syncNotificationIdentityFromHook(id)
    } catch (err) {
        handleLoginError(err)
        // One bounded retry also recovers callers that joined a failed login.
        if (currentExternalId === id && !disableExternalIdLogin) {
            try {
                await syncNotificationIdentityFromHook(id)
            } catch (retryError) {
                handleLoginError(retryError)
            }
        }
    }
}

interface PushStatus {
    permission: NotificationPermissionState
    optedIn: boolean
}

async function readPushStatus(): Promise<PushStatus | null> {
    try {
        const adapter = await getOneSignalAdapter()
        return { permission: await adapter.getPermission(), optedIn: await adapter.isOptedIn() }
    } catch {
        return null
    }
}

// The OS dialog is one-shot: once it has an answer, or OneSignal already holds
// an opt-in, no pre-prompt may ask again. A denied user is left to the
// carousel CTA, which opens the OS settings.
function isPushUnanswered({ permission, optedIn }: PushStatus): boolean {
    return permission === 'default' && !optedIn && state.permissionState !== 'denied'
}

// store what the device already answered, and hide the pre-prompt once push is answered
async function evaluateVisibility() {
    if (!state.sdkReady || !state.oneSignalInitialized) return
    const userId = currentExternalId
    const status = await readPushStatus()
    if (!status || currentExternalId !== userId) return
    // Native has no browser Notification API, so this read is how an earlier answer is learned. 'default' never
    // replaces an answer: a grant the OS dialog just returned can reach the SDK late.
    setState({
        isPushOptedIn: status.optedIn,
        pushStatusRead: true,
        ...(status.permission !== 'default' && { permissionState: status.permission }),
    })
    if (!isPushUnanswered(status) && (!heldContextualPromptUser || heldContextualPromptUser !== currentExternalId))
        setState({ showPermissionModal: false })
}

const isWithinSnooze = (closedAt: string) => Date.now() - new Date(closedAt).getTime() < NOTIF_PROMPT_SNOOZE_MS

// The context-free Home ask is the attention manager's (features/attention,
// the `push-home-fallback` ask); this store only knows the money moments.
function isPromptSnoozed(trigger: PushPromptTrigger, userId: string): boolean {
    const closedAt = getUserPreferences(userId)?.notifPromptClosedAt?.[trigger]
    return !!closedAt && isWithinSnooze(closedAt)
}

/**
 * Ask for push at a money moment (TASK-23251). Shows the pre-prompt with the
 * copy for `trigger`, unless push is already answered, this session already
 * showed a pre-prompt, or "Not now" snoozed this moment. Safe to call every
 * time the moment happens.
 */
export async function offerPushPrompt(trigger: PushPromptTrigger): Promise<void> {
    const userId = currentExternalId
    if (promptShownThisSession) return
    // never over a manager surface (the legal modal, a blocking card setup): the moment passes
    if (isAttentionInterruptOpen()) return
    if (!state.oneSignalInitialized || !userId) {
        if (!pendingPromptTriggers.includes(trigger)) pendingPromptTriggers.push(trigger)
        return
    }
    const status = await readPushStatus()
    // re-checked after the await: two moments can land in the same tick
    if (
        !status ||
        currentExternalId !== userId ||
        promptShownThisSession ||
        !isPushUnanswered(status) ||
        isAttentionInterruptOpen()
    )
        return
    if (isPromptSnoozed(trigger, userId)) return
    markPushPromptShownThisSession()
    setState({ showPermissionModal: true, promptTrigger: trigger, promptShownThisSession: true })
    posthog.capture(ANALYTICS_EVENTS.MODAL_SHOWN, { modal_type: MODAL_TYPES.NOTIFICATIONS, trigger })
}

async function offerPendingPrompts() {
    if (!state.oneSignalInitialized || !currentExternalId) return
    const queued = pendingPromptTriggers
    pendingPromptTriggers = []
    for (const trigger of queued) {
        if (promptShownThisSession) return
        await offerPushPrompt(trigger)
    }
}

// the trigger of the pre-prompt on screen, null for the carousel and waitlist asks
const activePromptTrigger = () => (state.showPermissionModal ? state.promptTrigger : null)

// initialize onesignal (web or native) via the platform adapter, once per page
function ensureInitialized(): Promise<void> {
    if (typeof window === 'undefined' || isDemoMode()) return Promise.resolve()
    if (!initializationPromise) initializationPromise = initializeNotifications()
    return initializationPromise
}

// The web SDK cannot be initialized twice in one document; there only its chunk load is retryable.
function isRetryableInitFailure(error: unknown): boolean {
    if (isChunkLoadError(error)) return true
    return isCapacitor() && !isPermanentOneSignalInitError(error)
}

// Retried on the next online or foreground edge, never on a timer, so a device that stays offline costs nothing.
function armInitRetry() {
    if (initRetryArmed) return
    initRetryArmed = true
    const retry = () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine) return
        initRetryArmed = false
        window.removeEventListener('online', retry)
        document.removeEventListener('visibilitychange', retry)
        void ensureInitialized()
    }
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', retry)
}

async function initializeNotifications() {
    // demo sessions are synthetic: no push subscription, no external_id login
    if (isDemoMode()) return

    if (typeof Notification !== 'undefined') {
        setState({ permissionState: Notification.permission as NotificationPermissionState })
        reportedPermission ??= Notification.permission
    }

    let initSucceeded = false
    try {
        const adapter = await initializeNotificationIdentity()
        initSucceeded = true
        // the state at startup is not a change, so OneSignal syncing it is never counted as an answer
        void readPermission(adapter).then((permission) => {
            reportedPermission ??= permission
        })

        // Web half of the foreground-push badge refresh (the Set dedupes the
        // shared reference with useForegroundPushRefresh's registration; on
        // native the bridge lives in useNativeAppLinks).
        if (!isCapacitor()) adapter.onNotificationReceived(onForegroundPushDelivered)

        adapter.onPermissionChange((permissionState) => {
            addBreadcrumb({ category: 'onesignal', message: 'permission change', data: { permissionState } })
            // update permission state and immediately re-evaluate ui visibility
            setState({ permissionState })
            evaluateVisibility()

            if (
                permissionRequestsInFlight > 0 ||
                permissionState === 'default' ||
                permissionState === reportedPermission
            )
                return
            const trigger = permissionRequestTrigger
            permissionRequestTrigger = null
            reportPermissionAnswer(permissionState, 'change', trigger, reportedPermission)
        })

        adapter.onSubscriptionChange(({ optedIn, previousOptedIn }) => {
            addBreadcrumb({ category: 'onesignal', message: 'subscription change', data: { optedIn } })
            // mirror OneSignal subscription state so consumers that gate on
            // `isPushOptedIn` (e.g. the home carousel CTA) react without
            // waiting for the next permissionChange event.
            setState({ isPushOptedIn: optedIn })

            // OneSignal fires `change` for every field it settles on a new
            // subscription — the opt-in, the push token, the server-assigned
            // id — and again when a token refreshes on reload. Only the one
            // false → true opt-in transition is a new subscription; every
            // other event reports the same one.
            const isNewOptIn = optedIn && !previousOptedIn
            if (!isNewOptIn) return

            // The user is already linked from init / setExternalId, so this is
            // only a retry for a login that failed there. An unconditional
            // login() on every change raced OneSignal's own subscription
            // create and re-registered the half-created subscription under
            // the user as a second record — and OneSignal sends its welcome
            // notification once per record (TASK-22209).
            void syncExternalIdLink()
            posthog.capture(ANALYTICS_EVENTS.NOTIFICATION_SUBSCRIBED)
            if (!heldContextualPromptUser || heldContextualPromptUser !== currentExternalId)
                setState({ showPermissionModal: false })
        })

        // Notification tap → PostHog. OneSignal delivers push clicks to its own
        // SDK worker (bypassing our sw.ts handler), so this is the only client-side
        // hook that sees the tap. Firing an explicit event (with the campaign carried
        // in additionalData) makes blast clicks attributable even when the tap merely
        // focuses an already-open browser tab and no `$pageview` — hence no utm capture —
        // fires. Marketing sends set `data.campaign`; transactional taps have none.
        adapter.onNotificationClick(({ deepLink, additionalData }) => {
            const campaign = typeof additionalData.campaign === 'string' ? additionalData.campaign : undefined
            const props: Record<string, unknown> = { deep_link: deepLink, channel: UTM_MEDIUMS.PUSH }
            // record the route family opened by the tap (TASK-25891) without leaking ids
            const target = typeof additionalData.deepLink === 'string' ? additionalData.deepLink : deepLink
            if (target) props.target = redactNativePath(target)
            const msg =
                messageTypeOfLink(deepLink) ??
                (typeof additionalData.deepLink === 'string' ? messageTypeOfLink(additionalData.deepLink) : undefined)
            if (msg) props.msg = msg
            if (campaign) {
                props.utm_source = UTM_SOURCES.ONESIGNAL
                props.utm_medium = UTM_MEDIUMS.PUSH
                props.utm_campaign = campaign
                if (typeof additionalData.utmContent === 'string') props.utm_content = additionalData.utmContent
            }
            posthog.capture(ANALYTICS_EVENTS.NOTIFICATION_CLICKED, props)
        })

        setState({ oneSignalInitialized: true, sdkReady: true })
        void syncExternalIdLink()
        await evaluateVisibility()
        void offerPendingPrompts()
    } catch (e) {
        initAttempts += 1
        // Only a failed init is retried: past it, the listeners and login above have already run.
        if (!initSucceeded && isRetryableInitFailure(e) && initAttempts < MAX_INIT_ATTEMPTS) {
            initializationPromise = null
            addBreadcrumb({
                category: 'onesignal',
                message: 'init failed, retry armed',
                data: { attempt: initAttempts, error: String(e) },
            })
            armInitRetry()
            return
        }
        // Settled for good, so remounts don't report the same failure again.
        // Surface Brave/Shields SDK-block failures; previously silent.
        console.warn('OneSignal init failed', e)
        if (isOriginBoundRefusalOffProduction(e)) return
        captureException(e, {
            level: 'warning',
            tags: { feature: 'onesignal', source: 'onesignal_init' },
            extra: { attempts: initAttempts },
        })
    }
}

// A OneSignal web app answers only on the origin it is registered for, so every
// preview deploy and localhost is refused by design (PEANUT-UI-STG). On staging
// or production the same refusal is a real misconfiguration and still reports.
function isOriginBoundRefusalOffProduction(e: unknown): boolean {
    if (!(e instanceof Error) || !e.message.startsWith('Can only be used on:')) return false
    const environment = inferSentryEnvironment()
    return environment === 'preview' || environment === 'development'
}

function setExternalId(externalId: string | null) {
    if (currentExternalId === externalId) return
    heldContextualPromptUser = null
    setState({ showPermissionModal: false, promptTrigger: null })
    currentExternalId = externalId
    if (externalId) countSession(externalId)
    syncExternalIdLink()
    evaluateVisibility()
    void offerPendingPrompts()
}

async function reportStartupPermission(userId: string, isCurrent: () => boolean) {
    if (
        typeof window === 'undefined' ||
        isDemoMode() ||
        startupPermissionReported.has(userId) ||
        (!isCapacitor() && typeof Notification === 'undefined')
    )
        return
    try {
        // Share the read across consumers and StrictMode effect replay, once per app load.
        let read = startupPreferenceReads.get(userId)
        if (!read) {
            read = notificationsApi.getPreferences()
            startupPreferenceReads.set(userId, read)
        }
        const preferences = await read
        let permission: NotificationPermissionState
        if (isCapacitor()) {
            await ensureInitialized()
            if (!state.oneSignalInitialized) return
            permission = await (await getOneSignalAdapter()).getPermission()
        } else {
            permission = Notification.permission
        }
        if (!isCurrent() || currentExternalId !== userId || startupPermissionReported.has(userId)) return
        startupPermissionReported.add(userId)
        const pushPermission = toPushPermission(permission)
        // Upward only: a device without a grant must not overwrite another device's grant.
        if (pushPermission === 'granted' && preferences.pushPermission !== 'granted') {
            await notificationsApi.savePreferences({ pushPermission })
        } else if (pushPermission === 'denied' && deniedFillsGap(preferences.pushPermission)) {
            await notificationsApi.savePreferences({ pushPermission })
        }
    } catch {
        // Best effort once at startup; another app load can reconcile a failed read or write.
    }
}

// update permission state from the platform adapter
async function refreshPermissionState() {
    if (typeof window === 'undefined') return
    try {
        const adapter = await getOneSignalAdapter()
        const permission = await adapter.getPermission()
        // as in evaluateVisibility: a late 'default' never replaces the answer the OS dialog just returned
        if (permission !== 'default') setState({ permissionState: permission })
        await evaluateVisibility()
    } catch {
        // adapter unavailable (e.g. SDK blocked) — leave state as-is
    }
}

// request notification permission from user; the trigger names the ask on its analytics events
async function requestPermission(
    trigger: PermissionRequestTrigger | null = activePromptTrigger()
): Promise<NotificationPermissionState> {
    if (typeof window === 'undefined' || isDemoMode()) return 'default'
    setState({ isRequestingPermission: true })
    permissionRequestTrigger = trigger
    posthog.capture(ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_REQUESTED, { trigger })
    permissionRequestsInFlight += 1
    // null: nothing answered (no prompt API, OneSignal unavailable, or a failure)
    let answer: NotificationPermissionState | null = null
    let previous: NotificationPermissionState | null = null

    try {
        if (!isCapacitor() && typeof Notification !== 'undefined') {
            // Start the browser prompt in the Continue/click gesture, before
            // any SDK import, initialization or network await. Permission is
            // independent of OneSignal availability and preview-domain setup.
            previous = Notification.permission
            const newPermission = previous === 'default' ? await Notification.requestPermission() : previous
            answer = newPermission
            setState({ permissionState: newPermission })
            void evaluateVisibility()
            if (newPermission === 'granted') {
                // Register delivery separately; a slow/unavailable provider
                // must not suppress the system prompt or hold signup here.
                void ensureInitialized()
                    .then(async () => {
                        if (!state.oneSignalInitialized) return
                        const adapter = await getOneSignalAdapter()
                        await adapter.requestPermission()
                    })
                    .catch(() => {})
            }
            return newPermission
        }
        if (!state.oneSignalInitialized) await ensureInitialized()
        if (!state.oneSignalInitialized) return 'default'
        const adapter = await getOneSignalAdapter()
        previous = await readPermission(adapter)
        const newPermission = await adapter.requestPermission()
        // A web browser without the Notification API cannot prompt, so its 'default' answers nothing.
        if (isCapacitor()) answer = newPermission
        setState({ permissionState: newPermission })
        evaluateVisibility()
        return newPermission
    } catch (error) {
        const expected = expectedPermissionAnswer(error)
        if (expected) {
            answer = expected
            addBreadcrumb({
                category: 'onesignal.permission',
                level: 'info',
                message: 'notification permission prompt was not accepted',
            })
            return 'default'
        }
        console.warn('Error requesting permission:', error)
        captureException(error, { tags: { source: 'onesignal_request_permission' } })
        return 'default'
    } finally {
        permissionRequestsInFlight -= 1
        // An already granted permission asked again showed no prompt and changed nothing.
        if (answer && !(answer === 'granted' && previous === 'granted')) {
            permissionRequestTrigger = null
            reportPermissionAnswer(answer, 'request', trigger, previous)
        }
        setState({ isRequestingPermission: false })
    }
}

// Snoozes the moment that asked. `notifModalClosedAt` is still written: the
// manager's ledger reads it as the Home ask's legacy snooze, so a money-moment
// "Not now" keeps silencing the Home ask the way it did before.
function recordPromptClosed(trigger: PushPromptTrigger | null) {
    const userId = currentExternalId ?? undefined
    const closedAt = new Date().toISOString()
    updateUserPreferences(userId, {
        notifModalClosedAt: closedAt,
        ...(trigger && {
            notifPromptClosedAt: { ...getUserPreferences(userId)?.notifPromptClosedAt, [trigger]: closedAt },
        }),
    })
}

// close modal when user dismisses it
function closePermissionModal() {
    const trigger = activePromptTrigger()
    setState({ showPermissionModal: false })
    recordPromptClosed(trigger)
    // a money-moment "Not now" also snoozes the Home ask, in the ledger the manager reads
    if (currentExternalId && trigger && trigger !== PUSH_PROMPT_TRIGGERS.HOME_FALLBACK)
        ledgerActions.snoozed(currentExternalId, 'push-home-fallback', Date.now() + NOTIF_PROMPT_SNOOZE_MS)
    posthog.capture(ANALYTICS_EVENTS.MODAL_DISMISSED, { modal_type: MODAL_TYPES.NOTIFICATIONS, trigger })
}

// update permission state after user interacts with permission prompt
async function afterPermissionAttempt() {
    // an OS dialog the user closed without answering snoozes like "Not now"
    const trigger = activePromptTrigger()
    setState({ showPermissionModal: false })
    recordPromptClosed(trigger)
    await refreshPermissionState()
}

export function resetPushPromptForTests() {
    promptShownThisSession = false
    heldContextualPromptUser = null
    pendingPromptTriggers = []
    permissionRequestTrigger = null
    permissionRequestsInFlight = 0
    reportedPermission = null
    setState({ showPermissionModal: false, promptTrigger: null, promptShownThisSession: false })
}

export function useNotifications() {
    const { user, isFetchingUser, userFetchError, isLoggingOut } = useAuth()
    const appLocked = useAppLocked()
    const externalId = user?.user.userId
    const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

    // logged-out visitors of public pages never load the push SDK
    useEffect(() => {
        if (externalId) ensureInitialized()
    }, [externalId])

    useEffect(() => {
        if (appLocked || isFetchingUser || userFetchError || isLoggingOut) return
        setExternalId(externalId ?? null)
    }, [externalId, appLocked, isFetchingUser, userFetchError, isLoggingOut])

    useEffect(() => {
        if (!externalId || appLocked || isFetchingUser || userFetchError || isLoggingOut) return
        let active = true
        void reportStartupPermission(externalId, () => active)
        return () => {
            active = false
        }
    }, [externalId, appLocked, isFetchingUser, userFetchError, isLoggingOut, snapshot.oneSignalInitialized])

    return {
        showPermissionModal: snapshot.showPermissionModal,
        promptTrigger: snapshot.promptTrigger,
        promptShownThisSession: snapshot.promptShownThisSession,
        contextualPromptShownThisSession:
            snapshot.promptShownThisSession && snapshot.promptTrigger !== PUSH_PROMPT_TRIGGERS.HOME_FALLBACK,
        requestPermission,
        closePermissionModal,
        afterPermissionAttempt,
        permissionState: snapshot.permissionState,
        isPermissionDenied: snapshot.permissionState === 'denied',
        isPermissionGranted: snapshot.permissionState === 'granted',
        isPushOptedIn: snapshot.isPushOptedIn,
        isRequestingPermission: snapshot.isRequestingPermission,
        refreshPermissionState,
        oneSignalInitialized: snapshot.oneSignalInitialized,
        pushStatusRead: snapshot.pushStatusRead,
    }
}
