'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { parseAsString, useQueryState } from 'nuqs'
import type { Address } from 'viem'
import * as Sentry from '@/utils/sentry-lazy'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { useAuth } from '@/context/authContext'
import { useWallet } from '@/hooks/wallet/useWallet'
import { useSpendWarmup } from '@/hooks/wallet/useSpendWarmup'
import type { SpendBundleInput } from '@/hooks/wallet/useSpendBundle'
import { useDebounce } from '@/hooks/useDebounce'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import { isUserCancellation } from '@/hooks/wallet/spendPreflight'
import { spendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'
import { PreparedPaymentRefusedError } from '@/hooks/wallet/preparedUserOp'
import { pixApi, type PixPayDisplay, type PixPayOpened, type PixPayment } from '@/services/pix'
import { API_ERROR_CODES, ApiError, apiErrorStatus, wireErrorCode } from '@/services/api-error'
import {
    fundsPreparedCommitment,
    quoteLeavesTimeToSend,
    quoteMovedAgainstUser,
    signMatchesDisplay,
    toApiDecimal,
} from '@/features/pix/pixFlow.utils'
import { usePixPreparation } from '@/features/pix/usePixPreparation'
import { isUnderPixMinimum } from '@/features/pix/pixQuote.utils'
import { clearDepositMaybeSent, depositMaybeSent, markDepositMaybeSent } from '@/features/pix/pixWithdrawSent'
import { usePixRefusalMessage } from '@/features/pix/usePixRefusalMessage'
import { BALANCE_DECREASE, PIX_PAY, TRANSACTIONS } from '@/constants/query.consts'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN } from '@/constants/zerodev.consts'
import { areEvmAddressesEqual, isTxReverted } from '@/utils/general.utils'
import { captureNetworkTriagedFailure } from '@/utils/network-triage'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { qrInitIdempotencyKey } from '@/utils/qr-payment.utils'
import { rhinoDepositWithIdCalls } from '@/utils/rhino-deposit.utils'
import { sleepUnlessCancelled } from '@/utils/cancellable-wait'
import { QR_INIT_CODE } from './init-error-classifier'
import { isPixPaymentOpen } from './pixPaymentOpen'
import {
    createQrPaymentAttemptTelemetry,
    trackPixQrInitResult,
    type QrPaymentAttemptTelemetry,
    type QrPaymentStageOutcome,
    type QrPaymentStageProvider,
} from './qr-payment-telemetry'
import { pixQrHost } from '@/utils/pix-qr-host'

const flowTags = (step: string) => ({ ...criticalFlowTags('qr-pay'), qr_pay_step: step, qr_pay_route: 'pix' })

/** The read is polled while the payment moves (API-CONTRACT-M4 §2.4: every 3 to 5 s). */
const READ_POLL_MS = 4_000
/** How long the processing screen waits when no quote states an arrival time (a reload). */
const FALLBACK_ARRIVAL_SECONDS = 90
/** A retried open that the first request still holds (`QR_INIT_IN_PROGRESS`) waits this long, this often. */
const OPEN_IN_PROGRESS_RETRIES = 3
const OPEN_IN_PROGRESS_WAIT_MS = 1_500

/**
 * Where one payment stands, for the screens the QR flow already has:
 * - `processing`: the USDC left (or may have left) the wallet and the provider is paying the merchant.
 *   A payment that still waits for its signature reads so too: a deposit signed where no device mark
 *   survived (blocked storage, a reload right after signing) can still land until the API ends it.
 * - `paid`, `refunded` (returning or back), `cancelled` (nothing left the wallet, or the API let it lapse).
 * - `needs-support`: a person at Peanut is looking at it.
 */
export type PixPayOutcome = 'processing' | 'paid' | 'refunded' | 'cancelled' | 'needs-support'

/** What this session did with the payment: nothing yet, its open or signature in flight, or sent. */
type PayPhase = 'idle' | 'opening' | 'signing' | 'sent' | 'unconfirmed'

export function pixPayOutcome(
    payment: Pick<PixPayment, 'state'> | undefined,
    { mayHaveSent }: { mayHaveSent: boolean }
): PixPayOutcome | null {
    if (!payment) return mayHaveSent ? 'processing' : null
    switch (payment.state) {
        case 'paid':
            return 'paid'
        case 'refunding':
        case 'refunded':
            return 'refunded'
        case 'cancelled':
            return 'cancelled'
        case 'needs_support':
            return 'needs-support'
        case 'awaiting_signature':
        case 'opening':
        case 'processing':
            return 'processing'
    }
}

