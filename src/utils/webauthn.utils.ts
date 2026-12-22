import * as Sentry from '@sentry/nextjs'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { nativePasskeyFailure } from './native-passkey-errors'
import { isIOSNative } from '@/utils/capacitor'

/**
 * Retry configuration for WebAuthn operations
 *
 * WHY: Android Credential Manager has transient NotReadableError issues
 * - Google Chrome bug: https://bugs.chromium.org/p/chromium/issues/detail?id=1369230
 * - GitHub discussion: https://github.com/github/webauthn-json/issues/91
 * - Workaround: preventSilentAccess() used by GitHub/Microsoft/Google
 *
 * MONITORING: Check Sentry for "passkey-registration retry attempt" events
 * - High retry rate (>10%) = investigate root cause
 * - Low success rate (<30%) = retry might not help, needs deeper fix
 */
const WEBAUTHN_RETRY_CONFIG = {
    maxRetries: 2, // Limited to prevent infinite loops
    retryDelay: 1000, // 1s - balance between UX and OS recovery time
    retriableErrors: ['NotReadableError'], // ONLY NotReadableError (transient Android issue)
}

const IOS_LOGIN_RECOVERY_DELAY_MS = 250
// The word between the class and the code is localised: "error 1004" (en), "1004)" (es), "erro 1004" (pt).
const IOS_AUTHORIZATION_FAILED = /AuthenticationServices\.AuthorizationError\D{0,12}1004\b/

type IOSLoginRetryReason = 'authorization_failed' | 'verification_rejected'

function iosLoginRetryReason(error: unknown): IOSLoginRetryReason | null {
    if (!(error instanceof Error)) return null
    if (IOS_AUTHORIZATION_FAILED.test(error.message)) return 'authorization_failed'
    if (error.name === 'PasskeyVerifyRejectedError') return 'verification_rejected'
    return null
}

/**
 * Recover the two bounded iOS failures seen in the same cold-start login:
 *
 * - AuthenticationServices 1004 before the credential chooser appears.
 * - A server-rejected assertion after the user selects a stale credential from
 *   a device that holds several Peanut passkeys.
 *
 * Each reason has its own one-retry budget, so the observed 1004 -> stale key ->
 * valid key sequence can complete from one Log In tap. A real cancellation
 * (1001 / NotAllowedError) is never retried, and no reason can loop.
 */
export async function withIOSPasskeyLoginRecovery<T>(operation: () => Promise<T>): Promise<T> {
    if (!isIOSNative()) return operation()

    const usedReasons = new Set<IOSLoginRetryReason>()
    while (true) {
        try {
            return await operation()
        } catch (error) {
            const reason = iosLoginRetryReason(error)
            if (!reason || usedReasons.has(reason)) throw error
            usedReasons.add(reason)

            Sentry.addBreadcrumb({
                category: 'passkey.login',
                message: 'Retrying recoverable iOS passkey login failure',
                level: 'info',
                data: { reason, retryNumber: usedReasons.size },
            })
            posthog.capture(ANALYTICS_EVENTS.PASSKEY_LOGIN_RETRY, {
                retry_reason: reason,
                retry_number: usedReasons.size,
                native: true,
            })
            await delay(IOS_LOGIN_RECOVERY_DELAY_MS)
        }
    }
}

export enum WebAuthnErrorName {
    NotAllowed = 'NotAllowedError',
    NotReadable = 'NotReadableError',
    InvalidState = 'InvalidStateError',
    NotSupported = 'NotSupportedError',
}

/**
 * true when an earlier passkey prompt still owns the authenticator: our own
 * CeremonyConflictError by name, iOS InvalidStateError "another passkey request
 * is already in progress" and chromium "a request is already pending" by
 * message. the sdk may wrap it, so one level of `cause` is read too.
 */
