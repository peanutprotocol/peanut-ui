'use client'

import { reportPasskeyFailure } from '@/utils/passkey-failure-reporting'
import { PASSKEY_SERVER_URL } from '@/constants/zerodev.consts'
import { WEB_AUTHN_COOKIE_KEY } from '@/constants/auth.consts'
import { loadingStateContext } from '@/context/loadingStates.context'
import { useAuth } from '@/context/authContext'
import { getLoginRetryError } from '@/utils/passkey-auth-capture'
import { type AccountRestoreOffer, accountRestoreOfferOf } from '@/utils/account-restore-offer'
import { useKernelClient } from '@/context/kernelClient.context'
import { useZeroDevFlow, zeroDevFlowActions } from '@/hooks/useZeroDevFlow'
import { removeFromCookie, saveToCookie, updateUserPreferences } from '@/utils/general.utils'
import { clearAuthState } from '@/utils/auth.utils'
import { isStaleKeyError, createStaleSessionError } from '@/utils/walletCredential.utils'
import {
    capturePasskeySignFailure,
    classifyPasskeyError,
    normalizeNativePasskeyError,
    normalizePasskeyServerError,
    PasskeyServerError,
    withIOSPasskeyLoginRecovery,
    type PasskeyErrorCode,
} from '@/utils/webauthn.utils'
import { withCeremonyPurpose } from '@/utils/webauthn-ceremony-telemetry'
import {
    captureCeremonyGuardError,
    CeremonyConflictError,
    currentCeremonyId,
    guardPasskeyCeremony,
    isCeremonyGuardError,
} from '@/utils/passkeyCeremony.utils'
import { toWebAuthnKey, WebAuthnMode } from '@zerodev/passkey-validator'
import { useCallback, useContext } from 'react'
import type { TransactionReceipt, Hex, Hash } from 'viem'
import { captureException } from '@sentry/nextjs'
import {
    claimAndSettlePendingBadgeCampaigns,
    isConfirmedBadgeCampaignClaim,
    isUnavailableBadgeCampaignClaim,
} from '@/services/badge-campaigns'
import { getPendingBadgeCampaigns } from '@/components/Invites/badge-campaign-context'
import { settleCardCampaignContinuation } from '@/features/card/card-campaign-acquisition'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { createNativeSignMessageCallback } from '@/utils/native-webauthn'
import { isCapacitor, isAndroidNative, getNativeRpId } from '@/utils/capacitor'
import { isDemoMode } from '@/utils/demo'
import { rescueUserOpReceipt, userOpRevertedError } from '@/utils/userop-rescue.utils'
import { attachSignupAttribution } from '@/services/signup-attribution'
import {
    ensureSignupAttributionForRegistration,
    markSignupAttributionPending,
    signupAnalyticsState,
} from '@/utils/signup-attribution'
import { settlePendingInviteAttribution } from '@/services/pending-invite-attribution'
import { logAdSignup } from '@/services/ad-measurement'
import {
    clearUsernameHoldToken,
    getUsernameHoldToken,
    releaseUsernameReservation,
} from '@/features/setup/username-reservation'
import { bindSignupDraft, discardSignupDraft, readSignupDraft } from '@/features/setup/signup-draft'
import { AccountType } from '@/interfaces/interfaces'
import { formatUserOperationRequest, type UserOperation } from 'viem/account-abstraction'
import { describeSignedUserOp, type BroadcastAttempt } from '@/hooks/wallet/spendBroadcast'
import { readFromTap, takeWarmRead, type SpendWarmup } from '@/hooks/wallet/spendWarmup'
import { isPreparedUserOpUsable, WalletChangedError, type PreparedUserOp } from '@/hooks/wallet/preparedUserOp'
import { prepareCallsOperation } from '@/hooks/wallet/smartSpendPreparation'
import { PAYMASTER_PREVIEW_CONTEXT } from '@/hooks/wallet/paymasterSponsorship'
import { consumeSponsorship, paymasterCallbacks } from '@/hooks/wallet/consumeSponsorship'

// types
type UserOpEncodedParams = {
    to: Hex
    value?: bigint | undefined
    data?: Hex | undefined
}

// Placeholder hash for simulated demo spends.
const DEMO_USEROP_HASH = `0x${'de'.repeat(32)}` as Hash