/**
 * Whether the API answered an open, which then opened nothing under its key: a refusal it named, or
 * any 4xx. `QR_INIT_IN_PROGRESS` means the first request still opens it. A failure with no answer, or a
 * 5xx the API did not name (a gateway), may have opened a payment.
 */
function openWasAnswered(caught: unknown): boolean {
    const code = wireErrorCode(caught)
    if (code) return code !== QR_INIT_CODE.IN_PROGRESS
    const status = apiErrorStatus(caught)
    return status !== undefined && status >= 400 && status < 500
}

type DepositWithIdSign = Extract<PixPayOpened['sign'], { kind: 'deposit-with-id' }>
/** The tap's warm-up, the moments the wallet reports, and a prepared op with the gate it waits on. */
type DepositSpend = Pick<
    SpendBundleInput,
    'warm' | 'onStrategyDecided' | 'onPrepared' | 'onBroadcast' | 'prepared' | 'gate'
>
/** What the deposit's calls are built from: the opened sign, or the review's prepared one. */
type DepositTarget = Pick<DepositWithIdSign, 'tokenAddress' | 'contractAddress' | 'commitmentId'>
type SignableOpened = PixPayOpened & { sign: DepositWithIdSign }
type OpenAnswer = { opened: PixPayOpened } | { caught: unknown }

/** The wallet only ever spends its own USDC, for exactly the USD the open shows, on one bridge. */
function onContract(opened: PixPayOpened): opened is SignableOpened {
    const { sign } = opened
    return (
        sign.kind === 'deposit-with-id' &&
        areEvmAddressesEqual(sign.tokenAddress, PEANUT_WALLET_TOKEN) &&
        signMatchesDisplay(opened.display, sign)
    )
}

function settled(open: Promise<PixPayOpened>): Promise<OpenAnswer> {
    return open.then(
        (opened) => ({ opened }),
        (caught: unknown) => ({ caught })
    )
}

/** How one attempt ends, by the payment's outcome: the same `attempt_finished` Manteca's attempts report. */
const ATTEMPT_OUTCOME: Record<Exclude<PixPayOutcome, 'processing'>, QrPaymentStageOutcome> = {
    paid: 'success',
    refunded: 'failed',
    cancelled: 'failed',
    'needs-support': 'unknown',
}

/**
 * A merchant Pix code paid through the neutral pay routes (API-CONTRACT-M4): the code's review,
 * then one bridge from the wallet that the provider turns into the Pix to the merchant.
 *
 * The review reads the code once without an amount. A code with its own amount answers with it; a
 * code without one answers `PAYMENT_DESTINATION_MISSING_AMOUNT`, and the reais the user types are
 * reviewed again (debounced). An amount under the route's minimum is never sent.
 *
 * Pay opens the payment with one idempotency key per scan and amount: a retry of the same tap opens
 * nothing new, and a payment already past its signature (`PIX_PAYMENT_EXISTS`) is read, not paid
 * again. The open's id goes in the URL (`?intentId=`), so a reload shows that payment. The wallet
 * signs Rhino's `depositWithId`, the mined hash is reported, and the read says how it ends.
 */
