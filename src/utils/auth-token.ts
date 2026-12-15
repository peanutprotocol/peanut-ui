// client-side jwt token management.
// web: the token lives in a readable cookie; we mirror it into the
//      Authorization header (existing behavior, 40+ call sites).
// capacitor: three session modes, detected once per launch:
//   'guarded' — the token sits in biometric-guarded Keychain/Keystore
//      (issue #2472). JS only materializes it after a successful biometric
//      assertion (unlockGuardedToken); suspendAuthSession drops it again when
//      the app lock engages. authReady() parks every API caller while locked,
//      so a locked app never emits an unauthenticated request.
//   'plain' — legacy Preferences storage (older binaries without the plugin,
//      or devices without enrolled biometrics). Byte-for-byte the previous
//      behavior: hydrate at startup, WebAuthn deterrent gate only.
//   'none' — no stored session.
// Native storage survives webview data eviction, which is what broke
// localStorage-based header auth (PEANUT-UI-QTQ). The CapacitorHttp cookie jar
// is no longer the credential store (its Android GET proxy stalls,
// PEANUT-UI-R44), but older cookie-auth binaries keep working: the server
// still accepts the jwt-token cookie, and hasNativeSession falls back to the
// jar.

import Cookies from 'js-cookie'
import { isCapacitor } from './capacitor'
import { PEANUT_API_URL } from '@/constants/general.consts'
import { OPEN_GATED } from '@/constants/app-lock.consts'
import { getLockState, setLockState } from './app-lock-state'
import { forgetAnswerDraft } from '@/features/paperwork-verification/answerDraft'
import { setSessionVerified } from '@/utils/verified-session'
import {
    GuardedStoreError,
    canWriteSilently,
    guardedDelete,
    guardedRead,
    guardedWrite,
    isBiometryEnrolled,
    isGuardedStoreSupported,
} from './secure-token-store'

// Guarded mode is used only when the app-open lock is enabled AND the native
// plugin is present. With OPEN_GATED off (default) the JWT stays in plain
// Preferences so the app opens without a biometric — see app-lock.consts.ts.
function guardedModeEnabled(): boolean {
    return OPEN_GATED && isGuardedStoreSupported()
}

const JWT_COOKIE_KEY = 'jwt-token'
const JWT_STORAGE_KEY = 'jwt-token'
// Non-secret presence marker for the guarded token. Deleting it makes the app
// look signed out (login screen) — never an open session — because the JWT
// itself stays unreadable without a biometric. That is what makes the lock
// decision fail closed without having to prompt just to know a session exists.
const GUARDED_MARKER_KEY = 'guarded-token-present'

export type SessionMode = 'guarded' | 'plain' | 'none'
export type UnlockResult = 'unlocked' | 'cancelled' | 'session-gone' | 'downgraded'

let nativeToken: string | null = null
let hydration: Promise<void> | null = null
let sessionMode: Promise<SessionMode> | null = null
// bumped on every clearAuthToken; lets in-flight requests detect that the
// session was wiped underneath them (see useUserQuery's sliding refresh)
let clearEpoch = 0
// bumped on both clearAuthToken and suspendAuthSession; lets in-flight
// hydration and biometric unlock detect that the session was cleared or
// re-locked while they were awaiting native bridges
let sessionGen = 0
// serializes native storage mutations (Preferences.set/remove and
// guardedWrite/guardedDelete) so an already-started token write always commits
// before clearAuthToken() deletes storage, and any write queued after clear
// sees the bumped clearEpoch and bails out
let storageWriteChain: Promise<void> = Promise.resolve()

function enqueueNativeStorageOp<T>(op: () => Promise<T>): Promise<T> {
    const next = storageWriteChain.then(op, op)
    storageWriteChain = next.then(
        () => undefined,
        () => undefined
    )
    return next
}

// While the guarded session is locked, authReady() returns this gate's promise
// instead of resolving — API callers park here until unlock re-materializes
// the token (or a clear tears the session down).
let readyGate: { promise: Promise<void>; resolve: () => void } | null = null

function armReadyGate(): void {
    if (readyGate) return
    let resolve!: () => void
    const promise = new Promise<void>((r) => (resolve = r))
    readyGate = { promise, resolve }
}

function releaseReadyGate(): void {
    readyGate?.resolve()
    readyGate = null
}