export function isPasskeyBusyError(error: unknown): boolean {
    for (let e: unknown = error, depth = 0; e instanceof Error && depth < 2; e = e.cause, depth++) {
        if (e.name === 'CeremonyConflictError' || e.name === 'PasskeyRequestSettlingError') return true
        if (/already (in progress|pending)/i.test(e.message)) return true
    }
    return false
}

/**
 * true when native still holds an abandoned Android passkey request after the
 * controller's bounded wait and one retry (store binaries whose cancel waits for
 * the provider). The next tap tries native again, so this is not a hard lock.
 */
export function isPasskeyCleanupPendingError(error: unknown): boolean {
    for (let e: unknown = error, depth = 0; e instanceof Error && depth < 2; e = e.cause, depth++) {
        if (e.name === 'PasskeyCleanupPendingError' || /passkey cleanup is unconfirmed/i.test(e.message)) return true
    }
    return false
}

/**
 * true when the passkey sheet never settled and our own guard ended the wait.
 * Nothing was signed, so the next tap may try again. Signing wrappers can keep
 * the guard's text and drop its name, and one level of `cause` is read too.
 */
export function isCeremonyTimeoutError(error: unknown): boolean {
    for (let e: unknown = error, depth = 0; e instanceof Error && depth < 2; e = e.cause, depth++) {
        if (e.name === 'CeremonyTimeoutError' || /passkey ceremony did not settle/i.test(e.message)) return true
    }
    return false
}

export type PasskeyErrorClassification = { code: PasskeyErrorCode; message: string }

// Curated copy keyed by code. Never surface raw error.message / server bodies to
// the user (those go to Sentry only); these strings are the only thing shown.
// Keys are the closed set of classification codes — `PasskeyErrorCode` below —
// so a new code can't silently fall into the wrong handler branch downstream.
const PASSKEY_LOGIN_MESSAGES = {
    PASSKEY_NOT_FOUND: 'This app couldn’t access your passkey.',
    LOGIN_CANCELED: 'Passkey verification wasn’t completed. Try again when ready.',
    PASSKEY_ASSOCIATION_UNAVAILABLE:
        'Passkey verification is temporarily unavailable. Wait a few seconds and try again.',
    PASSKEY_DEVICE_LOCKED: 'Unlock the device, then try again.',
    PASSKEY_BIOMETRY_REQUIRED: 'Use Face ID or Touch ID to verify the passkey, then try again.',
    PASSKEY_INTERRUPTED: 'Something interrupted the passkey prompt. Please try again.',
    PASSKEY_UNSUPPORTED: 'Passkeys aren’t available on this device or browser yet. Please try again on another device.',
    PASSKEY_PROVIDER_UNSUPPORTED:
        'The password manager on this phone saved a passkey that Peanut can’t verify. Sign up on another device.',
    PASSKEY_STATE: 'There was a problem with the passkey on this device. Restart the app and try again.',
    PASSKEY_SETTLING: 'The last passkey prompt is still closing. Wait a few seconds and try again.',
    PASSKEY_STILL_OPEN:
        'The last passkey request is still open on this phone. Close any passkey window and try again. If it keeps happening, close and reopen the app.',
    PASSKEY_ORIGIN:
        'Passkeys aren’t available in this app right now. Update Peanut, or contact support if this continues.',
    NETWORK: 'Couldn’t reach Peanut’s servers. Check your connection and try again.',
    RATE_LIMITED: 'Too many attempts. Wait a bit and try again.',
    // flow-neutral wording — classifyPasskeyError also serves the signup ceremony
    CEREMONY_TIMEOUT: 'This is taking longer than it should. Please try again.',
    PASSKEY_NOT_READY: 'The app is still getting ready for passkeys. Wait a moment and try again.',
    ACCOUNT_DELETED: 'This account was deleted. Sign up to create a new one.',
    LOGIN_ERROR: 'We couldn’t verify your passkey. Please try again, or contact support if it keeps happening.',
} as const satisfies Record<string, string>