export function usePixPayment({
    brCode,
    timestamp,
    enabled,
    canStart,
    amountBrl,
    minimumBrl,
    provider,
}: {
    brCode: string
    timestamp: string | null
    /** The pay route names the neutral routes. */
    enabled: boolean
    /** Nothing blocks a new payment (a pause still lets an opened one show its outcome). */
    canStart: boolean
    /** The reais the user typed, for a code without an amount of its own. */
    amountBrl: string | undefined
    /** The route's least amount, in reais (`route.limits`); null where it states none. */
    minimumBrl: string | null
    /** The provider the pay route names: data for analytics only, never a branch. */
    provider?: QrPaymentStageProvider | null
}) {
    const t = useAppTranslations('qrPay')
    const tPix = useTranslations('pix')
    const refusalMessage = usePixRefusalMessage(minimumBrl)
    const toFriendlyError = useFriendlyError()
    const queryClient = useQueryClient()
    const { fetchUser } = useAuth()
    const { sendTransactions } = useWallet()
    const { warmSpend } = useSpendWarmup()
    const [intentId, setIntentId] = useQueryState('intentId', parseAsString)
    // the QR flow's analytics: the same events as Manteca's QR attempts, with the route's provider
    const telemetryProvider = provider ?? undefined
    const attempt = useRef<QrPaymentAttemptTelemetry | null>(null)

    /** The line for a refusal of the review or the open, by wire code (API-CONTRACT-M4 §3). */
    const payRefusalMessage = useCallback(
        (caught: unknown, amountFixed: boolean): string => {
            switch (wireErrorCode(caught)) {
                case QR_INIT_CODE.DECODE:
                case API_ERROR_CODES.PAYMENT_DESTINATION_NOT_FOUND:
                    return t('errors.pixDecode')
                case QR_INIT_CODE.PIX_RECURRING:
                    return t('errors.pixRecurring')
                case API_ERROR_CODES.PIX_KEY_BLOCKED:
                    return t('errors.merchantNotAvailable')
                case API_ERROR_CODES.PIX_LIMIT_EXCEEDED:
                    return t(amountFixed ? 'errors.monthlyCapReachedFixedAmount' : 'errors.monthlyCapReached')
                // nothing was paid, or the quote lapsed: the payment starts again from the scan (API review 2)
                case API_ERROR_CODES.PIX_QUOTE_EXPIRED:
                    return t('errors.restartScan')
                // another open payment of the user holds this code's amount (API review 2): a QR line
                case API_ERROR_CODES.WITHDRAWAL_IN_PROGRESS:
                    return t('errors.amountHeld')
                // the user's budget of code reads is spent for now (API-CONTRACT-M4 §3)
                case API_ERROR_CODES.PIX_KEY_LOOKUP_THROTTLED:
                    return t('errors.throttled')
                case API_ERROR_CODES.PIX_MIN_AMOUNT:
                case API_ERROR_CODES.PROVIDER_REJECTED:
                    return refusalMessage(caught)
                default:
                    return tPix('unavailable')
            }
        },
        [t, tPix, refusalMessage]
    )

    // ---- the review --------------------------------------------------------------------------
    // Each read asks the API to prepare the signature beside it until its request spent its preparations
    // (`preparation`, below: read when the request goes out).
    const notPreparing = (key: QueryKey) => (preparation.shouldPrepare(key) ? {} : { prepare: false })
    // a focus or reconnect read would prepare again: while a preparation is held, the hook refreshes it
    const unlessHeld = (): boolean => !preparation.holds()
    const codeKey = ['pix-pay-preview', brCode]
    const readCode = (): Promise<PixPayDisplay> => pixApi.previewPayment({ brCode, ...notPreparing(codeKey) })
    const codeRead = useQuery({
        queryKey: codeKey,
        queryFn: readCode,
        enabled: enabled && canStart && !intentId,
        // a wire code is the API's verdict on this code; only a transport failure is worth a retry
        retry: (count, caught) => !wireErrorCode(caught) && count < 2,
        staleTime: Infinity,
        refetchOnWindowFocus: unlessHeld,
        refetchOnReconnect: unlessHeld,
    })
    const openAmount = wireErrorCode(codeRead.error) === QR_INIT_CODE.MISSING_AMOUNT
    useEffect(() => {
        if (codeRead.status === 'pending') return
        // a code without its own amount is ready: the reais typed are reviewed next
        const outcome =
            codeRead.status === 'success' || openAmount
                ? 'ready'
                : wireErrorCode(codeRead.error)
                  ? 'refused'
                  : 'unavailable'
        trackPixQrInitResult(pixQrHost(brCode), outcome, telemetryProvider)
    }, [codeRead.status, codeRead.error, openAmount, brCode, telemetryProvider])
    const amountFixed = !!codeRead.data?.amountFixed

    const typedBrl = openAmount ? toApiDecimal(amountBrl ?? '', 2) : null
    const typedUnderMinimum = openAmount && isUnderPixMinimum(amountBrl, minimumBrl)
    const quotedBrl = useDebounce(typedUnderMinimum ? null : typedBrl, 500)
    const amountKey = ['pix-pay-preview', brCode, quotedBrl]
    const readAmount = (): Promise<PixPayDisplay> =>
        pixApi.previewPayment({ brCode, amountBrl: quotedBrl!, ...notPreparing(amountKey) })
    const amountRead = useQuery({
        queryKey: amountKey,
        queryFn: readAmount,
        enabled: enabled && canStart && !intentId && openAmount && !!quotedBrl,
        retry: (count, caught) => !wireErrorCode(caught) && count < 2,
        staleTime: 30_000,
        refetchOnWindowFocus: unlessHeld,
        refetchOnReconnect: unlessHeld,
    })
    // a code with its own amount answers the other amount with this: read it again without one
    const { refetch: readCodeAgain } = codeRead
    useEffect(() => {
        if (wireErrorCode(amountRead.error) === API_ERROR_CODES.PIX_QR_AMOUNT_FIXED) void readCodeAgain()
    }, [amountRead.error, readCodeAgain])

    // An open whose fresh figures moved against the user is held, unsigned, and its figures replace
    // the review's: the next tap signs exactly that payment, never figures the screen did not show.
    const [held, setHeld] = useState<PixPayOpened | null>(null)
    const reviewed: PixPayDisplay | null = useMemo(() => {
        const read = openAmount ? (quotedBrl === typedBrl ? (amountRead.data ?? null) : null) : (codeRead.data ?? null)
        if (!read) return null
        if (held && held.display.amountBrl === read.amountBrl) return held.display
        return read
    }, [openAmount, quotedBrl, typedBrl, amountRead.data, codeRead.data, held])

    // Who is paid, from the last read that named them: a code without an amount names nobody until
    // the reais typed are reviewed, and a new amount must not blank the card while it is quoted.
    const [lastNamed, setLastNamed] = useState<PixPayDisplay | null>(null)
    useEffect(() => {
        if (reviewed) setLastNamed(reviewed)
    }, [reviewed])
    const merchant = reviewed ?? lastNamed

    const codeRefusal = codeRead.error && !openAmount ? payRefusalMessage(codeRead.error, true) : null
    const amountRefusal = amountRead.error ? payRefusalMessage(amountRead.error, false) : null

    // ---- the payment ---------------------------------------------------------------------------
    const [phase, setPhase] = useState<PayPhase>('idle')
    // the USDC this session signed for: what left the wallet, where it differs from the review's figure
    const [signedUsd, setSignedUsd] = useState<string | null>(null)
    // the provider the open named: while the passkey is open the payment read is off, and the review
    // keeps showing that provider's rows (Chip on ui#4106)
    const [openedProvider, setOpenedProvider] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    // a lapsed quote needs a payment of its own: a new key (API-CONTRACT-M4 §2.2)
    const [keyGeneration, setKeyGeneration] = useState(0)
    const latestPhase = useRef<PayPhase>('idle')
    const unmountedRef = useRef(false)
    const unsignedIntentIdRef = useRef<string | null>(null)
    const cancelledIntentIdsRef = useRef<Set<string>>(new Set())
    const moveTo = useCallback((next: PayPhase) => {
        latestPhase.current = next
        setPhase(next)
    }, [])

    /** Fire-and-forget, deduped cancel for an open QR payment that surely sent nothing (TASK-26007). */
    const cancelUnsignedPayment = useCallback((explicitId?: string | null) => {
        const target = explicitId ?? unsignedIntentIdRef.current
        if (!target) return
        if (unsignedIntentIdRef.current === target) unsignedIntentIdRef.current = null
        if (depositMaybeSent(target) || cancelledIntentIdsRef.current.has(target)) return
        cancelledIntentIdsRef.current.add(target)
        void pixApi.cancelPayment(target, { keepalive: true }).catch(() => undefined)
    }, [])

    useEffect(() => {
        unmountedRef.current = false
        const onPageHide = () => {
            if (!unsignedIntentIdRef.current) return
            cancelUnsignedPayment()
            // Clear held state and rotate the key so a back-forward-cache restore cannot sign or
            // replay the cancelled payment.
            setHeld(null)
            setNotice(null)
            setKeyGeneration((generation) => generation + 1)
        }
        window.addEventListener('pagehide', onPageHide)
        return () => {
            window.removeEventListener('pagehide', onPageHide)
            unmountedRef.current = true
            cancelUnsignedPayment()
        }
    }, [cancelUnsignedPayment])

    useEffect(() => {
        if (unsignedIntentIdRef.current) {
            cancelUnsignedPayment()
            // Rotate the idempotency key so editing back to the previous amount opens a fresh
            // payment instead of replaying the cancelled one into 409 PIX_PAYMENT_EXISTS.
            setKeyGeneration((generation) => generation + 1)
        }
        setError(null)
        setNotice(null)
        setHeld(null)
    }, [typedBrl, brCode, cancelUnsignedPayment])

    const { mutateAsync: sendDeposit } = useMutation({
        // the pay routes' key for one balance-decreasing payment, so no second one starts while it is pending
        mutationKey: [BALANCE_DECREASE, PIX_PAY],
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
                    // the pay amount, so the card collateral covers what leaves
                    requiredUsdcAmount: amount,
                    kind: 'QR_PAY',
                    ...spend,
                }
            ),
    })

    type SendOutcome = { result: Awaited<ReturnType<typeof sendDeposit>> } | { caught: unknown }

    const restartQuote = useCallback(() => {
        cancelUnsignedPayment()
        setKeyGeneration((generation) => generation + 1)
        setHeld(null)
        void queryClient.invalidateQueries({ queryKey: ['pix-pay-preview', brCode] })
    }, [cancelUnsignedPayment, queryClient, brCode])

    // The review's preparation (TASK-25863): the tap of a prepared review asks the passkey at once.
    const preparation = usePixPreparation({
        review: reviewed,
        arrivedAt: openAmount ? amountRead.dataUpdatedAt : codeRead.dataUpdatedAt,
        idle: phase === 'idle' && !intentId,
        request: openAmount ? amountKey : codeKey,
        read: openAmount ? readAmount : readCode,
    })
    const { take: takePreparation, refreshing: refreshingQuote } = preparation

    /** Opens the payment for the figures on screen; `prepared` sends the review's token back. */
    const open = useCallback(
        async (display: PixPayDisplay, prepared?: string): Promise<PixPayOpened> => {
            const idempotencyKey = qrInitIdempotencyKey({
                qrCode: brCode,
                timestamp,
                amount: display.amountBrl,
                ...(keyGeneration > 0 ? { replacement: `pix-pay-${keyGeneration}` } : {}),
            })
            const request = {
                brCode,
                ...(display.amountFixed ? {} : { amountBrl: display.amountBrl }),
                maxSpendUsd: display.withdrawUsd,
                idempotencyKey,
                ...(prepared ? { prepared } : {}),
            }
            for (let attempt = 0; ; attempt++) {
                try {
                    return await pixApi.openPayment(request)
                } catch (caught) {
                    // the first request still opens it: the same key answers once it has
                    if (wireErrorCode(caught) !== QR_INIT_CODE.IN_PROGRESS || attempt >= OPEN_IN_PROGRESS_RETRIES)
                        throw caught
                    await sleepUnlessCancelled(OPEN_IN_PROGRESS_WAIT_MS, () => false)
                }
            }
        },
        [brCode, timestamp, keyGeneration]
    )

    const pay = useCallback(async () => {
        const display = reviewed
        if (!display || latestPhase.current !== 'idle' || refreshingQuote) return
        // the review never quotes under the minimum; nor does a tap
        if (isUnderPixMinimum(display.amountBrl, minimumBrl)) return
        setError(null)
        setNotice(null)
        // the payment held for the figures now on screen is signed as it is; anything else opens
        const holding = held && held.display === display ? held : null
        // the review's commitment, and the wallet's op for it when the op is ready: this attempt only
        const taken = holding ? null : takePreparation(display)
        setHeld(null)
        moveTo(taken?.op ? 'signing' : 'opening')
        const telemetry = createQrPaymentAttemptTelemetry({
            qrType: 'PIX',
            pixQrHost: pixQrHost(brCode),
            provider: telemetryProvider,
            // the held payment was opened, and its attempt ended, at the earlier tap
            ...(holding ? { continuation: true } : {}),
        })
        attempt.current = telemetry
        const prepared = taken ? (taken.op ? 'op' : 'commitment') : 'none'
        telemetry.stage('pay_clicked', { prepared })
        const finish = (outcome: QrPaymentStageOutcome) => {
            telemetry.stage('attempt_finished', { outcome })
            attempt.current = null
        }
        // The wallet reads that do not need the open run beside it, so the passkey does not wait for
        // them after it answers. Reads only: a tap that ends before the send drops them.
        const warm = warmSpend()

        /** `lock_ready` reports the open's answer when it arrives, whatever the wallet is doing then. */
        const reportLock = (answer: OpenAnswer) => {
            if ('caught' in answer) {
                const code = wireErrorCode(answer.caught)
                telemetry.stage('lock_ready', { outcome: 'failed', ...(code ? { failureCode: code } : {}) })
                return
            }
            const { opened } = answer
            telemetry.stage('lock_ready', {
                outcome: depositMaybeSent(opened.intentId) || onContract(opened) ? 'success' : 'failed',
            })
        }

        const refused = (caught: unknown) => {
            const code = wireErrorCode(caught)
            finish('failed')
            moveTo('idle')
            if (code === API_ERROR_CODES.PIX_PAYMENT_EXISTS) {
                // past its signature: this payment is read, never signed or cancelled again
                const existing = caught instanceof ApiError ? caught.intentId : undefined
                if (existing) {
                    if (unsignedIntentIdRef.current === existing) unsignedIntentIdRef.current = null
                    moveTo('unconfirmed')
                    void setIntentId(existing)
                    return
                }
            }
            // The API records the key before it checks the quote and ends that payment when it refuses, so
            // a key it answered is dead: the next tap of this scan gets a new one. No answer (a timeout,
            // offline) may have opened a payment, so the same key asks again and the API answers for it.
            if (code === API_ERROR_CODES.PIX_QUOTE_EXPIRED) restartQuote()
            else if (openWasAnswered(caught)) setKeyGeneration((generation) => generation + 1)
            if (code === API_ERROR_CODES.PIX_QUOTE_CHANGED) {
                // nothing was opened: the review is quoted again and shows the new figures, under the
                // line a withdrawal and a key send show for the same answer (API-CONTRACT-M5 §2)
                void queryClient.invalidateQueries({ queryKey: ['pix-pay-preview', brCode] })
                setError(tPix('withdraw.errors.quoteChanged'))
                return
            }
            if (code === API_ERROR_CODES.ROUTE_NOT_AVAILABLE || code === API_ERROR_CODES.PROVIDER_UNAVAILABLE) {
                // the route moved since the screen loaded: the capabilities say where the user stands now
                void fetchUser().catch(() => undefined)
            }
            if (!code) void captureNetworkTriagedFailure(caught, { tags: flowTags('open') })
            setError(payRefusalMessage(caught, display.amountFixed))
        }

        /** The opened payment may be signed: false when this device may have sent it, or its sign is off-contract. */
        const signable = (opened: PixPayOpened): opened is SignableOpened => {
            // The API answers the same sign until a funding is reported, so another tab of this scan, or an
            // earlier attempt here, may already have sent a deposit for it: read that payment, never sign again.
            if (depositMaybeSent(opened.intentId)) {
                if (unsignedIntentIdRef.current === opened.intentId) unsignedIntentIdRef.current = null
                moveTo('unconfirmed')
                void setIntentId(opened.intentId)
                return false
            }
            if (!onContract(opened)) {
                Sentry.captureException(new Error('Pix QR payment sign request off-contract'), {
                    tags: flowTags('sign-request'),
                    extra: { intentId: opened.intentId, kind: opened.sign.kind },
                })
                cancelUnsignedPayment(opened.intentId)
                setKeyGeneration((generation) => generation + 1)
                finish('failed')
                moveTo('idle')
                setError(tPix('unavailable'))
                return false
            }
            return true
        }

        // nothing is signed until the user taps Pay on the new figures
        const hold = (opened: PixPayOpened) => {
            if (unmountedRef.current) {
                cancelUnsignedPayment(opened.intentId)
                return
            }
            unsignedIntentIdRef.current = opened.intentId
            finish('cancelled')
            setHeld(opened)
            setNotice(t('reviewUpdatedQuote'))
            moveTo('idle')
        }

        // From here a deposit may leave the wallet. The URL names the payment, so a reload reads it
        // instead of offering Pay again, and the device mark says it may have been sent.
        const markMaybeSent = (opened: SignableOpened) => {
            if (unsignedIntentIdRef.current === opened.intentId) unsignedIntentIdRef.current = null
            moveTo('signing')
            markDepositMaybeSent(opened.intentId)
            void setIntentId(opened.intentId)
            setSignedUsd(opened.sign.payAmount)
            setOpenedProvider(opened.provider)
        }

        // One signature stage per attempt: at the moment it returns, or with the failure that ended it first.
        let signatureReported = false
        const reportSignature = (outcome: QrPaymentStageOutcome) => {
            if (signatureReported) return
            signatureReported = true
            telemetry.stage('signature_ready', { outcome })
        }
        const spend: DepositSpend = {
            warm,
            onStrategyDecided: (strategy) => telemetry.stage('strategy_ready', { strategy }),
            onPrepared: () => telemetry.stage('signing_preparation_ready', { prepared }),
            // the signature is back and the send leaves next: its moment, not the mined receipt's
            onBroadcast: () => reportSignature('success'),
        }

        /** The send's end, once the marks are set: a dismissed passkey or a revert sent nothing; else the read decides. */
        const sendEnded = (opened: SignableOpened, sent: SendOutcome) => {
            const reverted = 'result' in sent && !!sent.result.receipt && isTxReverted(sent.result.receipt)
            if ('caught' in sent || reverted) {
                const caught = 'caught' in sent ? sent.caught : undefined
                // A dismissed passkey or a reverted transaction moved nothing: Pay opens the same payment
                // again (same key) and signs it, unless an earlier attempt of this send crossed (a card
                // spend's session-key try). Any other failure may have sent it: the read decides.
                if (reverted || (isUserCancellation(caught) && !spendMayHaveBroadcast(caught))) {
                    const cancelled = !reverted && isUserCancellation(caught)
                    reportSignature(cancelled ? 'cancelled' : 'failed')
                    finish(cancelled ? 'cancelled' : 'failed')
                    clearDepositMaybeSent(opened.intentId)
                    if (unmountedRef.current) {
                        cancelUnsignedPayment(opened.intentId)
                    } else {
                        unsignedIntentIdRef.current = opened.intentId
                    }
                    void setIntentId(null)
                    setSignedUsd(null)
                    setOpenedProvider(null)
                    moveTo('idle')
                    setError(cancelled ? t('errors.confirmTransaction') : t('errors.signFailed'))
                    return
                }
                void captureNetworkTriagedFailure(caught, {
                    tags: flowTags('sign'),
                    extra: { intentId: opened.intentId },
                })
                // it may have been sent: the read's outcome finishes the attempt
                reportSignature('unknown')
                moveTo('unconfirmed')
                setError(toFriendlyError(caught))
                return
            }
            const minedHash = sent.result.receipt?.transactionHash
            // a send that reported no broadcast (demo mode) still returned a signature
            reportSignature('success')
            if (minedHash) telemetry.stage('request_sent')
            void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            void queryClient.invalidateQueries({ queryKey: ['balance'] })
            moveTo(minedHash ? 'sent' : 'unconfirmed')
            if (minedHash) {
                // optional for the money: the provider's events move it either way; the retry guard reads it
                pixApi.reportPaymentFunding(opened.intentId, minedHash).catch((caught) => {
                    Sentry.captureException(caught, {
                        tags: flowTags('report-funding'),
                        extra: { intentId: opened.intentId },
                    })
                })
            }
        }

        if (taken?.op) {
            // The passkey is asked for the prepared op at once and the open runs beside it. The op waits at
            // the gate, and leaves only for an open that answered ok for this same commitment.
            const answer = settled(open(display, taken.token))
            void answer.then(reportLock)
            // set by the gate alone, right before the op leaves
            let released = null as SignableOpened | null
            const gate = async () => {
                const reply = await answer
                if (unmountedRef.current) throw new PreparedPaymentRefusedError()
                if ('caught' in reply) throw reply.caught
                const { opened } = reply
                if (
                    depositMaybeSent(opened.intentId) ||
                    !onContract(opened) ||
                    !fundsPreparedCommitment(taken.sign, opened.sign) ||
                    quoteMovedAgainstUser(display, opened.display) ||
                    !quoteLeavesTimeToSend(opened.sign)
                ) {
                    throw new PreparedPaymentRefusedError()
                }
                markMaybeSent(opened)
                released = opened
            }
            let sent: SendOutcome
            try {
                sent = {
                    result: await sendDeposit({
                        request: taken.sign,
                        amount: BigInt(taken.sign.payAmountUnits),
                        spend: { ...spend, prepared: taken.op, gate },
                    }),
                }
            } catch (caught) {
                sent = { caught }
            }
            if (released) return sendEnded(released, sent)
            // a dismissed passkey is reported at its own moment, not when the open answers
            if ('caught' in sent && isUserCancellation(sent.caught)) reportSignature('cancelled')
            // The op never left, so nothing was sent. The open's answer decides the screen; a passkey
            // dismissed first still waits for it, so the next tap finds that payment under the same key.
            const reply = await answer
            if ('caught' in reply) return refused(reply.caught)
            const { opened } = reply
            if (unmountedRef.current) {
                cancelUnsignedPayment(opened.intentId)
                return
            }
            if (!signable(opened)) return
            // a retried key's earlier payment, or figures that moved: the next tap signs it in today's order
            if (!fundsPreparedCommitment(taken.sign, opened.sign) || quoteMovedAgainstUser(display, opened.display))
                return hold(opened)
            // the open made this payment: the next tap opens it again under the same key and signs it
            unsignedIntentIdRef.current = opened.intentId
            const cancelled = 'caught' in sent && isUserCancellation(sent.caught)
            reportSignature(cancelled ? 'cancelled' : 'failed')
            finish(cancelled ? 'cancelled' : 'failed')
            moveTo('idle')
            setError(cancelled ? t('errors.confirmTransaction') : t('errors.signFailed'))
            return
        }

        const answer: OpenAnswer = holding ? { opened: holding } : await settled(open(display, taken?.token))
        // a held payment opens nothing at this tap
        if (!holding) reportLock(answer)
        if ('caught' in answer) return refused(answer.caught)
        const { opened } = answer
        if (unmountedRef.current) {
            cancelUnsignedPayment(opened.intentId)
            return
        }
        if (!signable(opened)) return
        if (!holding && quoteMovedAgainstUser(display, opened.display)) return hold(opened)
        const { sign } = opened
        // the bridge quote lives minutes; a deposit on an expired commitment is not bridged
        if (!(Date.parse(sign.quoteExpiresAt) > Date.now())) {
            cancelUnsignedPayment(opened.intentId)
            finish('failed')
            restartQuote()
            moveTo('idle')
            setError(tPix('withdraw.errors.quoteExpired'))
            return
        }
        markMaybeSent(opened)
        let sent: SendOutcome
        try {
            sent = { result: await sendDeposit({ request: sign, amount: BigInt(sign.payAmountUnits), spend }) }
        } catch (caught) {
            sent = { caught }
        }
        sendEnded(opened, sent)
    }, [
        reviewed,
        held,
        minimumBrl,
        refreshingQuote,
        takePreparation,
        telemetryProvider,
        moveTo,
        open,
        setIntentId,
        queryClient,
        brCode,
        t,
        tPix,
        restartQuote,
        fetchUser,
        payRefusalMessage,
        sendDeposit,
        toFriendlyError,
        warmSpend,
        cancelUnsignedPayment,
    ])

    // ---- the outcome ---------------------------------------------------------------------------
    const signedHere = phase === 'sent' || phase === 'unconfirmed'
    const mayHaveSent = signedHere || (!!intentId && depositMaybeSent(intentId))
    // A history push refetches an open payment's read at once (SocketQueryRefresh); the poll is the fallback.
    const read = useQuery({
        queryKey: [PIX_PAY, intentId],
        queryFn: () => pixApi.readPayment(intentId!),
        enabled: enabled && !!intentId && phase !== 'opening' && phase !== 'signing',
        // read until the payment can no longer be funded: the API ends an unfunded one (cancelled)
        refetchInterval: (query) => (isPixPaymentOpen(query.state.data) ? READ_POLL_MS : false),
    })
    // While this session waits for the passkey on the payment it just opened, that payment has no
    // outcome yet: the review stays with Pay loading. An outcome this page does not know (a reload,
    // another tab, a signature whose result was lost) still reads as processing.
    const signingHere = phase === 'opening' || phase === 'signing'
    const outcome = intentId && !signingHere ? pixPayOutcome(read.data, { mayHaveSent }) : null
    useEffect(() => {
        if (outcome && outcome !== 'processing') void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
    }, [outcome, queryClient])
    // an attempt signed in this session ends with the payment's outcome
    useEffect(() => {
        const telemetry = attempt.current
        if (!telemetry || !outcome || outcome === 'processing') return
        telemetry.stage('response_received', { outcome: ATTEMPT_OUTCOME[outcome] })
        if (outcome === 'paid') telemetry.stage('success_committed', { outcome: 'success' })
        telemetry.stage('attempt_finished', { outcome: ATTEMPT_OUTCOME[outcome] })
        attempt.current = null
    }, [outcome])

    // The reward is issued on completion, so a paid read may name none yet: it is read once more
    // (API-CONTRACT-M5 §3). The mark is set when the read goes out, so a remount does not lose it.
    const rereadForReward = useRef<string | null>(null)
    const { refetch: readAgain } = read
    const paidWithoutReward = read.data?.state === 'paid' && read.data.perk === null
    useEffect(() => {
        if (!paidWithoutReward || !intentId || rereadForReward.current === intentId) return
        const timer = setTimeout(() => {
            rereadForReward.current = intentId
            void readAgain()
        }, READ_POLL_MS)
        return () => clearTimeout(timer)
    }, [paidWithoutReward, intentId, readAgain])

    // the processing screen lasts the quoted arrival time; a payment still open then reads as processing
    const arrivalMs = (reviewed?.arrivalEstimateSeconds ?? FALLBACK_ARRIVAL_SECONDS) * 1000
    const [pastArrival, setPastArrival] = useState(false)
    useEffect(() => {
        if (outcome !== 'processing') return
        const timer = setTimeout(() => setPastArrival(true), arrivalMs)
        return () => clearTimeout(timer)
    }, [outcome, arrivalMs])

    return {
        /** The figures on screen: the code's read, or the read of the reais typed. */
        reviewed,
        /** Who is paid (name, bank, tax id), from the last read that named them. */
        merchant,
        /** The USDC this session signed for; null before a signature, or after a reload. */
        signedUsd,
        /** The provider this session's open named; null before a signature, or after a reload. */
        openedProvider,
        /** Null until the code's first read answers. */
        amountFixed: codeRead.data ? amountFixed : openAmount ? false : null,
        isReadingCode: codeRead.isLoading,
        isQuotingAmount:
            openAmount && !!typedBrl && !typedUnderMinimum && (quotedBrl !== typedBrl || amountRead.isFetching),
        /** The review is read again because its preparation aged out: Pay waits for the new figures. */
        isRefreshingQuote: refreshingQuote,
        /** The code cannot be paid: its read was refused. */
        codeRefusal,
        /** The typed amount was refused (the provider's minimum, the monthly limit). */
        amountRefusal,
        phase,
        error,
        // a refreshed review whose figures moved against the user says so, as a held payment does
        notice: notice ?? (preparation.movedAgainstUser ? t('reviewUpdatedQuote') : null),
        intentId,
        payment: read.data,
        outcome,
        /** The processing screen has waited the quoted arrival time. */
        pastArrival,
        pay,
    }
}