/*
 * Resolves with the plugin wrapped in an object, never with the plugin itself:
 * awaiting a value probes its .then, and Capacitor's plugin proxy turns that
 * probe into a "Preferences.then()" plugin call that rejects on every
 * platform — which silently broke all Preferences reads (the stored session
 * looked absent on cold start).
 */
async function getPreferences() {
    const { Preferences } = await import('@capacitor/preferences')
    return { Preferences }
}

async function detectSessionMode(): Promise<SessionMode> {
    if (guardedModeEnabled()) {
        try {
            const { Preferences } = await getPreferences()
            const marker = await Preferences.get({ key: GUARDED_MARKER_KEY })
            if (marker.value) return 'guarded'
        } catch {
            // can't tell whether a guarded session exists — stay locked rather
            // than fall open onto a weaker path
            return 'guarded'
        }
    }
    try {
        const { Preferences } = await getPreferences()
        const { value } = await Preferences.get({ key: JWT_STORAGE_KEY })
        if (value) return 'plain'
    } catch {}
    try {
        const { CapacitorCookies } = await import('@capacitor/core')
        const cookies = await CapacitorCookies.getCookies({ url: PEANUT_API_URL })
        if (cookies?.[JWT_COOKIE_KEY]) return 'plain'
    } catch {}
    return 'none'
}

/**
 * capacitor-only: which token-storage path is this launch on? Memoized —
 * login, migration, and clearAuthToken update it in place.
 */
export function getSessionMode(): Promise<SessionMode> {
    if (!isCapacitor()) return Promise.resolve('none')
    if (!sessionMode) sessionMode = detectSessionMode()
    return sessionMode
}

async function hydrateFromPreferences(): Promise<void> {
    const gen = sessionGen
    // Wait for any pending storage write/clear to settle before reading Preferences,
    // so hydration cannot read a token that clearAuthToken() is still draining.
    await storageWriteChain
    if (sessionGen !== gen || nativeToken !== null) return
    try {
        const { Preferences } = await getPreferences()
        const { value } = await Preferences.get({ key: JWT_STORAGE_KEY })
        // a logout, lock, or login that raced hydration supersedes the stored value
        if (sessionGen !== gen) return
        if (value && nativeToken === null) {
            nativeToken = value
        }
    } catch {
        // plugin missing (older binary running OTA'd JS) — those builds still
        // authenticate via the CapacitorHttp cookie jar, so this is benign.
    }
    if (sessionGen !== gen || nativeToken !== null) return
    // Legacy cookie-auth sessions (created by older binaries before header auth)
    // hold the JWT only in the CapacitorHttp cookie jar, never in Preferences.
    // Mirror it into the in-memory cache so getAuthHeaders() attaches the
    // Authorization header on EVERY request. Without this, header-only requests
    // that can't fall back to the cookie jar go out unauthenticated: notably
    // POSTs like /manteca/qr-payment/init 400 with "authorization required",
    // while GETs still work via the native-http cookie fallback — a confusing
    // split that surfaced as "cannot pay through QR" (PEANUT-UI-R44 cohort).
    // iOS-only in practice: Android's CapacitorCookies.getCookies evals
    // document.cookie and ignores its url param, so the api-domain cookie is
    // unreadable there — those sessions ride the OS HTTP client instead
    // (preferNativeTransport in api-fetch) until the sliding refresh migrates
    // them to Preferences.
    try {
        const { CapacitorCookies } = await import('@capacitor/core')
        const cookies = await CapacitorCookies.getCookies({ url: PEANUT_API_URL })
        if (sessionGen !== gen || nativeToken !== null) return
        const cookieToken = cookies?.[JWT_COOKIE_KEY]
        if (cookieToken) {
            nativeToken = cookieToken
        }
    } catch {}
}

/**
 * resolves once a token can legitimately be read on native. Instant on web.
 * plain mode: after the Preferences hydration (previous behavior).
 * guarded mode: only while unlocked — while the app lock is engaged this
 * PARKS, so no caller can fire an unauthenticated request that would 401 and
 * tear the session down. Await this before building auth headers.
 */
export function authReady(): Promise<void> {
    if (!isCapacitor()) return Promise.resolve()
    return getSessionMode().then((mode) => {
        if (mode === 'guarded') {
            if (nativeToken !== null) return
            armReadyGate()
            return readyGate!.promise
        }
        if (!hydration) hydration = hydrateFromPreferences()
        return hydration
    })
}