export type PasskeyErrorCode = keyof typeof PASSKEY_LOGIN_MESSAGES

/**
 * PasskeyErrorCode → `setup.*` catalog key, for codes whose copy already
 * exists translated. Render sites resolve these with useTranslations('setup');
 * codes not listed fall back to the English message the error carries.
 */
const PASSKEY_ERROR_SETUP_KEYS = {
    PASSKEY_NOT_FOUND: 'passkey.notFound',
    LOGIN_CANCELED: 'passkey.notCompleted',
    PASSKEY_ASSOCIATION_UNAVAILABLE: 'passkey.associationUnavailable',
    PASSKEY_DEVICE_LOCKED: 'passkey.deviceLocked',
    PASSKEY_BIOMETRY_REQUIRED: 'passkey.biometryRequired',
    CEREMONY_TIMEOUT: 'passkey.tookTooLong',
    PASSKEY_NOT_READY: 'passkey.notReady',
    PASSKEY_STATE: 'passkey.deviceState',
    PASSKEY_SETTLING: 'passkey.settling',
    PASSKEY_STILL_OPEN: 'passkey.stillOpen',
    PASSKEY_INTERRUPTED: 'passkey.interrupted',
    NETWORK: 'passkey.serverUnreachable',
    RATE_LIMITED: 'passkey.rateLimited',
    PASSKEY_UNSUPPORTED: 'passkey.unsupported',
    PASSKEY_PROVIDER_UNSUPPORTED: 'testTransaction.errors.passkeyProviderUnsupported',
    PASSKEY_ORIGIN: 'passkey.origin',
    ACCOUNT_DELETED: 'passkey.accountDeleted',
    LOGIN_ERROR: 'passkey.loginError',
} as const satisfies Record<PasskeyErrorCode, string>

type PasskeyPlatform = 'android' | 'ios' | 'desktop'

const PASSKEY_UNSUPPORTED_SETUP_KEYS = {
    android: 'passkey.unsupported',
    ios: 'passkey.unsupportedIos',
    desktop: 'passkey.unsupportedDesktop',
} as const satisfies Record<PasskeyPlatform, string>

type PasskeyErrorSetupKey =
    | (typeof PASSKEY_ERROR_SETUP_KEYS)[PasskeyErrorCode]
    | (typeof PASSKEY_UNSUPPORTED_SETUP_KEYS)[PasskeyPlatform]

// Same split as useDeviceType, inlined so this widely imported module stays free of the hook.
function passkeyPlatform(): PasskeyPlatform {
    if (typeof navigator === 'undefined') return 'desktop'
    const ua = navigator.userAgent
    if (/android/i.test(ua)) return 'android'
    const isDesktopChrome = /Macintosh/.test(ua) && /Chrome\//.test(ua) && !/CriOS/.test(ua)
    if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1 && !isDesktopChrome)) {
        return 'ios'
    }
    return 'desktop'
}

/** Reads the classification code off a thrown PasskeyError, if it carries one. */
export function getPasskeyErrorCode(error: unknown): PasskeyErrorCode | undefined {
    if (!(error instanceof Error) || error.name !== 'PasskeyError') return undefined
    const code = (error as Error & { code?: unknown }).code
    return typeof code === 'string' && code in PASSKEY_LOGIN_MESSAGES ? (code as PasskeyErrorCode) : undefined
}

/**
 * Maps a login failure to the `setup.*` i18n key for its curated copy, or
 * undefined when no translated equivalent exists (the caller then renders the
 * error's own English message as the fallback).
 */
export function getPasskeyErrorSetupKey(error: unknown): PasskeyErrorSetupKey | undefined {
    const code = getPasskeyErrorCode(error)
    return code ? getPasskeySetupKey(code) : undefined
}

export function getPasskeySetupKey(code: PasskeyErrorCode): PasskeyErrorSetupKey {
    if (code === 'PASSKEY_UNSUPPORTED') return PASSKEY_UNSUPPORTED_SETUP_KEYS[passkeyPlatform()]
    return PASSKEY_ERROR_SETUP_KEYS[code]
}

