'use client'

import { useCallback, useEffect, useReducer, useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import type { Address } from 'viem'
import posthog from 'posthog-js'
import * as Sentry from '@/utils/sentry-lazy'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useWallet } from '@/hooks/wallet/useWallet'
import { useSpendWarmup } from '@/hooks/wallet/useSpendWarmup'
import type { SpendWarmup } from '@/hooks/wallet/spendWarmup'
import type { SpendBundleInput } from '@/hooks/wallet/useSpendBundle'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import { useRainCardOverview } from '@/hooks/useRainCardOverview'
import { useSignSpendBundle, type SignedSpendArtifact } from '@/hooks/wallet/useSignSpendBundle'
import { useRainControllerRepair } from '@/hooks/wallet/useRainControllerRepair'
import { useSignedSpendRecovery } from '@/hooks/wallet/useSignedSpendRecovery'
import {
    isRainControllerChanged,
    isSpendRecoveryOutcome,
    isStructuredBroadcastFailure,
    SpendRecoveryQuoteReviewError,
    submitSignedSpend,
} from '@/hooks/wallet/signSpendRetry'
import {
    pixApi,
    type PixWithdrawDisplay,
    type PixWithdrawOpened,
    type PixWithdrawRequest,
    type PixWithdrawSign,
    type PixWithdrawSubmitRequest,
} from '@/services/pix'
import { API_ERROR_CODES, apiErrorStatus, wireErrorCode } from '@/services/api-error'
import { useAuth } from '@/context/authContext'
import {
    fundsPreparedCommitment,
    PIX_WITHDRAW_PREVIEW,
    quoteLeavesTimeToSend,
    quoteMovedAgainstUser,
    signMatchesDisplay,
} from '@/features/pix/pixFlow.utils'
import type { TakenPreparation } from '@/features/pix/usePixPreparation'
import { PreparedPaymentRefusedError, WalletChangedError, type PreparedUserOp } from '@/hooks/wallet/preparedUserOp'
import { pixSignedFunding } from '@/features/pix/pixSignedFunding'
import { clearDepositMaybeSent, depositMaybeSent, markDepositMaybeSent } from '@/features/pix/pixWithdrawSent'
import {
    clearTransferPending,
    canKeepTransferMark,
    markTransferPending,
    PENDING_TRANSFER_MARGIN_MS,
} from '@/features/pix/pixWithdrawPending'
import {
    canSignOpened,
    INITIAL_WITHDRAW_SUBMIT,
    openedWithdrawal,
    unsignedWithdrawIntentId,
    withdrawSubmitReducer,
    type OpenedWithdrawal,
    type WithdrawSubmitEvent,
    type WithdrawSubmitPhase,
    type WithdrawSubmitState,
} from '@/features/pix/pixWithdrawSubmitReducer'
import { usePixRefusalMessage } from '@/features/pix/usePixRefusalMessage'
import {
    createPixWithdrawAttemptTelemetry,
    type PixWithdrawAttemptTelemetry,
    type PixWithdrawStageOutcome,
} from '@/features/pix/pixWithdrawTelemetry'
import type { ProviderCode } from '@/types/capabilities'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN } from '@/constants/zerodev.consts'
import { BALANCE_DECREASE, PIX_WITHDRAW, TRANSACTIONS } from '@/constants/query.consts'
import { usePendingTransactions } from '@/hooks/wallet/usePendingTransactions'
import { isUserCancellation } from '@/hooks/wallet/spendPreflight'
import { areEvmAddressesEqual, isTxReverted } from '@/utils/general.utils'
import { rainCentsToUsdcUnits } from '@/utils/balance.utils'
import { friendlyError } from '@/utils/friendly-error.utils'
import { isCeremonyTimeoutError } from '@/utils/webauthn.utils'
import { captureNetworkTriagedFailure, isNetworkLayerFailure } from '@/utils/network-triage'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { rhinoDepositWithIdCalls } from '@/utils/rhino-deposit.utils'
import { setStuckFlowBusy } from '@/features/stuck-detector/signalStore'
import { isSubmitStillConfirming } from '@/features/withdraw/manteca-withdraw-recovery'
import { spendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'

const flowTags = (step: string) => ({ ...criticalFlowTags('withdraw-pix'), withdraw_step: step })

type DepositWithIdSign = Extract<PixWithdrawSign, { kind: 'deposit-with-id' }>
type TransferSign = Extract<PixWithdrawSign, { kind: 'transfer-then-submit' }>
/** The tap's warm-up, the moments the wallet reports, and a prepared op with the gate it waits on. */
type DepositSpend = Pick<
    SpendBundleInput,
    'warm' | 'onStrategyDecided' | 'onPrepared' | 'onBroadcast' | 'prepared' | 'gate'
>
/** What the deposit's calls are built from: the opened sign, or the review's prepared one. */
type DepositTarget = Pick<DepositWithIdSign, 'tokenAddress' | 'contractAddress' | 'commitmentId'>
type OpenedDeposit = OpenedWithdrawal & { intentId: string }
type InitAnswer = { init: PixWithdrawOpened } | { caught: unknown }
/**
 * One Confirm tap: its stage events, the wallet reads it started, what it prepared before the tap, its one
 * signature stage (at the moment it returns, or with the failure that ended it first), and its end.
 */
type ConfirmTap = {
    telemetry: PixWithdrawAttemptTelemetry
    warm: SpendWarmup | null
    prepared: 'op' | 'commitment' | 'none'
    reportSignature: (outcome: PixWithdrawStageOutcome) => void
    finish: (outcome: PixWithdrawStageOutcome) => void
}

/** The wallet only ever spends its own USDC, for exactly the USD the user is shown; a deposit-with-id withdrawal is open. */
function initOnContract(init: PixWithdrawOpened): boolean {
    return (
        areEvmAddressesEqual(init.sign.tokenAddress, PEANUT_WALLET_TOKEN) &&
        signMatchesDisplay(init.display, init.sign) &&
        (init.sign.kind !== 'deposit-with-id' || !!init.intentId)
    )
}

/**
 * A submit the API answered before it broadcast moved nothing: a refusal (4xx), the route's pause
 * (503), a broadcast that provably reverted, or a card controller that changed before the order.
 * A 502, a lost answer, or a 409 that says the funding is still confirming can come after the
 * broadcast.
 */
function submitSentNothing(caught: unknown): boolean {
    const status = apiErrorStatus(caught)
    if (
        isSubmitStillConfirming({
            code: wireErrorCode(caught),
            error: caught instanceof Error ? caught.message : undefined,
        })
    )
        return false
    return (
        isStructuredBroadcastFailure(caught) ||
        isRainControllerChanged(caught) ||
        (status !== undefined && ((status >= 400 && status < 500) || status === 503))
    )
}

export interface PixWithdrawSubmit {
    /**
     * Opens the withdrawal for the reviewed quote; signs at once unless the opened quote is worse. With the
     * review's preparation (`usePixPreparation`) the open sends its token; with its op ready, the passkey
     * is asked at once and the op leaves only once the open answered ok for that same commitment.
     */
    submit: (
        request: PixWithdrawRequest,
        reviewed: PixWithdrawDisplay,
        prepared?: TakenPreparation | null
    ) => Promise<void>
    /**
     * Signs the opened withdrawal: after the user saw its new amounts (phase `reconfirm`),
     * or once more after a signature that surely sent nothing (`canSignOpened`).
     */
    confirmOpened: () => Promise<void>
    /**
     * The opened withdrawal can be signed now: its quote moved and waits for the user, or the
     * first signature was dismissed or reverted. One such re-sign per withdrawal, while its quote
     * holds; after an unexplained failure the funding may have gone out, so never.
     */
    canSignOpened: boolean
    /** The states are documented on `WithdrawSubmitState`. */
    phase: WithdrawSubmitPhase
    /** The opened withdrawal: its id once the provider holds it, and what the review and success screens show. */
    opened: { intentId: string | null; display: PixWithdrawDisplay } | null
    error: string | null
    /**
     * Cancels an open, surely unsigned `deposit-with-id` withdrawal when the user leaves the flow
     * (TASK-26007). No-op when nothing is open, or when funding may have been sent.
     */
    cancelUnsigned: () => void
    /**
     * True once Confirm opened a withdrawal. From then on only that withdrawal can be signed: a
     * second one could pay twice, and the API refuses one while the first is open anyway.
     */
    lockedAfterInit: boolean
}

/**
 * Confirm of a Pix withdrawal. POST /pix/withdraw opens it with the provider the route names and
 * says how the wallet funds it (`sign.kind`), the one provider difference this hook handles:
 *
 * - `deposit-with-id`: the withdrawal is open at once. The wallet approves the token and calls
 *   depositWithId on the bridge contract (the same calls as a cross-chain bridge commit), then the
 *   app reports the mined transaction.
 * - `transfer-then-submit`: nothing is open yet. The wallet signs a transfer to the deposit address
 *   without broadcasting it; POST /pix/withdraw/submit opens the payout order for the locked price,
 *   then broadcasts, so no money leaves for an order that could not open. A submit whose answer is
 *   lost may still have paid: it reads as not confirmed (`unconfirmed`), and a device mark for this
 *   account and this price lock (`pixWithdrawPending`) keeps the page on it after a reload, in any
 *   tab and after a logout, until the lock's window has passed. A browser that cannot keep the
 *   mark signs nothing.
 *
 * The open quotes again, seconds after the review. When that quote takes any more USD or pays any
 * fewer reais than the reviewed one, nothing is signed until the user confirms the new amounts.
 *
 * `onOpened` gets the withdrawal's id once the provider holds it (null when the submit could not
 * name it), so the flow can put it in the URL. Funding is a balance-decreasing mutation: while one
 * is pending (`usePendingTransactions`), no second withdrawal opens.
 */
export function usePixWithdrawSubmit({
    provider,
    onOpened,
}: {
    /** The route's provider, for analytics only. */
    provider?: ProviderCode | null
    onOpened?: (intentId: string | null) => void
} = {}): PixWithdrawSubmit {
    const tShared = useTranslations('pix')
    const refusalMessage = usePixRefusalMessage()
    const toFriendlyError = useFriendlyError()
    const queryClient = useQueryClient()
    const { fetchUser, user } = useAuth()
    const userId = user?.user?.userId
    const { sendTransactions } = useWallet()
    const { warmSpend } = useSpendWarmup()
    const { signSpend } = useSignSpendBundle()
    const repairRainController = useRainControllerRepair()
    const recoverSignedSpend = useSignedSpendRecovery()
    const { overview: rainCardOverview } = useRainCardOverview()
    const { hasPendingTransactions } = usePendingTransactions()
    const { mutateAsync: sendDeposit } = useMutation({
        mutationKey: [BALANCE_DECREASE, PIX_WITHDRAW],
        // a second send of the same deposit could pay twice
        retry: false,
        mutationFn: ({ request, amount, spend }: { request: DepositTarget; amount: bigint; spend: DepositSpend }) =>
            sendTransactions(
                rhinoDepositWithIdCalls({
                    tokenAddress: request.tokenAddress as Address,
                    contractAddress: request.contractAddress as Address,
                    amount,
                    commitmentId: request.commitmentId,
                }),
                {
                    chainId: PEANUT_WALLET_CHAIN.id.toString(),
                    // the pay amount, so the collateral top-up covers what leaves
                    requiredUsdcAmount: amount,
                    kind: 'FIAT_OFFRAMP',
                    ...spend,
                }
            ),
    })
    type SendOutcome = { result: Awaited<ReturnType<typeof sendDeposit>> } | { caught: unknown }
    const { mutateAsync: submitTransfer } = useMutation({
        mutationKey: [BALANCE_DECREASE, PIX_WITHDRAW],
        // the API broadcasts; a second submit of the same transfer could pay twice
        retry: false,
        mutationFn: (run: () => Promise<Awaited<ReturnType<typeof pixApi.submitWithdrawal>>>) => run(),
    })
    const [state, dispatchToReact] = useReducer(withdrawSubmitReducer, INITIAL_WITHDRAW_SUBMIT)
    // React applies a dispatch at the next render. The handlers read this copy, which every dispatch
    // moves at once, so a second tap in the same tick can neither open nor sign a second time.
    const latest = useRef<WithdrawSubmitState>(INITIAL_WITHDRAW_SUBMIT)
    const unmountedRef = useRef(false)
    const attemptEpochRef = useRef(0)
    const cancelledIntentIdsRef = useRef<Set<string>>(new Set())
    const dispatch = useCallback((event: WithdrawSubmitEvent) => {
        latest.current = withdrawSubmitReducer(latest.current, event)
        dispatchToReact(event)
    }, [])

    /** Fire-and-forget, deduped cancel for an open deposit-with-id withdrawal that surely sent nothing. */
    const cancelUnsignedIntent = useCallback((intentId: string | null) => {
        if (!intentId || depositMaybeSent(intentId) || cancelledIntentIdsRef.current.has(intentId)) return
        cancelledIntentIdsRef.current.add(intentId)
        void pixApi.cancelWithdrawal(intentId, { keepalive: true }).catch(() => undefined)
    }, [])

    const cancelUnsigned = useCallback(() => {
        attemptEpochRef.current += 1
        cancelUnsignedIntent(unsignedWithdrawIntentId(latest.current))
        dispatch({ type: 'CANCEL_UNSIGNED' })
    }, [cancelUnsignedIntent, dispatch])

    useEffect(() => {
        unmountedRef.current = false
        const onPageHide = () => {
            if (!unsignedWithdrawIntentId(latest.current)) return
            // Reset reducer state too so a back-forward-cache restore cannot re-sign the cancelled intent.
            cancelUnsigned()
        }
        window.addEventListener('pagehide', onPageHide)
        return () => {
            window.removeEventListener('pagehide', onPageHide)
            unmountedRef.current = true
            cancelUnsignedIntent(unsignedWithdrawIntentId(latest.current))
        }
    }, [cancelUnsigned, cancelUnsignedIntent])

    /** A failure on the money leg: analytics, and Sentry when it is not a user action or a known state. */
    const reportSignFailure = useCallback(
        (caught: unknown, intentId: string | null) => {
            posthog.capture(ANALYTICS_EVENTS.WITHDRAW_FAILED, { method_type: provider, stage: 'sign' })
            const classified = friendlyError(caught)
            if (
                (classified.kind === 'code' && classified.code === 'genericSupport') ||
                isNetworkLayerFailure(caught) ||
                isCeremonyTimeoutError(caught)
            ) {
                void captureNetworkTriagedFailure(caught, { tags: flowTags('sign'), extra: { intentId } })
            }
        },
        [provider]
    )

    /** The tap's warm-up and the moments the wallet reports, for a deposit's spend. */
    const depositSpend = useCallback(
        (tap: ConfirmTap): DepositSpend => ({
            warm: tap.warm,
            onStrategyDecided: (strategy) => tap.telemetry.stage('strategy_ready', { strategy }),
            onPrepared: () => tap.telemetry.stage('signing_preparation_ready', { prepared: tap.prepared }),
            // the signature is back and the send leaves next: its moment, not the mined receipt's
            onBroadcast: () => tap.reportSignature('success'),
        }),
        []
    )

    /** A deposit's send ended, after its device mark was set. */
    const depositEnded = useCallback(
        (intentId: string, tap: ConfirmTap, sent: SendOutcome) => {
            const receipt = 'result' in sent ? sent.result.receipt : null
            const reverted = !!receipt && isTxReverted(receipt)
            if ('caught' in sent || reverted) {
                const caught =
                    'caught' in sent
                        ? sent.caught
                        : new Error(`Transaction failed (reverted). Hash: ${receipt?.transactionHash}`)
                reportSignFailure(caught, intentId)
                // A dismissed passkey or a reverted transaction moved nothing, so the withdrawal can be
                // signed once more, unless an earlier attempt of this send crossed (a card spend's
                // session-key try). Any other failure may have sent the deposit: never again.
                const nothingSent = reverted || (isUserCancellation(caught) && !spendMayHaveBroadcast(caught))
                const outcome = nothingSent ? (reverted ? 'failed' : 'cancelled') : 'unknown'
                tap.reportSignature(outcome)
                tap.finish(outcome)
                if (nothingSent) {
                    clearDepositMaybeSent(intentId)
                    if (unmountedRef.current) cancelUnsignedIntent(intentId)
                }
                dispatch({ type: nothingSent ? 'SENT_NOTHING' : 'MAYBE_SENT', error: toFriendlyError(caught) })
                return
            }
            const minedHash = receipt?.transactionHash
            // a send that reported no broadcast (demo mode) still returned a signature
            tap.reportSignature('success')
            void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            void queryClient.invalidateQueries({ queryKey: ['balance'] })
            if (!minedHash) {
                // the wallet could not resolve the receipt: the deposit may still land, or fail
                dispatch({ type: 'NO_RECEIPT' })
                tap.finish('unknown')
                return
            }
            dispatch({ type: 'MINED' })
            // Optional for the money (the provider's events move it either way); it names the
            // funding transaction on the receipt sooner. Only a mined hash can be checked.
            pixApi.reportFunding(intentId, minedHash).catch((caught) => {
                Sentry.captureException(caught, { tags: flowTags('report-funding'), extra: { intentId } })
            })
            tap.telemetry.stage('request_sent')
            tap.finish('success')
        },
        [cancelUnsignedIntent, dispatch, queryClient, reportSignFailure, toFriendlyError]
    )

    const signDeposit = useCallback(
        async (withdrawal: OpenedDeposit, request: DepositWithIdSign, tap: ConfirmTap) => {
            const { intentId } = withdrawal
            // the bridge quote lives minutes; a deposit on an expired commitment is not bridged
            if (!(Date.parse(request.quoteExpiresAt) > Date.now())) {
                dispatch({ type: 'QUOTE_EXPIRED', withdrawal, error: tShared('withdraw.errors.quoteExpired') })
                tap.finish('failed')
                return
            }
            dispatch({ type: 'SIGN_START', withdrawal })
            // from here a deposit may leave the wallet; a reload must not read it as never signed
            markDepositMaybeSent(intentId)
            let sent: SendOutcome
            try {
                sent = {
                    result: await sendDeposit({
                        request,
                        amount: BigInt(request.payAmountUnits),
                        spend: depositSpend(tap),
                    }),
                }
            } catch (caught) {
                sent = { caught }
            }
            depositEnded(intentId, tap, sent)
        },
        [depositEnded, depositSpend, dispatch, sendDeposit, tShared]
    )

    const signTransfer = useCallback(
        async (withdrawal: OpenedWithdrawal, request: TransferSign, tap: ConfirmTap) => {
            // The locked price bounds every attempt: a passkey sheet is unbounded, and a recovery
            // re-sign comes later still. An expired lock submits nothing.
            const lockExpiresAt = Date.parse(request.quoteExpiresAt)
            const expired = () => !(lockExpiresAt > Date.now())
            const quoteExpired = tShared('withdraw.errors.quoteExpired')
            if (expired()) {
                dispatch({ type: 'QUOTE_EXPIRED', withdrawal, error: quoteExpired })
                tap.finish('failed')
                return
            }
            // The guard against a second payout after a lost answer is a mark this browser keeps.
            // Where it cannot keep one (storage blocked, full or private), nothing is signed: the
            // withdrawal stops before the signature, as an expired lock does.
            const noRecord = tShared('withdraw.errors.noRecord')
            if (!userId || !canKeepTransferMark()) {
                dispatch({ type: 'QUOTE_EXPIRED', withdrawal, error: noRecord })
                tap.finish('failed')
                return
            }
            dispatch({ type: 'SIGN_START', withdrawal })
            const signInput = () => ({
                requiredUsdcAmount: BigInt(request.payAmountUnits),
                recipient: request.depositAddress as Address,
                rainSpendingPower: rainCentsToUsdcUnits(rainCardOverview?.balance?.spendingPower),
                kind: 'FIAT_OFFRAMP' as const,
                lockExpiresAt,
            })
            let artifact: SignedSpendArtifact
            try {
                artifact = await signSpend(signInput())
            } catch (caught) {
                // nothing is ordered or broadcast before the submit: any signing failure sent nothing
                reportSignFailure(caught, null)
                dispatch({
                    type: 'SENT_NOTHING',
                    error: caught instanceof SpendRecoveryQuoteReviewError ? quoteExpired : toFriendlyError(caught),
                })
                tap.finish(isUserCancellation(caught) ? 'cancelled' : 'failed')
                return
            }
            if (expired()) {
                dispatch({ type: 'SENT_NOTHING', error: quoteExpired })
                tap.finish('failed')
                return
            }
            const body = (candidate: SignedSpendArtifact): PixWithdrawSubmitRequest => ({
                priceLockCode: request.priceLockCode,
                pixKey: withdrawal.display.pixKey,
                amountUsd: request.payAmount,
                funding: pixSignedFunding(candidate),
            })
            // From here the payout may go out with no answer naming it: the device keeps this lock's
            // mark until the API refuses this submit, the answer names the withdrawal, or the lock's
            // window has passed. A mark that did not hold sends nothing: the signature is dropped unsent.
            const marked = markTransferPending(userId, {
                priceLockCode: request.priceLockCode,
                display: withdrawal.display,
                submittedAt: Date.now(),
                settleBy: lockExpiresAt + PENDING_TRANSFER_MARGIN_MS,
            })
            if (!marked) {
                dispatch({ type: 'SENT_NOTHING', error: noRecord })
                tap.finish('failed')
                return
            }
            let submitted: Awaited<ReturnType<typeof pixApi.submitWithdrawal>>
            try {
                submitted = await submitTransfer(() =>
                    submitSignedSpend(
                        artifact,
                        (candidate) => {
                            if (expired()) {
                                throw new SpendRecoveryQuoteReviewError(new Error('quote expired before send'))
                            }
                            return pixApi.submitWithdrawal(body(candidate))
                        },
                        {
                            // observes the final failure only: the card controller's cache repair, no retry
                            onFailure: (failure) =>
                                isSpendRecoveryOutcome(failure)
                                    ? undefined
                                    : void repairRainController({ strategy: artifact.strategy, error: failure }),
                            // the same lock and terms: only the card preparation and the signature are fresh
                            recover: (failure, current) =>
                                recoverSignedSpend(
                                    failure,
                                    current,
                                    () => signSpend({ ...signInput(), suppressCooldownEvent: true }),
                                    { lockExpiresAt }
                                ),
                        }
                    )
                )
            } catch (caught) {
                reportSignFailure(caught, null)
                // a recovery that handed back, or an answer from before the broadcast, moved nothing
                if (isSpendRecoveryOutcome(caught) || submitSentNothing(caught)) {
                    // only this submit's mark: another tab's withdrawal keeps its own
                    clearTransferPending(userId, request.priceLockCode)
                    dispatch({
                        type: 'SENT_NOTHING',
                        error: isSpendRecoveryOutcome(caught)
                            ? quoteExpired
                            : wireErrorCode(caught)
                              ? refusalMessage(caught)
                              : toFriendlyError(caught),
                    })
                    tap.finish('failed')
                    return
                }
                // A lost answer, or a failure after the broadcast: the payout may be on its way. The
                // last step says it is not confirmed yet, the mark stays for a reload, and the flow
                // drops its draft, so nothing offers the same withdrawal again.
                dispatch({ type: 'NO_RECEIPT' })
                tap.finish('unknown')
                onOpened?.(null)
                return
            }
            void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            void queryClient.invalidateQueries({ queryKey: ['balance'] })
            // a named withdrawal is the URL's from now on; an unnamed one keeps the mark until its window has passed
            if (submitted.intentId) clearTransferPending(userId, request.priceLockCode)
            dispatch({ type: 'SUBMITTED', intentId: submitted.intentId })
            tap.finish('success')
            onOpened?.(submitted.intentId)
        },
        [
            dispatch,
            onOpened,
            queryClient,
            rainCardOverview?.balance?.spendingPower,
            recoverSignedSpend,
            refusalMessage,
            repairRainController,
            reportSignFailure,
            signSpend,
            submitTransfer,
            tShared,
            toFriendlyError,
            userId,
        ]
    )

    const sign = useCallback(
        async (withdrawal: OpenedWithdrawal, tap: ConfirmTap) => {
            const { sign: request, intentId } = withdrawal
            if (request.kind === 'transfer-then-submit') return signTransfer(withdrawal, request, tap)
            // `submit` dispatches a deposit-with-id withdrawal only with its id
            if (intentId) return signDeposit({ ...withdrawal, intentId }, request, tap)
        },
        [signDeposit, signTransfer]
    )

    /**
     * A Confirm tap: its first stage, and the wallet reads that do not need the open, started now. A
     * `continuation` signs a withdrawal an earlier tap opened, and whose attempt ended there.
     */
    const startTap = useCallback(
        (prepared: ConfirmTap['prepared'], continuation = false): ConfirmTap => {
            const telemetry = createPixWithdrawAttemptTelemetry({ provider: provider ?? undefined, continuation })
            telemetry.stage('pay_clicked', { prepared })
            let signatureReported = false
            return {
                telemetry,
                // Reads only, so the passkey does not wait for them after the open answers. A tap that
                // ends before the deposit's send (a refusal, moved figures, the other sign kind) drops them.
                warm: warmSpend(),
                prepared,
                reportSignature: (outcome) => {
                    if (signatureReported) return
                    signatureReported = true
                    telemetry.stage('signature_ready', { outcome })
                },
                finish: (outcome) => telemetry.stage('attempt_finished', { outcome }),
            }
        },
        [provider, warmSpend]
    )

    /** `lock_ready` reports the open's answer when it arrives, whatever the wallet is doing then. */
    const reportLock = useCallback((tap: ConfirmTap, answer: InitAnswer) => {
        if ('caught' in answer) {
            const code = wireErrorCode(answer.caught)
            tap.telemetry.stage('lock_ready', { outcome: 'failed', ...(code ? { failureCode: code } : {}) })
            return
        }
        tap.telemetry.stage('lock_ready', { outcome: initOnContract(answer.init) ? 'success' : 'failed' })
    }, [])

    const initRefused = useCallback(
        (caught: unknown, tap: ConfirmTap) => {
            const code = wireErrorCode(caught)
            posthog.capture(ANALYTICS_EVENTS.WITHDRAW_FAILED, {
                method_type: provider,
                stage: 'init',
                error_code: code ?? 'unknown',
            })
            // a wire code is the API's own refusal; anything else is a failure to look at
            if (!code) void captureNetworkTriagedFailure(caught, { tags: flowTags('init') })
            dispatch({ type: 'INIT_REFUSED', error: refusalMessage(caught) })
            tap.finish('failed')
            // a re-quote moved the reais (API-CONTRACT-M5 §2): nothing opened; the review is read
            // again, so the next Confirm is for the figures on screen
            if (code === API_ERROR_CODES.PIX_QUOTE_CHANGED)
                void queryClient.invalidateQueries({ queryKey: [PIX_WITHDRAW_PREVIEW] })
            // the route moved since the screen loaded: the capabilities say where the user stands now
            if (code === API_ERROR_CODES.ROUTE_NOT_AVAILABLE || code === API_ERROR_CODES.PROVIDER_UNAVAILABLE) {
                void fetchUser().catch(() => undefined)
            }
        },
        [dispatch, fetchUser, provider, queryClient, refusalMessage]
    )

    /** The opened withdrawal, held by the reducer; returned only when it may be signed now. */
    const initOpened = useCallback(
        (init: PixWithdrawOpened, reviewed: PixWithdrawDisplay, tap: ConfirmTap): OpenedWithdrawal | null => {
            const withdrawal: OpenedWithdrawal = { intentId: init.intentId, display: init.display, sign: init.sign }
            // a deposit-with-id withdrawal is open now; a transfer-then-submit one opens at its submit
            if (init.sign.kind === 'deposit-with-id' && init.intentId) onOpened?.(init.intentId)
            // anything off-contract is a contract break
            if (!initOnContract(init)) {
                Sentry.captureException(new Error('Pix withdrawal sign request off-contract'), {
                    tags: flowTags('sign-request'),
                    extra: { intentId: init.intentId, kind: init.sign.kind },
                })
                dispatch({ type: 'OFF_CONTRACT', withdrawal, error: tShared('unavailable') })
                tap.finish('failed')
                return null
            }
            if (quoteMovedAgainstUser(reviewed, init.display)) {
                dispatch({ type: 'QUOTE_MOVED', withdrawal })
                // nothing is signed until the user confirms the new figures: the next tap continues it
                tap.finish('cancelled')
                return null
            }
            return withdrawal
        },
        [dispatch, onOpened, tShared]
    )

    /**
     * The tap of a review whose op is ready: the passkey is asked for the prepared op at once and the open
     * runs beside it with the token. The op waits at the gate and leaves only for an open that answered
     * ok for this same commitment. A withdrawal has no idempotency key, so one the open made and the op
     * did not fund stays open in the reducer, and the next Confirm signs it (`confirmOpened`).
     */
    const submitPrepared = useCallback(
        async (
            request: PixWithdrawRequest,
            reviewed: PixWithdrawDisplay,
            prepared: TakenPreparation & { op: PreparedUserOp },
            tap: ConfirmTap,
            epoch: number
        ) => {
            const answer: Promise<InitAnswer> = pixApi.openWithdrawal({ ...request, prepared: prepared.token }).then(
                (init) => ({ init }),
                (caught: unknown) => ({ caught })
            )
            void answer.then((reply) => reportLock(tap, reply))
            // set by the gate alone, right before the op leaves
            let released = null as OpenedDeposit | null
            const gate = async () => {
                const reply = await answer
                if (unmountedRef.current || attemptEpochRef.current !== epoch) throw new PreparedPaymentRefusedError()
                if ('caught' in reply) throw reply.caught
                const { init } = reply
                if (
                    !initOnContract(init) ||
                    init.sign.kind !== 'deposit-with-id' ||
                    !init.intentId ||
                    !fundsPreparedCommitment(prepared.sign, init.sign) ||
                    quoteMovedAgainstUser(reviewed, init.display) ||
                    !quoteLeavesTimeToSend(init.sign)
                ) {
                    throw new PreparedPaymentRefusedError()
                }
                const withdrawal: OpenedDeposit = { intentId: init.intentId, display: init.display, sign: init.sign }
                onOpened?.(init.intentId)
                dispatch({ type: 'SIGN_START', withdrawal })
                // from here the deposit may leave the wallet; a reload must not read it as never signed
                markDepositMaybeSent(init.intentId)
                released = withdrawal
            }
            let sent: SendOutcome
            try {
                sent = {
                    result: await sendDeposit({
                        request: prepared.sign,
                        amount: BigInt(prepared.sign.payAmountUnits),
                        spend: { ...depositSpend(tap), prepared: prepared.op, gate },
                    }),
                }
            } catch (caught) {
                sent = { caught }
            }
            if (released) return depositEnded(released.intentId, tap, sent)
            // a dismissed passkey is reported at its own moment, not when the open answers
            if ('caught' in sent && isUserCancellation(sent.caught)) tap.reportSignature('cancelled')
            // The op never left, so nothing was sent. The open's answer decides; a passkey dismissed first
            // still waits for it, so a withdrawal it opened is held and never opened twice.
            const reply = await answer
            if ('caught' in reply) return initRefused(reply.caught, tap)
            if (unmountedRef.current || attemptEpochRef.current !== epoch) {
                if (reply.init.sign.kind === 'deposit-with-id' && reply.init.intentId)
                    cancelUnsignedIntent(reply.init.intentId)
                return
            }
            const withdrawal = initOpened(reply.init, reviewed, tap)
            if (!withdrawal) return
            // another commitment than the one signed: the user confirms it, and it is signed today's way
            if (
                withdrawal.sign.kind !== 'deposit-with-id' ||
                !fundsPreparedCommitment(prepared.sign, withdrawal.sign)
            ) {
                dispatch({ type: 'QUOTE_MOVED', withdrawal })
                tap.finish('cancelled')
                return
            }
            const caught = 'caught' in sent ? sent.caught : undefined
            // A changed wallet, the gate's own refusal or a card strategy at the tap: no fault of the user's and
            // no failed signature, so it is counted under its own stage, and the next Confirm signs it.
            const refused = caught instanceof WalletChangedError || caught instanceof PreparedPaymentRefusedError
            if (refused) {
                posthog.capture(ANALYTICS_EVENTS.WITHDRAW_FAILED, { method_type: provider, stage: 'prepared_refused' })
            } else {
                reportSignFailure(caught, withdrawal.intentId)
            }
            tap.reportSignature(isUserCancellation(caught) ? 'cancelled' : 'failed')
            tap.finish(isUserCancellation(caught) ? 'cancelled' : 'failed')
            // the prepared signature was this withdrawal's first; it surely sent nothing, so Confirm may sign once more
            dispatch({ type: 'SIGN_START', withdrawal })
            dispatch({
                type: 'SENT_NOTHING',
                error: refused ? tShared('withdraw.errors.notConfirmed') : toFriendlyError(caught),
            })
        },
        [
            cancelUnsignedIntent,
            depositEnded,
            depositSpend,
            dispatch,
            initOpened,
            initRefused,
            onOpened,
            provider,
            reportLock,
            reportSignFailure,
            sendDeposit,
            toFriendlyError,
            tShared,
        ]
    )

    const submit = useCallback(
        async (request: PixWithdrawRequest, reviewed: PixWithdrawDisplay, prepared?: TakenPreparation | null) => {
            if (latest.current.phase !== 'idle' || hasPendingTransactions) return
            const epoch = attemptEpochRef.current
            dispatch({ type: 'SUBMIT' })
            const tap = startTap(prepared ? (prepared.op ? 'op' : 'commitment') : 'none')
            if (prepared?.op) return submitPrepared(request, reviewed, { ...prepared, op: prepared.op }, tap, epoch)
            const answer: InitAnswer = await pixApi
                .openWithdrawal({ ...request, ...(prepared ? { prepared: prepared.token } : {}) })
                .then(
                    (init) => ({ init }),
                    (caught: unknown) => ({ caught })
                )
            reportLock(tap, answer)
            if ('caught' in answer) return initRefused(answer.caught, tap)
            if (unmountedRef.current || attemptEpochRef.current !== epoch) {
                if (answer.init.sign.kind === 'deposit-with-id' && answer.init.intentId)
                    cancelUnsignedIntent(answer.init.intentId)
                return
            }
            const withdrawal = initOpened(answer.init, reviewed, tap)
            if (withdrawal) await sign(withdrawal, tap)
        },
        [
            cancelUnsignedIntent,
            dispatch,
            hasPendingTransactions,
            initOpened,
            initRefused,
            reportLock,
            sign,
            startTap,
            submitPrepared,
        ]
    )

    const confirmOpened = useCallback(async () => {
        const withdrawal = openedWithdrawal(latest.current)
        if (!withdrawal || !canSignOpened(latest.current)) return
        // the withdrawal opened at an earlier tap is signed as it is, as a held QR payment is: nothing opens
        const tap = startTap('none', true)
        await sign(withdrawal, tap)
    }, [sign, startTap])

    const withdrawal = openedWithdrawal(state)

    useEffect(() => {
        const isPixBusy = state.phase === 'starting' || state.phase === 'signing' || state.phase === 'unconfirmed'
        setStuckFlowBusy(isPixBusy, 'pix-withdraw')
        return () => setStuckFlowBusy(false, 'pix-withdraw')
    }, [state.phase])

    return {
        submit,
        confirmOpened,
        cancelUnsigned,
        canSignOpened: canSignOpened(state),
        phase: state.phase,
        opened: withdrawal ? { intentId: withdrawal.intentId, display: withdrawal.display } : null,
        error: state.phase === 'idle' || state.phase === 'opened' ? state.error : null,
        lockedAfterInit: !!withdrawal,
    }
}