/**
 * guarded mode: the unlock ceremony. guardedRead shows the OS biometric sheet
 * and only returns the token after a successful assertion — one prompt both
 * proves presence and releases the credential.
 *   'unlocked'     — token in memory, parked requests released.
 *   'cancelled'    — dismissed/failed/lockout; stay locked, retryable.
 *   'downgraded'   — guarded item gone but a plain token exists (interrupted
 *                    migration); caller should re-run the legacy flow.
 *   'session-gone' — guarded item gone (e.g. biometric re-enrollment
 *                    invalidated it) and no fallback: session cleared, route
 *                    to /setup as "session expired".
 */
export async function unlockGuardedToken(reason: string): Promise<UnlockResult> {
    const gen = sessionGen
    const epoch = clearEpoch
    // Wait for any pending storage write/clear to settle before reading Keychain,
    // so an unlock cannot read a token that clearAuthToken() is still draining.
    await storageWriteChain
    if (sessionGen !== gen) return 'cancelled'
    try {
        const token = await guardedRead(reason)
        // A clearAuthToken() or suspendAuthSession() fired while the OS biometric
        // sheet was open: do not resurrect the token or unlock behind it.
        if (sessionGen !== gen) return 'cancelled'
        nativeToken = token
        setLockState('unlocked')
        releaseReadyGate()
        void finishGuardedMigration()
        return 'unlocked'
    } catch (error) {
        if (error instanceof GuardedStoreError && error.reason === 'not-found') {
            if (clearEpoch !== epoch) return 'cancelled'
            let plainToken: string | null = null
            try {
                const { Preferences } = await getPreferences()
                if (clearEpoch !== epoch) return 'cancelled'
                plainToken = (await Preferences.get({ key: JWT_STORAGE_KEY })).value ?? null
                if (clearEpoch !== epoch) return 'cancelled'
                await Preferences.remove({ key: GUARDED_MARKER_KEY })
            } catch {}
            if (clearEpoch !== epoch) return 'cancelled'
            await guardedDelete()
            if (clearEpoch !== epoch) return 'cancelled'
            sessionMode = null
            if (plainToken) return 'downgraded'
            await clearAuthToken()
            return 'session-gone'
        }
        return 'cancelled'
    }
}

/**
 * guarded mode: engage the lock. Drops the in-memory token and re-arms the
 * authReady gate so subsequent API callers park instead of going out
 * unauthenticated. A pause, not a logout: storage and clearEpoch untouched.
 * Call synchronously BEFORE rendering the lock screen on resume, so a
 * focus-triggered refetch can't race out with the old token.
 */
export function suspendAuthSession(): void {
    if (!isCapacitor()) return
    sessionGen++
    setSessionVerified(false)
    nativeToken = null
    hydration = null
    armReadyGate()
    setLockState('locked')
}

/**
 * plain-mode migration to guarded storage, called after the legacy WebAuthn
 * gate opens. Writes the guarded copy and the presence marker but KEEPS the
 * plain token: the next cold start's successful guarded read is the
 * round-trip proof, and only then does finishGuardedMigration delete the
 * plain copy. On Android this write shows a one-time BiometricPrompt (Keystore
 * writes need auth outside the validity window) — accepted migration cost.
 */
export async function migratePlainToGuarded(): Promise<void> {
    if (!isCapacitor() || !guardedModeEnabled()) return
    const epoch = clearEpoch
    const mode = await getSessionMode()
    if (clearEpoch !== epoch || mode !== 'plain') return
    await authReady()
    if (clearEpoch !== epoch) return
    const token = nativeToken
    if (!token) return
    if (!(await isBiometryEnrolled()) || clearEpoch !== epoch) return
    try {
        await enqueueNativeStorageOp(async () => {
            if (clearEpoch !== epoch) return
            await guardedWrite(token)
            if (clearEpoch !== epoch) return
            const { Preferences } = await getPreferences()
            if (clearEpoch !== epoch) return
            await Preferences.set({ key: GUARDED_MARKER_KEY, value: '1' })
            if (clearEpoch !== epoch) return
            sessionMode = Promise.resolve('guarded')
        })
    } catch {
        // stays plain; retried on the next launch
    }
}

// The plain copy (and the legacy cookie-jar remnant) is only deleted here —
// after a guarded read has proven the Keychain/Keystore copy is retrievable.
async function finishGuardedMigration(): Promise<void> {
    try {
        const { Preferences } = await getPreferences()
        await Preferences.remove({ key: JWT_STORAGE_KEY })
        localStorage.removeItem(JWT_STORAGE_KEY)
    } catch {}
    try {
        const { CapacitorCookies } = await import('@capacitor/core')
        await CapacitorCookies.clearCookies({ url: PEANUT_API_URL })
    } catch {}
}