/**
 * zerodev's toWebAuthnKey reads passkey-server responses with no HTTP-status
 * check, so a non-2xx surfaces as a raw TypeError thrown from deep inside the
 * SDK. Two shapes, two meanings:
 * - `.replace is not a function` / `evaluating 'e.replace'` (WebKit) and
 *   `reading 'replace'` / `reading 'challenge'` (V8): /login/options or
 *   /register/options returned an error body and @simplewebauthn's base64url
 *   decoder got no challenge. Nothing was authenticated and nothing is known
 *   about this device's passkey, so it must not classify as LOGIN_ERROR (whose
 *   handler wipes the session).
 * - `…verification.verified`: /login/verify rejected this device's assertion
 *   (PEANUT-UI-R0V). That is a real login failure; it keeps the LOGIN_ERROR
 *   path, just with a readable message.
 */
const PASSKEY_SERVER_TYPE_ERROR =
    /\.replace is not a function|evaluating '[^']*\.replace'|reading '(?:replace|challenge)'/i
const LOGIN_NOT_VERIFIED_TYPE_ERROR = /verif(ication|ied)/i

export class PasskeyServerError extends Error {
    constructor(cause: Error) {
        super('Passkey server request failed')
        this.name = 'PasskeyServerError'
        this.cause = cause
    }
}

// a 429 on login verify keeps its retry window but shows the rate-limit copy (TASK-22431)
const isRateLimited = (error: Error) => (error as { status?: unknown }).status === 429

export function normalizePasskeyServerError(error: unknown): unknown {
    if (error instanceof Error && error.name === 'PasskeyVerifyRetryableError' && isRateLimited(error)) return error
    if (
        error instanceof Error &&
        (error.name === 'PasskeyOptionsFailedError' || error.name === 'PasskeyVerifyRetryableError')
    )
        return new PasskeyServerError(error)
    if (!(error instanceof TypeError)) return error
    const message = error.message ?? ''
    if (PASSKEY_SERVER_TYPE_ERROR.test(message)) return new PasskeyServerError(error)
    if (LOGIN_NOT_VERIFIED_TYPE_ERROR.test(message)) return new Error('Login not verified')
    return error
}

/**
 * @capgo/capacitor-passkey (8.2.2, still true on 8.5.1) drops the DOM error
 * name on the native path twice over: the Android plugin maps every
 * non-`CreatePublicKeyCredentialDomException` to `"UnknownError"`, and the JS
 * shim's `normalizePluginError` returns Capacitor's rejection unchanged
 * whenever it is already an `Error` — which `CapacitorException` always is, and
 * it never sets `name`. So a user dismissing the Android Credential Manager
 * sheet arrives here as `Error("User cancelled the selector")` instead of
 * `NotAllowedError`, and every caller that switches on `err.name` falls through
 * to its unknown-failure branch (generic help modal + a `passkey_setup_error`
 * Sentry report for something the user did on purpose).
 *
 * Recovering the name from the plugin's `code`/`data.name` is not enough on its
 * own — the cancellation exceptions are the ones flattened to `UnknownError` —
 * so androidx's cancellation and no-provider messages are mapped explicitly.
 */
const ANDROID_CANCELLATION_MESSAGE =
    /user cancelled the selector|activity is cancelled by the user|cancelled by the user/i
const ANDROID_NO_CREATE_OPTION_MESSAGE = /no create options|no credential available to create/i

type PluginRejection = Error & { code?: unknown; data?: { name?: unknown } }

function pluginErrorName(error: PluginRejection): string | undefined {
    if (typeof error.code === 'string' && error.code.endsWith('Error')) return error.code
    const dataName = error.data?.name
    return typeof dataName === 'string' && dataName.endsWith('Error') ? dataName : undefined
}