// custom error class for passkey-related errors
class PasskeyError extends Error {
    constructor(
        message: string,
        public code: string,
        /** ACCOUNT_DELETED only: the API's offer to restore the account (TASK-26084). */
        public restore: AccountRestoreOffer | null = null
    ) {
        super(message)
        this.name = 'PasskeyError'
    }
}

const PRE_ASSERTION_PLATFORM_CODES: ReadonlySet<PasskeyErrorCode> = new Set([
    'PASSKEY_UNSUPPORTED',
    'PASSKEY_ORIGIN',
    'PASSKEY_STATE',
    'PASSKEY_NOT_FOUND',
])

let loginTransitionInFlight = false

export const useZeroDev = () => {
    const { user, logoutUser, hydrateLoginSession } = useAuth()
    const { isKernelClientReady, isRegistering, isLoggingIn, isSendingUserOp, address } = useZeroDevFlow()
    const { setWebAuthnKey, getClientForChain, ensureClientForChain } = useKernelClient()
    const { setLoadingState } = useContext(loadingStateContext)
    // The PEANUT_WALLET account exists only after finalizeAccountSetup succeeds,
    // so a loaded user without one is still at signup's Confirm & finish. A user
    // that is not loaded yet is not known to be mid-signup (Confirm & finish
    // refuses to sign without one).
    const isAwaitingWalletAccount =
        !!user && !user.accounts.some((account) => account.type === AccountType.PEANUT_WALLET)
    // Future note: could be `${username}.${process.env.NEXT_PUBLIC_JUSTANAME_ENS_DOMAIN || 'peanut.me'}` (have to change BE too)
    const _getPasskeyName = (username: string) => `${username}.peanut.wallet`

    // register function
    const handleRegister = async (username: string): Promise<void> => {
        /*
         * Bail BEFORE the reset below when a ceremony already owns the window.
         * A second tap used to run the whole prologue anyway: it wiped the
         * address and passkey cookie the in-flight registration was about to
         * fill, then its catch dispatched setIsRegistering(false) — releasing
         * the *winner's* flag and re-enabling the button mid-ceremony, which is
         * how one impatient double-tap turned into a run of
         * CeremonyConflictErrors (PEANUT-UI-T09).
         */
        if (loginTransitionInFlight || currentCeremonyId() !== null) {
            const conflict = new CeremonyConflictError()
            captureCeremonyGuardError(conflict, 'register')
            throw conflict
        }

        // CRITICAL: clear any stale state from previous user before registering new passkey
        // this is the SINGLE place where cleanup happens for new signups
        // handles cases where: old cookies persist, session expired, user didn't logout properly
        console.log('[useZeroDev] starting new passkey registration, clearing any stale state')
        removeFromCookie(WEB_AUTHN_COOKIE_KEY) // clear old passkey cookie
        zeroDevFlowActions.reset() // clear the flow flags (including old address)

        zeroDevFlowActions.setIsRegistering(true)
        try {
            const rpId = isCapacitor() ? getNativeRpId() : window.location.hostname.replace(/^www\./, '')
            // Native store hand-off restoration is intentionally started in the
            // app-link listener without blocking app boot. Join the same
            // in-flight promise here so a fast signup tap cannot outrun the
            // Android referrer read or iOS paste hand-off.
            if (isCapacitor()) {
                const { restoreDeferredContext } = await import('@/utils/deferred-link')
                await restoreDeferredContext()
            }
            const signupAttribution = await ensureSignupAttributionForRegistration()
            const usernameHold = await getUsernameHoldToken()
            // @capgo/capacitor-passkey shim patches navigator.credentials on native,
            // so toWebAuthnKey works on all platforms (web, android, ios).
            // Same TASK-21782 guard as login: native shim gate + 60s bound —
            // signup is the tightest shim race (first tap after a fresh install).
            const webAuthnKey = await withCeremonyPurpose('registration', () =>
                guardPasskeyCeremony(() =>
                    toWebAuthnKey({
                        passkeyName: _getPasskeyName(username),
                        passkeyServerUrl: PASSKEY_SERVER_URL as string,
                        mode: WebAuthnMode.Register,
                        // The ZeroDev SDK owns the register/verify request body, so
                        // what the backend needs rides in headers. Signup consent needs
                        // none: the API ledgers its own published terms + privacy versions.
                        passkeyServerHeaders: {
                            'x-signup-analytics-state': signupAnalyticsState(),
                            'x-username-hold': usernameHold,
                        },
                        rpID: rpId,
                    })
                )
            )

            void clearUsernameHoldToken().catch(() => {})
            // the passkey server has created the account, so install attribution is closed
            if (isAndroidNative()) {
                const { closeAndroidClipboardHandoff } = await import('@/utils/deferred-link')
                closeAndroidClipboardHandoff()
            }

            // Pin signup signing just like restored Android credentials. Otherwise
            // the OS can select a different peanut.me passkey for the test UserOp.
            if (isAndroidNative()) {
                webAuthnKey.signMessageCallback = createNativeSignMessageCallback(rpId, webAuthnKey.authenticatorId)
            }

            // Keep the new key recoverable even if the API session cannot load yet.
            saveToCookie(WEB_AUTHN_COOKIE_KEY, webAuthnKey, 90)
            // Bind the ceremony key to the fresh API session, never the render's previous user.
            // Native cookies may disappear on restart; persist before any RPC-dependent build.
            const registeredUser = await hydrateLoginSession()
            // Enrol Android ad measurement as soon as the account exists, before any step below can throw.
            // FinalConfirm enrols again for an account whose registration failed after it was created.
            void logAdSignup(registeredUser.user.userId)
            updateUserPreferences(registeredUser.user.userId, { webAuthnKey })
            await bindSignupDraft(registeredUser.user.userId)
            // Arm delivery only after hydration supplies the authoritative
            // registrant. An unbound marker could be consumed by a later login.
            if (signupAttribution) await markSignupAttributionPending(registeredUser.user.userId)
            try {
                await attachSignupAttribution(registeredUser.user.userId)
            } catch (error) {
                // Attribution is best-effort for signup UX. The durable device
                // copy remains for the authenticated retry on the next start.
                captureException(error, { level: 'warning', tags: { error_type: 'signup_attribution_attach_failed' } })
            }

            // Fail-open: a referral never blocks open signup. The shared
            // authenticated recovery path keeps the inviter until the server
            // confirms its immutable reward edge.
            void settlePendingInviteAttribution(registeredUser.user.userId, 'registration')

            // Campaign acquisition is independent from invite attribution. It
            // runs after authentication whether or not an invite was present,
            // and per-tag settlement keeps only transport/configuration retries.
            // Re-read after `/invites/accept`: a confirmed legacy adapter may
            // have settled the same tag, while a malformed/missing result may
            // have queued it for an immediate canonical retry.
            settleCardCampaignContinuation()
            const pendingBadgeCampaigns = getPendingBadgeCampaigns()
            if (pendingBadgeCampaigns.length > 0) {
                const batch = await claimAndSettlePendingBadgeCampaigns(pendingBadgeCampaigns)
                const confirmed = batch.claims.filter(isConfirmedBadgeCampaignClaim)
                const unavailable = batch.claims.filter(isUnavailableBadgeCampaignClaim)

                if (confirmed.length > 0) {
                    posthog.capture(ANALYTICS_EVENTS.INVITE_ACCEPTED, {
                        campaign_tag: confirmed[0]?.badgeCampaign,
                        campaign_tags: confirmed.map((claim) => claim.badgeCampaign),
                        badge_codes: confirmed.map((claim) => claim.badgeCode).filter(Boolean),
                    })
                }
                if (unavailable.length > 0) {
                    // Pre-joined into ONE string on purpose. Sentry's console
                    // integration serializes each console argument, and an array
                    // of objects lands in the issue as the literal "[Object]" —
                    // so the campaign and the reason, the only two facts worth
                    // logging, were both unreadable in production. Keep the
                    // message itself constant so Sentry still groups these
                    // together instead of opening a new issue per campaign.
                    console.warn(
                        'Campaign unavailable during registration',
                        unavailable.map(({ badgeCampaign, outcome }) => `${badgeCampaign}=${outcome}`).join(', ')
                    )
                }
                if (batch.pending.length > 0) {
                    captureException(new Error('register-time campaign claim retained for retry'), {
                        tags: { error_type: 'campaign_claim_retryable' },
                        extra: { pendingCampaigns: batch.pending, claims: batch.claims },
                    })
                }
            }

            setWebAuthnKey(webAuthnKey)
        } catch (e) {
            if (!isCeremonyGuardError(e) && e instanceof Error && e.message.includes('pending')) {
                // the concurrent-request bail must still release the button
                zeroDevFlowActions.setIsRegistering(false)
                return
            }
            // A /register/options error body throws the same decoder TypeError as
            // login's; the verify-side wording differs, so only the server-request
            // case is taken from the login normaliser.
            const serverError = normalizePasskeyServerError(e)
            const err = normalizeNativePasskeyError(
                serverError instanceof PasskeyServerError ? serverError : e
            ) as Error
            if (isCeremonyGuardError(err)) {
                captureCeremonyGuardError(err, 'register')
            }
            // A conflict means another ceremony owns isRegistering — clearing it
            // here would unlock the button while that one is still on screen.
            if (err.name !== 'CeremonyConflictError') {
                zeroDevFlowActions.setIsRegistering(false)
            }
            throw err
        }
    }

    // scopeToUser: false lets the person pick any passkey, e.g. the older account that holds their email
    const handleLogin = async ({ scopeToUser = true }: { scopeToUser?: boolean } = {}) => {
        const retryError = getLoginRetryError()
        if (retryError) {
            const { code, message } = classifyPasskeyError(retryError)
            throw new PasskeyError(message, code)
        }
        if (loginTransitionInFlight || currentCeremonyId() !== null) {
            const { code, message } = classifyPasskeyError(new CeremonyConflictError())
            throw new PasskeyError(message, code)
        }
        loginTransitionInFlight = true
        zeroDevFlowActions.setIsLoggingIn(true)
        const ceremonyStartedAt = Date.now()
        try {
            const passkeyServerHeaders: Record<string, string> = {}

            if (scopeToUser && user?.user?.username) {
                passkeyServerHeaders['x-username'] = user.user.username
            }

            const rpId = isCapacitor() ? getNativeRpId() : window.location.hostname.replace(/^www\./, '')

            // TASK-21782: on native, gate on the shim being installed (a tap
            // racing autoShimWebAuthn runs the webview's raw WebAuthn, which
            // silently hangs in Capacitor) and bound the ceremony to 60s so a
            // never-settling toWebAuthnKey can't leave isLoggingIn true until
            // app kill. Each automatic recovery gets a fresh bounded ceremony
            // window; a late result is discarded and its verify token is not
            // captured after that attempt's window closes.
            const attempt = () =>
                guardPasskeyCeremony(() =>
                    toWebAuthnKey({
                        passkeyName: '[]',
                        passkeyServerUrl: PASSKEY_SERVER_URL as string,
                        mode: WebAuthnMode.Login,
                        passkeyServerHeaders,
                        rpID: rpId,
                    })
                )
            const webAuthnKey = await withCeremonyPurpose('login', () => withIOSPasskeyLoginRecovery(attempt))

            saveToCookie(WEB_AUTHN_COOKIE_KEY, webAuthnKey, 90)
            const loggedInUser = await hydrateLoginSession()
            if (readSignupDraft()?.userId === loggedInUser.user.userId) await bindSignupDraft(loggedInUser.user.userId)
            else discardSignupDraft()
            void releaseUsernameReservation()
            updateUserPreferences(loggedInUser.user.userId, { webAuthnKey })
            setWebAuthnKey(webAuthnKey)
            return loggedInUser
        } catch (e) {
            const err = normalizePasskeyServerError(e)
            const { code, message } = classifyPasskeyError(err)
            // Same ownership rule as registration: the losing ceremony must not
            // release the flag the running one set.
            if (!(err instanceof Error && err.name === 'CeremonyConflictError')) {
                zeroDevFlowActions.setIsLoggingIn(false)
            }
            // Ceremony guards and server/network failures: nothing was
            // authenticated, so keep any existing state (no clearAuthState) and
            // report with a discriminating tag — this is the telemetry that
            // tells us WHERE native logins hang.
            if (code === 'ACCOUNT_DELETED') {
                // Expected state, not a fault: the server minted no session, so local state stays as it was.
            } else if (isCeremonyGuardError(err)) {
                captureCeremonyGuardError(err, 'login', { elapsedMs: Date.now() - ceremonyStartedAt })
            } else if (reportPasskeyFailure(err, 'login')) {
                // Platform/device outcomes never invalidate an existing session.
            } else if (code === 'NETWORK') {
                captureException(err, { tags: { error_type: 'passkey_server_failure' } })
            } else if (code === 'RATE_LIMITED') {
                // Users behind one shared IP (carrier NAT) reach the API's per-IP cap; keep the volume visible.
                captureException(err, { level: 'warning', tags: { error_type: 'passkey_rate_limited' } })
            } else if (code === 'PASSKEY_INTERRUPTED' || PRE_ASSERTION_PLATFORM_CODES.has(code)) {
                // The authenticator refused before producing an assertion, so
                // nothing is known about the account. Preserve any valid cached
                // session/key and report it without destructive login cleanup.
                captureException(err, {
                    level: 'warning',
                    tags: {
                        error_type: code === 'PASSKEY_INTERRUPTED' ? 'login_interrupted' : 'login_platform_unavailable',
                    },
                })
            } else if (code !== 'LOGIN_CANCELED') {
                await clearAuthState(user?.user.userId)
                captureException(err, { tags: { error_type: 'login_error' } })
            }
            throw new PasskeyError(message, code, code === 'ACCOUNT_DELETED' ? accountRestoreOfferOf(err) : null)
        } finally {
            loginTransitionInFlight = false
        }
    }

    const handleSendUserOpEncoded = useCallback(
        async (
            calls: UserOpEncodedParams[],
            chainId: string,
            // The kernel-migration noop relies on RECEIVING the bundle receipt
            // of a reverted userOp so it can verify migration state against
            // on-chain truth (kernelMigration.utils.ts). Payment flows must
            // instead FAIL a reverted op — throwing is the default.
            opts?: {
                returnRevertedReceipt?: boolean
                /** Fired immediately before the UserOp broadcast — the caller's
                 *  "failures after this are execution-ambiguous" boundary. A
                 *  WebAuthn ceremony rejection INSIDE the broadcast call still
                 *  proves pre-broadcast (an unsigned op cannot submit) — see
                 *  useSpendBundle's ceremony-rejection carve-out. Carries the
                 *  signed op, so a caller can find it on chain later. */
                onBroadcastAttempt?: BroadcastAttempt
                /** The Pay tap's warm-up: its nonce is used when it settled while the warm-up was
                 *  still usable for the client this send signs with (`takeWarmRead`). Pass it only for
                 *  the account's first op since the tap: an op sent in between spends that nonce. */
                warm?: SpendWarmup | null
                /** Fired once the op is prepared, right before its passkey prompt. */
                onPrepared?: () => void
                /** An op prepared before the tap on a preview sponsorship (`prepareUserOp`). Used only when it
                 *  was made with the client this send resolves, for exactly the calls it encodes now, at most
                 *  120 s ago, and only with the one consuming sponsorship it takes first; otherwise the op is
                 *  prepared again. A failed consuming sponsorship throws before the prompt and is never asked
                 *  for again. The calls decide what is signed, never the handle. */
                prepared?: PreparedUserOp | null
                /** Awaited after the signature and before `onBroadcastAttempt` and the send. A rejection
                 *  sends nothing and reaches the caller as it is. */
                gate?: () => Promise<void>
                /** Runs right before the passkey prompt and waits on nothing: the part of the gate whose reads
                 *  are already in. A throw asks no passkey, sends nothing and reaches the caller as it is. */
                refuseBeforePrompt?: () => void
            }
        ): Promise<{ userOpHash: Hash; receipt: TransactionReceipt | null }> => {
            // demo mode: simulated success, no chain. A gated caller still hears its gate's answer first.
            if (isDemoMode()) {
                await new Promise((resolve) => setTimeout(resolve, 600))
                await opts?.gate?.()
                return { userOpHash: DEMO_USEROP_HASH, receipt: null }
            }

            // Non-Arb chains (recover-funds) aren't pre-built — wait for lazy build.
            await ensureClientForChain(chainId)
            const client = getClientForChain(chainId)
            // Encode BEFORE the sending-state flag: a rejecting encoder must
            // not leave isSendingUserOp stuck true (that suppresses
            // stale-deployment reloads for the rest of the session).
            const encodedCallData = await client.account!.encodeCalls(calls)
            const prepared =
                opts?.prepared &&
                opts.prepared.callData === encodedCallData &&
                isPreparedUserOpUsable(opts.prepared, client)
                    ? opts.prepared
                    : null
            // A prepared op's nonce is checked on a read from the tap, which runs beside the passkey prompt.
            const nextNonce = prepared
                ? readFromTap(opts?.warm, client, 'nonce', () => client.account!.getNonce())
                : undefined
            // Checked against the client resolved above: a rebuild finished since the tap is another signer.
            const warmNonce = opts?.warm && !prepared ? await takeWarmRead(opts.warm, client, 'nonce') : undefined
            zeroDevFlowActions.setIsSendingUserOp(true)

            let userOpHash: Hash
            let refusedAtGate = false
            try {
                // Decomposed so onBroadcastAttempt fires at the TRUE transport
                // boundary: estimation + paymaster (prepareUserOperation) and
                // the WebAuthn signature both complete first, so any failure
                // in them is provably pre-broadcast to the caller. The final
                // sendUserOperation receives the fully-prepared request plus
                // the signature with `parameters: []`, making it a pure
                // eth_sendUserOperation transport call (viem skips both the
                // prepare fill-list and signing when they are supplied).
                userOpHash = await withCeremonyPurpose('user_op', async () => {
                    // A preview sponsorship is never signed: a prepared op takes its one consuming sponsorship
                    // now, the only wait before its prompt. Its failure ends the send before the prompt: the
                    // policy may be used already, and a fresh preparation would use it again. Only a client
                    // with no paymaster, which asks for nothing, prepares the op afresh.
                    const paymaster = prepared ? paymasterCallbacks(client) : null
                    const sponsored =
                        prepared && paymaster ? await consumeSponsorship(paymaster, client, prepared.op, chainId) : null
                    const preparedOp =
                        sponsored ??
                        (await client.prepareUserOperation({
                            account: client.account!,
                            callData: encodedCallData,
                            // a given nonce skips viem's own read
                            ...(warmNonce !== undefined ? { nonce: warmNonce } : {}),
                        }))
                    try {
                        opts?.refuseBeforePrompt?.()
                    } catch (refusal) {
                        refusedAtGate = true
                        throw refusal
                    }
                    opts?.onPrepared?.()
                    // Same cast viem's sendUserOperation applies internally
                    // before calling account.signUserOperation.
                    const signature = await client.account!.signUserOperation(
                        preparedOp as Parameters<NonNullable<typeof client.account>['signUserOperation']>[0]
                    )
                    // the prepared op's nonce, checked on the tap's read; a fresh op read its own
                    const tapNonce = sponsored ? nextNonce : undefined
                    if (tapNonce || opts?.gate) {
                        try {
                            if (tapNonce && (await tapNonce) !== preparedOp.nonce) throw new WalletChangedError()
                            await opts?.gate?.()
                        } catch (refusal) {
                            refusedAtGate = true
                            throw refusal
                        }
                    }
                    await opts?.onBroadcastAttempt?.(
                        describeSignedUserOp(client.account!, Number(chainId), preparedOp, signature),
                        () =>
                            formatUserOperationRequest({
                                ...preparedOp,
                                sender: client.account!.address,
                                signature,
                            } as UserOperation)
                    )
                    return client.sendUserOperation({
                        ...preparedOp,
                        account: client.account!,
                        signature,
                        parameters: [],
                    } as never)
                })
            } catch (error) {
                // The gate's own answer: the op never left and no passkey failed.
                if (refusedAtGate) {
                    zeroDevFlowActions.setIsSendingUserOp(false)
                    throw error
                }
                const reportedPasskey = reportPasskeyFailure(error, 'send-user-op')
                if (!reportedPasskey) console.error('Error sending UserOp:', error)
                capturePasskeySignFailure(error, 'send-user-op')

                // Detect stale webAuthnKey errors (AA24, wapk) and force a clean
                // re-auth. A stale session can't recover by retrying — the only
                // exit is logging out and back in, so surface the message AND
                // force the logout (showing the toast alone left users stuck in a
                // signed-in-but-broken state).
                // Before the wallet account exists the key is fresh and there is
                // no session to drop: a logout only forces another orphan signup.
                // The finish screen classifies the root error itself (TASK-23931).
                if (isStaleKeyError(error) && !isAwaitingWalletAccount) {
                    console.error('Detected stale webAuthnKey error - session is invalid')
                    captureException(error, {
                        tags: { error_type: 'stale_webauthn_key' },
                        extra: {
                            errorMessage: String(error),
                            context: 'transaction_signing',
                            userId: user?.user.userId,
                        },
                    })
                    zeroDevFlowActions.setIsSendingUserOp(false)
                    if (user?.user.userId) updateUserPreferences(user.user.userId, { webAuthnKey: undefined })
                    // this device's key is stale; the account's other sessions are fine
                    logoutUser({ skipBackendCall: true })
                    throw createStaleSessionError(error)
                }

                zeroDevFlowActions.setIsSendingUserOp(false)
                throw error
            }
            setLoadingState('Executing transaction')
            let userOpReceipt: Awaited<ReturnType<typeof client.waitForUserOperationReceipt>>
            try {
                userOpReceipt = await client.waitForUserOperationReceipt({
                    hash: userOpHash,
                })
            } catch (error) {
                console.error('Error waiting for UserOp receipt:', error)
                captureException(error)
                // Rescue via the shared helper (skips after a genuine 120s
                // timeout; captures telemetry). See rescueUserOpReceipt.
                const rescued = await rescueUserOpReceipt(client, userOpHash, error, 'zerodev-send')
                setLoadingState('Idle')
                zeroDevFlowActions.setIsSendingUserOp(false)
                // A rescued-but-REVERTED op is a real revert, not a lost
                // receipt: returning a success-shaped result would send flows
                // down the userOpHash fallback and show a success screen for a
                // transfer that moved no funds.
                if (rescued && !rescued.success) {
                    if (opts?.returnRevertedReceipt) return { userOpHash, receipt: rescued.receipt }
                    throw userOpRevertedError(userOpHash, rescued.success)
                }
                return { userOpHash, receipt: rescued?.receipt ?? null }
            }

            setLoadingState('Idle')
            zeroDevFlowActions.setIsSendingUserOp(false)

            // A mined-but-REVERTED userOp still carries a successful EntryPoint
            // bundle receipt — returning it here let downstream flows record a
            // reverted transfer as a successful payment (same trap the rescue
            // path above guards; caller-side isTxReverted checks the BUNDLE
            // status and cannot catch an inner revert). The migration noop
            // opts INTO receiving the receipt instead (contract documented in
            // kernelMigration.utils.ts).
            if (!userOpReceipt.success) {
                if (opts?.returnRevertedReceipt) return { userOpHash, receipt: userOpReceipt.receipt }
                throw userOpRevertedError(userOpHash, userOpReceipt.success)
            }

            return {
                userOpHash,
                receipt: userOpReceipt.receipt,
            }
        },
        [
            getClientForChain,
            ensureClientForChain,
            isAwaitingWalletAccount,
            logoutUser,
            setLoadingState,
            user?.user.userId,
        ]
    )

    /**
     * Prepares the op a send of `calls` would sign (nonce, gas) on a preview sponsorship, which uses no
     * sponsorship policy, and signs nothing: no passkey, no send, no sending flag. The send takes the one
     * consuming sponsorship before its prompt. The bundler and the paymaster see the unsigned op.
     */
    const prepareUserOp = useCallback(
        async (
            calls: UserOpEncodedParams[],
            chainId: string,
            opts?: { warm?: SpendWarmup | null }
        ): Promise<PreparedUserOp> => {
            await ensureClientForChain(chainId)
            const client = getClientForChain(chainId)
            const nonce = opts?.warm ? await takeWarmRead(opts.warm, client, 'nonce') : undefined
            const preparedAt = Date.now()
            const { callData, userOperation } = await prepareCallsOperation(client, calls, {
                nonce,
                paymasterContext: PAYMASTER_PREVIEW_CONTEXT,
            })
            return { client, callData, op: userOperation, preparedAt }
        },
        [getClientForChain, ensureClientForChain]
    )

    return {
        isKernelClientReady,
        setIsKernelClientReady: (value: boolean) => zeroDevFlowActions.setIsKernelClientReady(value),
        isRegistering,
        setIsRegistering: (value: boolean) => zeroDevFlowActions.setIsRegistering(value),
        isLoggingIn,
        setIsLoggingIn: (value: boolean) => zeroDevFlowActions.setIsLoggingIn(value),
        isSendingUserOp,
        setIsSendingUserOp: (value: boolean) => zeroDevFlowActions.setIsSendingUserOp(value),
        handleRegister,
        handleLogin,
        handleSendUserOpEncoded,
        prepareUserOp,
        address,
    }
}