/**
 * reads the jwt token for Authorization-header auth.
 * web: from cookie via js-cookie. capacitor: from the in-memory cache
 * (callers that can run at cold start must await authReady() first). Null
 * while the guarded session is locked — by design.
 */
export function getAuthToken(): string | null {
    if (isCapacitor()) return nativeToken
    return Cookies.get(JWT_COOKIE_KEY) ?? null
}

async function persistNativeToken(token: string, epoch: number): Promise<void> {
    const mode = await getSessionMode()
    if (clearEpoch !== epoch) return
    if (mode === 'guarded') {
        // Outside the silent-write window (Android) the write would prompt —
        // skip it; the token stays memory-authoritative and the server
        // re-mints on a later /users/me anyway.
        if (!canWriteSilently()) return
        try {
            await enqueueNativeStorageOp(async () => {
                if (clearEpoch !== epoch) return
                await guardedWrite(token)
            })
        } catch {}
        return
    }
    // plain/none: sessions are born guarded whenever that is silently possible
    // (always on iOS; on Android only inside the post-auth window).
    if (guardedModeEnabled() && canWriteSilently() && (await isBiometryEnrolled())) {
        if (clearEpoch !== epoch) return
        try {
            let wroteGuarded = false
            await enqueueNativeStorageOp(async () => {
                if (clearEpoch !== epoch) return
                await guardedWrite(token)
                if (clearEpoch !== epoch) return
                const { Preferences } = await getPreferences()
                if (clearEpoch !== epoch) return
                await Preferences.set({ key: GUARDED_MARKER_KEY, value: '1' })
                if (clearEpoch !== epoch) return
                sessionMode = Promise.resolve('guarded')
                wroteGuarded = true
            })
            // an existing plain copy is kept until the next unlock round-trip
            // proves the guarded one (finishGuardedMigration)
            if (wroteGuarded || clearEpoch !== epoch) return
        } catch {}
    }
    if (clearEpoch !== epoch) return
    try {
        await enqueueNativeStorageOp(async () => {
            if (clearEpoch !== epoch) return
            const { Preferences } = await getPreferences()
            if (clearEpoch !== epoch) return
            await Preferences.set({ key: JWT_STORAGE_KEY, value: token })
        })
    } catch {}
}

/**
 * stores the jwt token. web: readable cookie. capacitor: in-memory cache +
 * native storage (fire-and-forget; the cache is authoritative for this
 * session). Fed by the login-verify capture and the /users/me sliding
 * refresh. Dropped while the app lock is engaged: a refresh response landing
 * after suspension must not re-materialize the token behind the lock.
 */
export function setAuthToken(token: string): void {
    if (isCapacitor()) {
        if (getLockState() === 'locked') return
        const epoch = clearEpoch
        nativeToken = token
        void persistNativeToken(token, epoch)
        return
    }
    Cookies.set(JWT_COOKIE_KEY, token, { expires: 30, path: '/' })
}

/**
 * Resolve the raw session token for the ONE consumer that cannot use any of
 * the normal credential paths: the charges WebSocket.
 *
 * Every other call reads the token through getAuthToken (web cookie, or the
 * native in-memory cache) and sends it as an Authorization header. A WebSocket
 * can do neither: the browser API cannot set headers, and the web `jwt-token`
 * cookie is host-only on peanut.me so it is never sent to api.peanut.me. The
 * token therefore has to be handed to the socket explicitly, as its first frame.
 *
 * On native the token comes from the hydrated Preferences cache, with the
 * legacy CapacitorHttp cookie jar as a fallback for sessions created by older
 * cookie-auth binaries.
 */
export async function getSessionTokenForSocket(): Promise<string | null> {
    if (!isCapacitor()) return getAuthToken()
    await authReady()
    if (nativeToken) return nativeToken
    try {
        const { CapacitorCookies } = await import('@capacitor/core')
        const cookies = await CapacitorCookies.getCookies({ url: PEANUT_API_URL })
        return cookies?.[JWT_COOKIE_KEY] ?? null
    } catch {
        return null
    }
}

/**
 * capacitor-only: is there a stored session? Pure storage presence — never
 * prompts and never waits on the lock gate, so cold-start routing (e.g.
 * LandingPageCapacitorGate) can run while the app is still locked. Falls back
 * to the legacy CapacitorHttp cookie jar so sessions created by older
 * cookie-auth binaries still route to home. The /users/me query remains the
 * authority on whether the session is actually valid.
 */