export function normalizeNativePasskeyError(error: unknown): unknown {
    if (!(error instanceof Error) || error.name !== 'Error') return error
    const rejection = error as PluginRejection
    const message = rejection.message ?? ''
    const recovered =
        ANDROID_CANCELLATION_MESSAGE.test(message) || ANDROID_NO_CREATE_OPTION_MESSAGE.test(message)
            ? WebAuthnErrorName.NotAllowed
            : pluginErrorName(rejection)
    if (!recovered || recovered === 'UnknownError') return error
    // Renaming in place keeps the original stack and the plugin's own fields.
    rejection.name = recovered
    return rejection
}

function isNetworkError(error: Error): boolean {
    if (error.name === 'TypeError' && /fetch|network/i.test(error.message)) return true
    // "Load failed" is WebKit's message for a failed fetch (common when the
    // request fires right as the app foregrounds from the passkey sheet);
    // "Request timed out" is the native HTTP layer's.
    return /failed to fetch|load failed|network ?error|time(?:out|d out)|connection|offline/i.test(error.message)
}

/**
 * Maps a passkey/WebAuthn failure to a curated { code, message } pair.
 * Classification order: specific native reason → DOMException name → network heuristic → fallback.
 */
export function classifyPasskeyError(error: unknown): PasskeyErrorClassification {
    const normalized = normalizeNativePasskeyError(error)
    const err = normalized instanceof Error ? normalized : new Error(String(normalized))
    let code: PasskeyErrorCode = 'LOGIN_ERROR'
    const nativeReason = nativePasskeyFailure(err)
    const nativeCodes = {
        association_unavailable: 'PASSKEY_ASSOCIATION_UNAVAILABLE',
        association_mismatch: 'PASSKEY_ORIGIN',
        device_locked: 'PASSKEY_DEVICE_LOCKED',
        biometry_required: 'PASSKEY_BIOMETRY_REQUIRED',
        authorization_failed: 'PASSKEY_INTERRUPTED',
        canceled: 'LOGIN_CANCELED',
        // The unsupported copy already names the fixes: a Google account, Play Services, a screen lock.
        setup_required: 'PASSKEY_UNSUPPORTED',
        provider_failed: 'PASSKEY_INTERRUPTED',
        credential_missing: 'PASSKEY_NOT_FOUND',
    } as const satisfies Record<NonNullable<ReturnType<typeof nativePasskeyFailure>>, PasskeyErrorCode>
    if (nativeReason) {
        const nativeCode = nativeCodes[nativeReason]
        return { code: nativeCode, message: PASSKEY_LOGIN_MESSAGES[nativeCode] }
    }
    switch (err.name) {
        case WebAuthnErrorName.NotAllowed:
            code = 'LOGIN_CANCELED'
            break
        case WebAuthnErrorName.NotReadable:
            code = 'PASSKEY_INTERRUPTED'
            break
        case WebAuthnErrorName.NotSupported:
            code = 'PASSKEY_UNSUPPORTED'
            break
        case 'PasskeyProviderUnsupportedError':
            code = 'PASSKEY_PROVIDER_UNSUPPORTED'
            break
        case WebAuthnErrorName.InvalidState:
            code = 'PASSKEY_STATE'
            break
        case 'SecurityError':
            code = 'PASSKEY_ORIGIN'
            break
        // Native NoCredentialException means this app could not access a matching credential.
        case 'NotFoundError':
            code = 'PASSKEY_NOT_FOUND'
            break
        // Chromium: "A request is already pending." — an earlier prompt still owns the authenticator
        case 'OperationError':
            code = 'PASSKEY_INTERRUPTED'
            break
        // ceremony guards from passkeyCeremony.utils (TASK-21782)
        case 'CeremonyTimeoutError':
            code = 'CEREMONY_TIMEOUT'
            break
        case 'CeremonyConflictError':
            code = 'PASSKEY_INTERRUPTED'
            break
        case 'PasskeyRequestSettlingError':
            code = 'PASSKEY_SETTLING'
            break
        case 'PasskeyShimNotReadyError':
            code = 'PASSKEY_NOT_READY'
            break
        case 'PasskeyCleanupPendingError':
            code = 'PASSKEY_STILL_OPEN'
            break
        // install known-dead — only an app restart re-runs it, so send the
        // restart copy instead of the transient "wait a moment" one
        case 'PasskeyShimFailedError':
            code = 'PASSKEY_STATE'
            break
        case 'PasskeyVerifyRetryableError':
            code = isRateLimited(err) ? 'RATE_LIMITED' : 'NETWORK'
            break
        case 'PasskeyServerError':
        case 'PasskeyOptionsFailedError':
            code = 'NETWORK'
            break
        case 'PasskeyRateLimitedError':
            code = 'RATE_LIMITED'
            break
        case 'PasskeyAccountDeletedError':
            code = 'ACCOUNT_DELETED'
            break
        default:
            if (isNetworkError(err)) code = 'NETWORK'
    }
    return { code, message: PASSKEY_LOGIN_MESSAGES[code] }
}

/**
 * Delays execution for specified milliseconds
 */
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Wraps WebAuthn operations with automatic retry for transient Android errors
 *
 * @param operation - Async function to execute (e.g., () => handleRegister(username))
 * @param operationName - Name for Sentry logging (e.g., 'passkey-registration')
 * @param maxRetries - Max retry attempts (default: 2)
 * @returns Result of the operation
 */
export async function withWebAuthnRetry<T>(
    operation: () => Promise<T>,
    operationName: string = 'webauthn-operation',
    maxRetries: number = WEBAUTHN_RETRY_CONFIG.maxRetries
): Promise<T> {
    let lastError: Error | undefined

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
        try {
            const result = await operation()

            // Success - log if it was a retry
            if (attempt > 1) {
                Sentry.addBreadcrumb({
                    message: `${operationName} succeeded on retry ${attempt - 1}`,
                    level: 'info',
                    data: { attempt, maxRetries },
                })
            }

            return result
        } catch (error) {
            lastError = error as Error
            const isLastAttempt = attempt > maxRetries

            // Check if error is retriable
            const isRetriable = WEBAUTHN_RETRY_CONFIG.retriableErrors.includes(lastError.name)

            if (!isRetriable || isLastAttempt) {
                // Not retriable or no more retries - throw immediately
                throw lastError
            }

            // Log retry attempt to Sentry for monitoring
            Sentry.addBreadcrumb({
                message: `${operationName} retry attempt`,
                level: 'warning',
                data: {
                    errorName: lastError.name,
                    errorMessage: lastError.message,
                    attempt,
                    maxRetries,
                    willRetry: true,
                },
            })

            // Android workaround: Clear any stuck credential prompts
            if (typeof navigator !== 'undefined' && navigator.credentials?.preventSilentAccess) {
                try {
                    await navigator.credentials.preventSilentAccess()
                } catch (e) {
                    // Silent fail - this is a best-effort workaround
                    Sentry.addBreadcrumb({
                        message: 'preventSilentAccess failed',
                        level: 'info',
                        data: { errorName: (e as Error)?.name },
                    })
                }
            }

            // Wait before retrying
            await delay(WEBAUTHN_RETRY_CONFIG.retryDelay)
        }
    }

    // Should never reach here, but TypeScript needs this
    throw lastError || new Error(`${operationName} failed after ${maxRetries} retries`)
}

/**
 * Help-drawer key, not a WebAuthn error name. iOS reports a passkey it refused
 * to save (iCloud Passwords off) the same way as a dismissed sheet, so repeated
 * cancels on one signup step open this.
 */
export const PASSKEY_NOT_SAVED_HELP = 'PasskeyNotSaved'