export async function hasNativeSession(): Promise<boolean> {
    if (!isCapacitor()) return false
    if (nativeToken) return true
    try {
        const { Preferences } = await getPreferences()
        if (guardedModeEnabled() && (await Preferences.get({ key: GUARDED_MARKER_KEY })).value) return true
        if ((await Preferences.get({ key: JWT_STORAGE_KEY })).value) return true
    } catch {}
    try {
        const { CapacitorCookies } = await import('@capacitor/core')
        const cookies = await CapacitorCookies.getCookies({ url: PEANUT_API_URL })
        return !!cookies?.[JWT_COOKIE_KEY]
    } catch {
        return false
    }
}

/**
 * synchronous: could this device be signed in? On web the readable jwt cookie
 * is the only credential the API sees (apiFetch sends no cookies), so no token
 * means signed out. Native always answers yes: a legacy session can live in
 * the OS cookie jar, which JS cannot read on Android.
 */
export function mayHoldSession(): boolean {
    return isCapacitor() || getAuthToken() !== null
}

/**
 * clears the session.
 * capacitor: clears the in-memory cache, the guarded Keychain/Keystore item
 * and its marker, native Preferences, the legacy cookie jar, and any
 * localStorage remnant from older builds. Releases any requests parked on the
 * lock gate (they proceed tokenless into the /setup teardown).
 * web: removes the cookie.
 * returns a promise for the native clears so logout can await it before
 * reloading; other callers may safely ignore it.
 */
export function clearAuthToken(): Promise<void> {
    clearEpoch++
    sessionGen++
    setSessionVerified(false)
    // A session can end without a sign-out (a 401 or 404 on /users/me): its unsaved KYC answers go with it.
    forgetAnswerDraft(tokenUserId(getAuthToken()))
    let nativeClear: Promise<void> = Promise.resolve()
    if (isCapacitor()) {
        nativeToken = null
        hydration = null
        sessionMode = null
        releaseReadyGate()
        setLockState('unlocked')
        localStorage.removeItem(JWT_STORAGE_KEY)
        const storageClear = enqueueNativeStorageOp(async () => {
            const prefsClear = getPreferences()
                .then(({ Preferences }) =>
                    Promise.all([
                        Preferences.remove({ key: JWT_STORAGE_KEY }),
                        Preferences.remove({ key: GUARDED_MARKER_KEY }),
                    ])
                )
                .catch(() => {})
            await Promise.all([prefsClear, guardedDelete().catch(() => {})])
        })
        const jarClear = import('@capacitor/core')
            .then(({ CapacitorCookies }) => CapacitorCookies.clearCookies({ url: PEANUT_API_URL }))
            .catch(() => {})
        const walletClear = import('./push-provisioning')
            .then(({ clearWalletSession }) => clearWalletSession())
            .catch(() => {})
        nativeClear = Promise.all([storageClear, jarClear, walletClear]).then(() => undefined)
    }
    // always clear cookie too in case it was set by backend Set-Cookie header
    Cookies.remove(JWT_COOKIE_KEY, { path: '/' })
    document.cookie = 'jwt-token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;'
    return nativeClear
}

/** The account a session token belongs to, read from its `userId` claim; null when it cannot be read. */
export function tokenUserId(token: string | null): string | null {
    const payload = token?.split('.')[1]
    if (!payload) return null
    try {
        const base64 = payload
            .replace(/-/g, '+')
            .replace(/_/g, '/')
            .padEnd(Math.ceil(payload.length / 4) * 4, '=')
        const { userId } = JSON.parse(atob(base64)) as { userId?: unknown }
        return typeof userId === 'string' && userId ? userId : null
    } catch {
        return null
    }
}

/**
 * monotonic counter incremented by every clearAuthToken. Capture it before an
 * authenticated request and compare after: a changed value means the session
 * was cleared while the request was in flight, so any token the response
 * carries must not be re-persisted.
 */
export function getClearEpoch(): number {
    return clearEpoch
}

/**
 * builds headers for authenticated api calls: Authorization bearer token on
 * both web and capacitor when a token is available.
 */
export function getAuthHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {}

    const token = getAuthToken()
    if (token) {
        headers['Authorization'] = `Bearer ${token}`
    }

    if (extraHeaders) {
        Object.assign(headers, extraHeaders)
    }

    return headers
}