/**
 * Platform-specific troubleshooting steps for common issues
 *
 * IMPORTANT: These are suggestions based on community reports, not official fixes
 * Sources:
 * - Android NotReadableError: https://github.com/w3c/webauthn/issues/1879
 * - Community discussions: Stack Overflow, GitHub issues from major implementations
 *
 * ANDROID SECURITY PATCHES ISSUE:
 * - Budget Android devices (Redmi, Realme, etc.) often stop receiving security updates after 1-2 years
 * - Google Play Services (which handles WebAuthn) requires recent security patches for full passkey support
 * - Devices with security patches >6 months old may have outdated Play Services with WebAuthn bugs
 * - This is especially common on devices <$200 where OEMs abandon update support quickly
 * - User will see NotAllowedError even with screen lock enabled if Play Services is outdated
 *
 * RISK: If Android/iOS change their credential manager behavior, these may become outdated
 */
// Step ids, not copy — PasskeySetupHelpDrawer resolves them against
// setup.passkey.help.steps.* so the guidance is translatable.
export const PASSKEY_TROUBLESHOOTING_STEPS = {
    android: {
        // Native default — unknown/unclassified errors in the app shell.
        default: ['signInGoogle', 'updatePlayServices', 'enableScreenLock', 'restartApp'],
        NotReadableError: ['restartDevice', 'updatePlayServices', 'enableScreenLockSettings'],
        NotAllowedError: ['ensureSignedInGoogle', 'enableScreenLock', 'updatePlayServices', 'turnOffVpnPrivacy'],
    },
    ios: {
        default: ['enableIcloudKeychain', 'enableBiometrics', 'restartApp'],
        NotAllowedError: [
            // First because it's the dominant field case: a wedged third-party
            // credential provider refuses every assertion until unlocked or the
            // device restarts (TASK-20000).
            'unlockPasswordManager',
            'enableBiometrics',
            'enableIcloudKeychain',
            'turnOffVpn',
            'restartDevice',
        ],
        [PASSKEY_NOT_SAVED_HELP]: ['openAppleAccount', 'turnOnIcloudPasswords', 'setPasscode', 'unlockPasswordManager'],
    },
    web: {
        // generic fallback for desktop/unsupported platforms
        default: ['exitIncognito', 'checkSecuritySettings', 'restartDevice', 'updateBrowserOs'],
    },
} as const

/**
 * Platform-specific warnings for common issues — warning ids resolved against
 * setup.passkey.help.warnings.* by PasskeySetupHelpDrawer.
 */
export const PASSKEY_WARNINGS = {
    android: {
        NotAllowedError: 'androidSecurityUpdates',
    },
} as const

/**
 * Records a WebAuthn ceremony failure during transaction signing (userOp /
 * EIP-712) as a dedicated PostHog event, so the trend is watchable without
 * mining `$exception` by message substring. NotAllowedError dominates: iOS
 * third-party credential providers (1Password) can wedge and refuse every
 * assertion until unlocked or the device restarts (TASK-20000, ~45 users in
 * the 30 days to 2026-06-10). No-ops for anything other than a WebAuthn
 * failure or a ceremony timeout, so signing catch blocks need no pre-filter.
 */
const SIGN_FAILURE_NAMES = new Set<string>([...Object.values(WebAuthnErrorName), 'CeremonyTimeoutError'])

/**
 * useZeroDev captures the raw WebAuthn failure with full context before throwing
 * the curated PasskeyError — and for a plain user cancel it deliberately captures
 * nothing on web. Re-reporting the wrapper at a call site adds a context-free
 * duplicate and undoes that silence.
 */
export function isAlreadyReported(error: unknown): boolean {
    return error instanceof Error && error.name === 'PasskeyError'
}

export function capturePasskeySignFailure(error: unknown, context: string): void {
    if (!(error instanceof Error) || !SIGN_FAILURE_NAMES.has(error.name)) return
    posthog.capture(ANALYTICS_EVENTS.PASSKEY_SIGN_FAILED, { error_name: error.name, context })
}
