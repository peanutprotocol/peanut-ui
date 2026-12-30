'use client'

import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN_SYMBOL } from '@/constants/zerodev.consts'
import { useWallet } from '@/hooks/wallet/useWallet'
import { SpendRecoveryAbortedError } from '@/hooks/wallet/signSpendRetry'
import { markSpendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'
import { usePendingChargeSend } from '@/features/payments/shared/hooks/usePendingChargeSend'
import type {
    PendingChargeSend,
    SendOrderRead,
    SendOrderState,
} from '@/features/payments/shared/utils/pending-charge-send'
import { apiFetch } from '@/utils/api-fetch'
import type { HistoryIntentStatus } from '@/utils/history.utils'
import { usePendingTransactions } from '@/hooks/wallet/usePendingTransactions'
import { isTxReverted } from '@/utils/general.utils'
import { useParams, useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Hash } from 'viem'
import { useQueryClient } from '@tanstack/react-query'
import { TRANSACTIONS } from '@/constants/query.consts'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import { isAmountWithinBalance } from '@/utils/balance.utils'
import { getBridgeChainName } from '@/utils/bridge-accounts.utils'
import { bankPayoutCreateError } from '@/utils/bank-payout-error.utils'
import {
    getBankPayout,
    getOfframpConfigFromAccount,
    getCountryFromPath,
    railJurisdictionForBank,
} from '@/utils/bridge.utils'
import { createOfframp, confirmOfframp } from '@/app/actions/offramp'
import { API_ERROR_CODES } from '@/services/api-error'
import { useAuth } from '@/context/authContext'
import { useTosGuard } from '@/hooks/useTosGuard'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { useWaitingOnProviderModal } from '@/hooks/useWaitingOnProviderModal'
import { useEeaUpliftFunnel } from '@/hooks/useEeaUpliftFunnel'
import { headsUpDeadline } from '@/utils/bridge-tasks.utils'
import { upliftTriggerFromGate } from '@/utils/eea-uplift.utils'
import { useCapabilities } from '@/hooks/useCapabilities'
import { gateRemedy } from '@/utils/capability-gate'
import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { hasBridgeBankCorridor } from '@/components/AddWithdraw/bank-corridors'
import { PointsAction } from '@/services/services.types'
import { usePointsCalculation } from '@/hooks/usePointsCalculation'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { withdrawCountryUrl } from '@/utils/native-routes'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useSendFlowOrigin } from '@/hooks/useSendFlowOrigin'
import { useTranslations } from 'next-intl'
import { resolveSettledTxHash } from '@/utils/settled-tx-hash.utils'
import { AccountType, type Account } from '@/interfaces/interfaces'
import { parseAsString, parseAsStringEnum, useQueryState } from 'nuqs'
import { useFlowStepper } from '@/hooks/useFlowStepper'
import { useLimitsValidation } from '@/features/limits/hooks/useLimitsValidation'
import { useWithdrawFlow } from './WithdrawFlowContext'
import { useWithdrawAmount, useWithdrawDestinationAmount } from './useWithdrawAmount'
import { SAVED_ACCOUNT_PARAM, useSavedAccountParam } from './useSavedAccountParam'
import { bankAmountCurrency, normalizeBankAmount } from './bank-amount'
import { useBridgeOfframpQuote } from '@/hooks/useBridgeOfframpQuote'
import { newSubmissionKey } from '@/hooks/useSubmissionKey'
import { ATTEMPT_HOLD_MS, amountId, keepCreateAttempt, readCreateAttempt, type CreateAttempt } from './create-attempt'
import { bankStepGuards } from './step-guards'
import { withdrawAmountStepUrl } from './routes'
import {
    BRIDGE_OFFRAMP_MIN_USD,
    bankPayoutMinimum,
    meetsBankPayoutMinimum,
    usdAmountInCents,
    validateBankOfframpAmount,
} from './amount-validation'
import { formatBankAmount } from '@/utils/currency'
import { WITHDRAW_BANK_STEPS, type ReviewPayout } from './types'
import {
    DEFAULT_USD_PAYOUT_SPEED,
    USD_PAYOUT_SPEEDS,
    effectiveUsdPayoutSpeed,
    type UsdPayoutSpeed,
} from './usd-payout-speed'
import { useUsdPayoutSpeeds } from './useUsdPayoutSpeeds'
import {
    bankReferenceDestinationFields,
    bankReferenceProblem,
    bankReferenceSpecForRail,
    payoutDefaultReferenceNoteForRail,
    payoutNoteForRail,
} from './bank-reference'

/** The API still works on the first request with this key. */
const IDEMPOTENCY_KEY_IN_PROGRESS = 'IDEMPOTENCY_KEY_IN_PROGRESS'

/** Where a Bridge withdrawal stands, from its OFFRAMP intent. Bridge books it; confirm only adds the hash. */
function offrampOrderState(status: HistoryIntentStatus | undefined): SendOrderState {
    if (status === 'COMPLETED') return 'completed'
    if (status === 'FAILED' || status === 'CANCELLED' || status === 'REFUNDED') return 'closed'
    return 'unbooked'
}

async function readOfframp({ intentId }: PendingChargeSend): Promise<SendOrderRead> {
    if (!intentId) return { state: 'unbooked' }
    const response = await apiFetch(`/history/${encodeURIComponent(intentId)}?kind=OFFRAMP`)
    if (!response.ok) throw new Error(`Failed to read the withdrawal: ${response.status}`)
    const entry = (await response.json()) as { extraData?: { intentStatus?: HistoryIntentStatus } }
    return { state: offrampOrderState(entry.extraData?.intentStatus) }
}

/** Confirms the deposit hash on the transfer. A second confirm of the same transfer answers 409. */
async function confirmDeposit(transferId: string, txHash: Hash) {
    const result = await confirmOfframp(transferId, txHash)
    if (result.error && result.code !== API_ERROR_CODES.TRANSFER_ALREADY_CONFIRMED) throw new Error(result.error)
}

const confirmFoundDeposit = ({ chargeId: transferId }: PendingChargeSend, txHash: Hash) =>
    confirmDeposit(transferId, txHash)

/**
 * Flow hook for the Bridge bank-withdraw review page
 * (/withdraw/[country]/bank): the review → success stepper (named screen ids
 * in the URL), the offramp submission (create → send on-chain → confirm), the
 * capability gates and the KYC modal state. The amount arrives in the URL: what
 * the bank must get, as the user typed it (`?destinationAmount=`, TASK-23054,
 * TASK-26382), whose total comes from a quote, or the total in dollars
 * (`?amount=`, TASK-21664/21665), which any fee comes out of: "Withdraw
 * $<balance>" and old links. The selected account lives in the
 * /withdraw-scoped flow context.
 */
export function useBridgeOfframpFlow() {
    const t = useTranslations('withdraw')
    const tErrors = useTranslations('errors')
    const tUnconfirmed = useTranslations('pix.withdraw')
    const toFriendlyError = useFriendlyError()

    const {
        selectedBankAccount: bankAccount,
        setSelectedBankAccount,
        setRefusedBankAccount,
        selectedMethod,
        setSelectedMethod,
        error,
        setError,
    } = useWithdrawFlow()
    // The provider refused the saved account for good; the review offers to add it again instead of Retry.
    const [isBankAccountNotUsable, setIsBankAccountNotUsable] = useState(false)
    // The amount the user typed that the provider refused: it is refused again, so the review offers no Retry for it.
    const [refusedAmount, setRefusedAmount] = useState<{
        amountId: string
        speed: UsdPayoutSpeed | null
    } | null>(null)
    const [urlAmount, setUrlAmount] = useWithdrawAmount()
    const [destinationAmountParam, setDestinationAmountParam] = useWithdrawDestinationAmount()
    // the URL is editable: "90." or ".5" is read the way the quote API accepts
    // it, and anything else counts as no amount
    const destinationAmount = normalizeBankAmount(destinationAmountParam) ?? ''
    const { user, fetchUser } = useAuth()
    // A saved account named by id (`SAVED_ACCOUNT_PARAM`): the way back from adding money on another
    // page (TASK-25467), where the /withdraw-scoped context is gone. Never the account number.
    const [accountParam, setAccountParam] = useQueryState(SAVED_ACCOUNT_PARAM)
    const urlAccountParam = useSavedAccountParam({ get: () => accountParam })
    const urlAccount = urlAccountParam.status === 'ready' ? urlAccountParam.account : null
    const urlBankAccount = urlAccount && urlAccount.type !== AccountType.MANTECA ? urlAccount : null
    const seededFromUrl = useRef(false)
    useEffect(() => {
        if (seededFromUrl.current || bankAccount || !urlBankAccount) return
        seededFromUrl.current = true
        setSelectedBankAccount(urlBankAccount)
    }, [bankAccount, urlBankAccount, setSelectedBankAccount])
    const { address, sendMoney, spendableBalance: balance } = useWallet()
    const { openTos, showBridgeTos, hideTos } = useTosGuard()
    const queryClient = useQueryClient()
    const router = useRouter()
    // native/capacitor passes the country as ?country= instead of a path segment
    const [countryFromQuery] = useQueryState('country', parseAsString.withDefault(''))
    const [isLoading, setIsLoading] = useState(false)
    // A confirmed deposit unlocks the receipt even if the bank payout is still processing.
    // The editable ?step=success cannot unlock it. Only the OFFRAMP intent proves completion.
    const [hasReceipt, setHasReceipt] = useState(false)
    const [payoutCompleted, setPayoutCompleted] = useState(false)
    const [bankIntentId, setBankIntentId] = useState<string>()
    // A recovery could not confirm the outcome: the confirming screen shows
    // and the withdrawal is never offered again meanwhile.
    const [isPaymentStatusUnknown, setIsPaymentStatusUnknown] = useState(false)
    // The deposit the recovery found: the funds left on-chain, and Bridge has yet to confirm them.
    const [sentTxHash, setSentTxHash] = useState<Hash | null>(null)
    // Pin the deposit amount so editing `?amount=` cannot change the receipt (Chip round 8).
    const [executedAmountUsd, setExecutedAmountUsd] = useState<string | null>(null)
    // What the bank gets for that executed amount, pinned with it for the same reason.
    const [executedPayout, setExecutedPayout] = useState<ReviewPayout | null>(null)
    const params = useParams()
    // read country from path params (web) or query params (native/capacitor)
    const country = (params.country as string) || countryFromQuery
    const [balanceErrorMessage, setBalanceErrorMessage] = useState<string | null>(null)
    // The optional reference the user sends with the payment. Form state only:
    // it has no place in a shared link.
    const [typedReference, setTypedReference] = useState('')

    // USD only (TASK-23054): ACH, same-day ACH or a wire, each at the backend's
    // fee for this amount. The choice is in the URL, so a refresh or a
    // shared link keeps it; a wire that cannot be picked falls back to ACH.
    const [askedSpeed, setAskedSpeed] = useQueryState(
        'speed',
        parseAsStringEnum([...USD_PAYOUT_SPEEDS]).withDefault(DEFAULT_USD_PAYOUT_SPEED)
    )
    const accountRail = bankAccount ? getOfframpConfigFromAccount(bankAccount) : null
    const isUsdPayout = accountRail?.currency === 'usd'
    // Dollars reach the bank 1:1, so the sum typed for it is only priced for its fee. Whole cents: the
    // same string for the quote and create.
    const usdBankSum = isUsdPayout && destinationAmount ? usdAmountInCents(destinationAmount) : null
    const usdTotal = isUsdPayout && !destinationAmount ? usdAmountInCents(urlAmount) : null
    // Until the fees and the account's rails are read, the speeds on screen are
    // not final, so the withdrawal waits rather than go out on the wrong one.
    const {
        options: readSpeedOptions,
        isReady: areSpeedsRead,
        applyFreshFee,
        monthlyAllowance,
        refreshFees,
    } = useUsdPayoutSpeeds({
        enabled: isUsdPayout,
        customerId: user?.user.bridgeCustomerId,
        externalAccountId: bankAccount?.bridgeAccountId,
        sum: usdBankSum ? { bankReceives: usdBankSum } : usdTotal ? { amountUsd: usdTotal } : null,
    })
    // The confirmed withdrawal whose deposit has not left yet (create-attempt.ts): while it is for what
    // the review shows, its request, key, total, speed and fee stand, whatever is read meanwhile.
    const userId = user?.user.userId
    const typedAmountId = amountId(destinationAmount ? { bankReceives: destinationAmount } : { total: urlAmount })
    const [attempt, setAttempt] = useState<CreateAttempt | null>(null)
    const keepAttempt = useCallback(
        (next: CreateAttempt | null) => {
            setAttempt(next)
            keepCreateAttempt(userId, next)
        },
        [userId]
    )
    // a reload after a lost answer: the attempt comes back with everything it was confirmed with
    useEffect(() => {
        setAttempt(readCreateAttempt(userId))
    }, [userId])
    const held = attempt?.accountId === bankAccount?.id && attempt?.amountId === typedAmountId ? attempt : null
    // The attempt ends and the form stays: after a reload its reference is nowhere else.
    const heldReference = held?.reference
    const endAttempt = useCallback(() => {
        if (heldReference !== undefined) setTypedReference(heldReference)
        keepAttempt(null)
    }, [heldReference, keepAttempt])
    useEffect(() => {
        if (!attempt) return
        const id = setTimeout(endAttempt, attempt.startedAt + ATTEMPT_HOLD_MS - Date.now())
        return () => clearTimeout(id)
    }, [attempt, endAttempt])
    // The speed that was sent stands for the same account and amount until the user picks one: a failed
    // fee read leaves only standard ACH, and the next good read would bring back the wire the link asks
    // for, on the screen that waits for the passkey or on the resend.
    const [submitted, setSubmitted] = useState<{
        accountId: string
        amountId: string
        speed: UsdPayoutSpeed
    } | null>(null)
    const [isFeeChange, setIsFeeChange] = useState(false)
    // what the review showed at the tap that opened the terms step
    const tapBeforeTos = useRef<{
        speed: UsdPayoutSpeed | null
        feeUsd: string | null
        debitUsd: string
        /** what the bank gets, with its currency */
        payout: string
    } | null>(null)
    const heldOption = held?.speedOption ?? null
    const speedOptions = heldOption
        ? readSpeedOptions.some((option) => option.speed === heldOption.speed)
            ? readSpeedOptions.map((option) => (option.speed === heldOption.speed ? heldOption : option))
            : [...readSpeedOptions, heldOption]
        : readSpeedOptions
    const keptSpeed =
        heldOption?.speed ??
        (submitted && submitted.accountId === bankAccount?.id && submitted.amountId === typedAmountId
            ? submitted.speed
            : null)
    const speed = isUsdPayout ? effectiveUsdPayoutSpeed(speedOptions, keptSpeed ?? askedSpeed) : null
    const speedOption = speedOptions.find((option) => option.speed === speed)
    const usdQuote = speedOption?.quote ?? null
    const speedFeeUsd = usdQuote?.feeUsd ?? null
    const isSpeedReady = areSpeedsRead || !!heldOption
    // a total the backend did not price may cost a fee that nobody showed: nothing is confirmed
    const isUsdPriced = !isUsdPayout || !!usdQuote
    const reference = held?.reference ?? typedReference
    const setReference = useCallback(
        (next: string) => {
            setTypedReference(next)
            // another reference is another request
            keepAttempt(null)
        },
        [keepAttempt]
    )
    // the rail the transfer is created on: the chosen speed for USD, else the account's own
    const payoutRail = speed ?? accountRail?.paymentRail

    // null when the rail takes no reference — the field then stays hidden
    const referenceSpec = bankReferenceSpecForRail(payoutRail)
    const referenceProblem = referenceSpec ? bankReferenceProblem(reference, referenceSpec) : null
    const payoutNoteKey = payoutNoteForRail(payoutRail)
    const payoutDefaultReferenceNoteKey = payoutDefaultReferenceNoteForRail(payoutRail)
    const { hasPendingTransactions } = usePendingTransactions()

    const stepper = useFlowStepper({
        steps: WITHDRAW_BANK_STEPS,
        guards: bankStepGuards({ executed: hasReceipt }),
    })
    const step = stepper.step

    // The double-send guard (usePendingChargeSend): a lost answer after the
    // deposit left the wallet is read back, never sent to Bridge again
    // (Sentry PEANUT-UI-QH9). One withdrawal per saved account at a time.
    const showRecoveredWithdrawal = useCallback(
        (success: boolean) => {
            if (!success) return
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            setHasReceipt(true)
        },
        [queryClient]
    )
    // The success step's guard reads the proof, so the step follows it, for a
    // live withdrawal and a recovered one alike: moving in the same tick as the
    // proof can meet a render without it and bounce back to the review.
    useEffect(() => {
        if (hasReceipt && step !== 'success') void stepper.goTo('success')
        // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new proof moves the step
    }, [hasReceipt])
    const showRecoveredReview = useCallback(
        (view: 'INITIAL' | 'STATUS') => {
            if (view === 'INITIAL') void stepper.goTo('review')
        },
        [stepper]
    )
    const pendingSend = usePendingChargeSend({
        intent: bankAccount?.bridgeAccountId ? `withdraw-bridge:${bankAccount.bridgeAccountId}` : null,
        walletAddress: address as Hash | undefined,
        readOrder: async (send) => {
            const order = await readOfframp(send)
            return {
                ...order,
                show: () => {
                    setPayoutCompleted(order.state === 'completed')
                    setBankIntentId(send.intentId ?? undefined)
                },
            }
        },
        recordPayment: confirmFoundDeposit,
        canResume: step === 'review',
        setIsSuccess: showRecoveredWithdrawal,
        setTxHash: setSentTxHash,
        setIsPaymentStatusUnknown,
        setCurrentView: showRecoveredReview,
        setError,
    })

    // Bank amount typed in EUR, GBP, MXN or COP (TASK-23054): the USDC that
    // leaves the balance is the quote's, at the provider's current rate, and
    // refreshes with the rate until the user confirms. Create gets both: the
    // bank is paid exactly the amount shown (TASK-26382).
    const accountCurrency = bankAmountCurrency(bankAccount)
    const bankCurrency = destinationAmount ? accountCurrency : null

    // Country-scoped bank-channel withdraw gate. Same rationale as the
    // add-money/[country]/bank page: scope to the rail jurisdiction this page
    // actually withdraws to (PT/DE/… → EU SEPA; US → ACH; etc.) so a stuck
    // PENDING rail in an unrelated jurisdiction can't block this page.
    const { capabilities, gateFor, nextActions } = useCapabilities()
    const bankCountry = useMemo(() => railJurisdictionForBank(getCountryFromPath(country)?.id), [country])
    const countryFromPath = getCountryFromPath(country)

    // The destination's payout minimum is in the account's currency (£3,
    // 50 MXN, 4,000 COP) — the amount step enforces it and the submit
    // re-checks it (Chip round 5: the flat $1 floor bypassed them). A bank
    // amount typed in that currency is compared as typed, so exactly 50 MXN
    // passes (TASK-23054). A USD amount is checked on the quote's payout for
    // it; until that quote loads the submit stays disabled rather than
    // under-enforcing.
    const payoutMinimum = bankPayoutMinimum(accountCurrency)
    const minNeedsRate = !bankCurrency && payoutMinimum > 1
    // The provider refuses a third decimal (TASK-22271), so a longer amount
    // goes out rounded down to the cent, on a USD account too.
    const amountInCents = usdAmountInCents(urlAmount)
    const usdAmount = amountInCents && Number(amountInCents) < Number(urlAmount) ? amountInCents : urlAmount
    // USD typed for an account paid in EUR, GBP, MXN or COP goes out rounded
    // down to the cent, the one figure the quote prices and create sends: the
    // quote gives the bank payout for exactly that USDC, so the review shows
    // the API's figure and never multiplies a rate itself (TASK-25700).
    const usdCents = !bankCurrency && accountCurrency ? amountInCents : null
    // One rate for the amount, the minimum and the bank amount the review
    // shows: the quote. Without an amount to price it is fetched for the rate
    // alone, for every account paid in EUR, GBP, MXN or COP.
    const bankQuote = useBridgeOfframpQuote({
        currency: bankCurrency ?? accountCurrency,
        destinationAmount: bankCurrency ? destinationAmount : undefined,
        sourceAmount: usdCents ?? undefined,
        enabled: step === 'review' && !isLoading && !pendingSend.isPending,
    })
    // what the review shows and create sends: the confirmed quote while an attempt is held
    const quote = held?.quote ?? bankQuote.quote
    const amountToWithdraw =
        held?.request.amount ??
        (bankCurrency ? (quote?.sourceAmount ?? '') : usdBankSum ? (usdQuote?.totalUsd ?? '') : (usdCents ?? usdAmount))
    /** The fee on the review, of a payout in any currency; null while it is not known. */
    const chargedFeeUsd = isUsdPayout ? speedFeeUsd : (quote?.feeUsd ?? null)
    // the refusal was for one speed: when another is on the review (a tap, or the wire no longer
    // covers its fee), that one may still go out, and the old message is not about it
    const refusalIsStale = refusedAmount !== null && refusedAmount.speed !== speed
    // the notice of a changed fee names the fee of what was sent, so another amount or speed ends it
    const feeNoticeIsStale = isFeeChange && keptSpeed !== speed
    useEffect(() => {
        if (!refusalIsStale && !feeNoticeIsStale) return
        setRefusedAmount(null)
        setIsFeeChange(false)
        setError({ showError: false, errorMessage: '' })
    }, [refusalIsStale, feeNoticeIsStale, setError])
    // a quote whose refresh failed stays on screen but is not confirmed
    const isQuoteCurrent = !!held?.quote || (!!bankQuote.quote && !bankQuote.isError)
    // the quote prices the payout on both paths, so only a current one is confirmed
    const isPayoutQuoted = !!bankCurrency || !!usdCents
    const quoteRate = parseFloat(quote?.rate ?? '0')
    const isMinReady = !minNeedsRate || (isQuoteCurrent && quoteRate > 0)
    // What the bank receives, in its currency; undefined when only the $1 floor applies.
    const bankPayoutAmount = bankCurrency
        ? Number(destinationAmount)
        : minNeedsRate
          ? Number(quote?.destinationAmount)
          : undefined
    // What the bank receives, from the same account-type mapping the transfer
    // uses — never from the account's country (TASK-23054: a UK IBAN showed a
    // GBP quote while the transfer paid EUR).
    const payout: ReviewPayout | null = useMemo(() => {
        if (!bankAccount) return null
        const { currency, bankConvertsTo } = getBankPayout(bankAccount)
        // a USD payout converts nothing: what the bank gets is the sum typed, or the total less the fee
        if (!accountCurrency) {
            const amount = usdBankSum ?? usdQuote?.bankReceivesUsd
            return { currency, bankConvertsTo, amount }
        }
        const rate = quote?.rate
        // the bank amount typed, or the API's payout for the USDC typed
        const amount = bankCurrency ? destinationAmount : rate ? quote?.destinationAmount : undefined
        return { currency, bankConvertsTo, rate, amount }
    }, [bankAccount, accountCurrency, bankCurrency, destinationAmount, quote, usdBankSum, usdQuote])
    const payoutId = payout ? `${Number(payout.amount)} ${payout.currency}` : ''
    // the fee can bring the total over the limit that the typed amount met
    const limitsValidation = useLimitsValidation({ flowType: 'offramp', amount: amountToWithdraw, currency: 'USD' })
    const gate = useMemo(() => gateFor('withdraw', { channel: 'bank', country: bankCountry }), [gateFor, bankCountry])
    // bridge re-verification ("we're reviewing your details") modal for the
    // waiting-on-provider gate — keeps the status poll alive + auto-dismisses.
    const pendingModal = useWaitingOnProviderModal(gate)
    // EEA-uplift funnel events (PostHog): started on launch, completed on KYC
    // success. trackCompleted no-ops unless an uplift was started this session.
    const {
        trackStarted: trackUpliftStarted,
        trackCompleted: trackUpliftCompleted,
        reset: resetUpliftFunnel,
    } = useEeaUpliftFunnel('withdraw')

    const sumsubFlow = useMultiPhaseKycFlow({
        // Fire completed at Sumsub approval (verification submitted), not at
        // end-of-flow — so it isn't lost if the user drops during the
        // post-approval ToS / preparing steps.
        onKycApproved: () => trackUpliftCompleted(),
        // Abandoned attempt: clear the pending start so a later unrelated KYC
        // success on this page can't mis-fire eea_uplift_completed.
        onManualClose: resetUpliftFunnel,
    })
    // A ready bank rail can still carry a future-dated Bridge requirement (the
    // gate's `advisory`). The rail works until that date, so the withdrawal never
    // waits on it: inside the heads-up window the review screen shows a notice, and the verification
    // starts from the Home and Accounts task cards (PendingVerificationTasks).
    const bankRequest = capabilities?.features?.bank?.informationRequest
    const advisoryDeadline = headsUpDeadline(
        gate.kind === 'ready'
            ? (gate.advisory?.effectiveDate ??
                  (bankRequest?.state === 'open' ? (bankRequest.deadline ?? undefined) : undefined))
            : undefined
    )
    const [showKycModal, setShowKycModal] = useState(false)
    const [showProvideEmail, setShowProvideEmail] = useState(false)

    // close kyc modal when sumsub sdk opens
    useEffect(() => {
        if (sumsubFlow.showWrapper) setShowKycModal(false)
    }, [sumsubFlow.showWrapper])

    // only bank reaches this page, so the bank-specific flag is the right one here
    const { isBankFromSend: fromSendFlow } = useSendFlowOrigin()

    // validate country is supported for bank withdrawals
    useEffect(() => {
        if (country) {
            const countryInfo = getCountryFromPath(country)
            if (!countryInfo || !hasBridgeBankCorridor(countryInfo.id)) {
                router.replace(`/withdraw${fromSendFlow ? '?method=bank' : ''}`)
            }
        }
    }, [country, router, fromSendFlow])

    const onBack = useSafeBack(fromSendFlow ? '/send' : '/withdraw')

    // Calculate points API call. Once the offramp executed, the estimate keys
    // off the EXECUTED amount — the URL stays editable after completion, and
    // keying off it let ?amount=5000 fetch a false $5,000 points preview onto
    // the success screen (Chip round 9).
    const pointsAmount = executedAmountUsd ?? amountToWithdraw
    const { pointsData } = usePointsCalculation(
        PointsAction.BRIDGE_TRANSFER,
        pointsAmount,
        !!(pointsAmount && bankAccount),
        bankAccount?.id
    )

    useEffect(() => {
        // Prerequisites live in the URL (amount) and the flow context (account).
        // A refresh on the success step loses the context — send the user back
        // to the flow entry rather than rendering a dead screen.
        // The recovery targets keep ?method=bank (land on a bare /withdraw and
        // the step the user is sent back to silently reverts to withdraw copy)
        // AND ?amount= (the URL is the sole durable amount store — dropping it
        // on the context-loss redirect forced a second amount entry, Chip
        // round 10).
        const recovery = new URLSearchParams()
        if (fromSendFlow) recovery.set('method', 'bank')
        if (urlAmount) recovery.set('amount', urlAmount)
        // a dollar account has one dollar field on the amount step, and it reads `amount`
        if (destinationAmount) {
            recovery.set(countryFromPath?.id === 'US' && !urlAmount ? 'amount' : 'destinationAmount', destinationAmount)
        }
        const recoveryQs = recovery.toString()
        const recoveryQuery = recoveryQs ? `?${recoveryQs}` : ''
        if (step === 'success') {
            if (!bankAccount) router.replace(`/withdraw${recoveryQuery}`)
            return
        }
        // a bank amount is not the USDC yet — that arrives with its quote
        const hasAmount = !!urlAmount || !!destinationAmount
        if (!hasAmount) {
            // If no amount, go back to main page
            router.replace(`/withdraw${recoveryQuery}`)
        } else if (!bankAccount) {
            // the account the URL names is still loading, or is about to seed the context
            if (accountParam && (!user || urlAccountParam.status !== 'ready' || urlBankAccount)) return
            // An amount with no destination — send the user to the country's
            // bank form, named in the URL, with the amount still on it
            recovery.set('step', 'form')
            router.replace(withdrawCountryUrl(country, `?${recovery.toString()}`))
        }
    }, [
        bankAccount,
        router,
        urlAmount,
        destinationAmount,
        country,
        countryFromPath?.id,
        step,
        fromSendFlow,
        accountParam,
        user,
        urlAccountParam.status,
        urlBankAccount,
    ])

    const destinationDetails = (account: Account) => {
        // Derive currency + rail from the account's actual type (GB→GBP, IBAN→EUR,
        // US→USD, CLABE→MXN) rather than re-deriving from a country switch whose
        // `default` returned an empty currency/rail. getOfframpConfigFromAccount
        // tolerates both the projected ('gb') and Prisma-shaped ('BANK_GB')
        // strings and keeps this flow consistent with the Claim flow
        // (BankFlowManager). Manteca accounts never reach this Bridge page
        // (separate /withdraw/manteca route), so its throw cannot fire here.
        const { currency, paymentRail } = getOfframpConfigFromAccount(account)
        return {
            currency,
            // a USD account goes out on the speed the user picked
            paymentRail: currency === 'usd' && speed ? speed : paymentRail,
            externalAccountId: account.bridgeAccountId,
        }
    }

    const proceedWithOfframp = async ({ afterTos = false } = {}) => {
        if (gate.kind !== 'ready') {
            // capabilities still loading — silently no-op.
            if (gate.kind === 'loading') return
            // `waiting-on-provider` means bridge is re-reviewing submitted info
            // (e.g. right after an eea uplift) — show the pending modal instead of
            // a dead button, and re-arm the capability poller so we pick up
            // bridge's latest status live and the modal auto-dismisses on clear.
            const remedy = gateRemedy(gate)
            if (remedy === 'wait') {
                pendingModal.open()
                return
            }
            if (remedy === 'information-request' && gate.kind === 'fixable-rejection' && gate.informationRequestId) {
                router.push(informationRequestHref(gate.informationRequestId))
                return
            }
            if (remedy === 'accept-tos') {
                // just accepted, and the account does not show it yet: the same terms again cannot help
                if (afterTos) return
                tapBeforeTos.current = { speed, feeUsd: chargedFeeUsd, debitUsd: amountToWithdraw, payout: payoutId }
                setSubmitted(
                    bankAccount && speed ? { accountId: bankAccount.id, amountId: typedAmountId, speed } : null
                )
                openTos()
            } else if (remedy === 'provide-email') {
                // the KYC modal could only offer support here; the email sheet clears it
                setShowProvideEmail(true)
            } else {
                // urgent (post-cliff) eea uplift lands here as a fixable-rejection —
                // fire the funnel event as this KYC modal opens.
                const upliftTrigger = upliftTriggerFromGate(gate)
                if (upliftTrigger) trackUpliftStarted(upliftTrigger)
                setShowKycModal(true)
            }
            return
        }

        // A USD ?amount= meets a GBP/MXN/COP minimum through the quote rate —
        // the submit is disabled until it loads; reaching here early is a race,
        // not a user error: no-op rather than under-enforce.
        if (!isMinReady) return
        // The ToS step calls this directly, past the disabled button: a quote
        // whose refresh failed is never confirmed.
        if (isPayoutQuoted && !isQuoteCurrent) return

        // the submit is disabled while the reference breaks the rail's limits
        if (referenceProblem) return
        // and while the USD speeds are still loading
        if (!isSpeedReady) return
        // The user confirmed the review from before the terms step: a fee read since then, or a debit
        // that moved with the quote, needs a new tap.
        const tapped = afterTos ? tapBeforeTos.current : null
        const isFeeUnknownNow = chargedFeeUsd === null && !!tapped && tapped.feeUsd !== null
        const isDebitNew = !!tapped && Number(tapped.debitUsd) !== Number(amountToWithdraw)
        if (
            tapped &&
            (isDebitNew ||
                tapped.payout !== payoutId ||
                isFeeUnknownNow ||
                tapped.speed !== speed ||
                Number(tapped.feeUsd) !== Number(chargedFeeUsd))
        ) {
            setIsFeeChange(true)
            // the notice is about the speed on the review now, which can be another one than the tapped
            setSubmitted(bankAccount && speed ? { accountId: bankAccount.id, amountId: typedAmountId, speed } : null)
            setError({ showError: true, errorMessage: t('reviewUpdatedQuote') })
            return
        }

        // a sum for the bank has no total until the backend prices it: the review offers to read the fee again
        if (usdBankSum && !usdQuote) return

        // The amount is a user-editable URL param — revalidate synchronously
        // before anything fires (Chip review, PR #2917): finite, positive, at
        // or above the $1 floor, within the displayed balance, and then at or
        // above the destination's payout minimum in its own currency (round 5 —
        // was a flat $1). The normalized string goes on the wire.
        const amountCheck = validateBankOfframpAmount(amountToWithdraw, balance)
        if (!amountCheck.ok) {
            // the submit button is disabled until the balance loads — reaching
            // here with balanceLoading is a race, not a user error: no-op.
            if (amountCheck.reason === 'balanceLoading') return
            const errorMessage =
                amountCheck.reason === 'insufficientBalance'
                    ? tErrors('notEnoughBalanceAddFunds')
                    : amountCheck.reason === 'belowMinimum'
                      ? t('errors.minimumWithdrawal', { amount: formatBankAmount(BRIDGE_OFFRAMP_MIN_USD, 'USD') })
                      : t('errors.invalidAmount')
            setError({ showError: true, errorMessage })
            return
        }
        if (
            accountCurrency &&
            bankPayoutAmount !== undefined &&
            !meetsBankPayoutMinimum(bankPayoutAmount, accountCurrency)
        ) {
            setError({
                showError: true,
                errorMessage: t('errors.minimumWithdrawal', {
                    amount: formatBankAmount(payoutMinimum, accountCurrency),
                }),
            })
            return
        }
        if (speedOption?.block === 'belowMinimum') {
            setError({
                showError: true,
                errorMessage: t('errors.minimumWithdrawal', {
                    // a sum for the bank meets the provider's own minimum, a total the fee on top of it
                    amount: formatBankAmount(
                        usdBankSum ? BRIDGE_OFFRAMP_MIN_USD : Number(speedOption.minimumUsd),
                        'USD'
                    ),
                }),
            })
            return
        }
        if (!isUsdPriced || limitsValidation.isBlocking) return
        // the cent figure the quote priced, as typed there: one string for the quote and create
        const amountUsd = usdCents ?? amountCheck.normalized

        if (!bankAccount || !user?.user.bridgeCustomerId || !address) {
            setError({ showError: true, errorMessage: t('errors.userDetailsMissing') })
            return
        }

        if (!bankAccount.bridgeAccountId) {
            setError({ showError: true, errorMessage: t('errors.bankAccountMissing') })
            return
        }

        // A withdrawal to this account may still land, or a tap in this tick
        // started one: nothing more goes out until it is final.
        if (!pendingSend.claim()) return
        setIsLoading(true)
        setError({ showError: false, errorMessage: '' })
        setIsFeeChange(false)
        setSubmitted(speed ? { accountId: bankAccount.id, amountId: typedAmountId, speed } : null)

        posthog.capture(ANALYTICS_EVENTS.WITHDRAW_CONFIRMED, {
            amount_usd: amountUsd,
            method_type: 'bridge',
            country,
        })

        // Set alongside every pre-throw setError below: those messages are already
        // the right copy (backend-authored, or the confirm-pending notice), and the
        // catch must not overwrite them with the generic mapper output.
        let errorAlreadyDisplayed = false
        // The next Confirm sends this same request until the API refuses it or its deposit may have left.
        let isAttemptKept = true
        const dropAttempt = () => {
            isAttemptKept = false
            endAttempt()
        }

        try {
            // Step 1: create the transfer to get deposit instructions
            const destination = destinationDetails(bankAccount)
            if (!destination.externalAccountId) {
                throw new Error('External account ID is missing.')
            }

            // What the bank must get, exactly as the review shows it. A dollar total has none: the fee comes out of it.
            const bankReceives = usdBankSum ?? quote?.destinationAmount
            const quotedFeeUsd = isUsdPayout ? usdQuote?.feeUsd : quote?.feeUsd
            const request = held?.request ?? {
                // note: for bank withdrawals, minimum $1 is required
                // reference: https://apidocs.bridge.xyz/docs/transaction-costs
                amount: amountUsd,
                ...(bankReceives && { bankReceives }),
                // the fee is the backend's to set; this is the one the review shows, for it to check
                ...(quotedFeeUsd !== undefined && { quotedFeeUsd }),
                onBehalfOf: user.user.bridgeCustomerId,
                source: {
                    currency: PEANUT_WALLET_TOKEN_SYMBOL.toLowerCase(),
                    paymentRail: getBridgeChainName(PEANUT_WALLET_CHAIN.id.toString()) ?? 'arbitrum', // source blockchain, bridge expects this to be arbitrum not arbitrum one
                    fromAddress: address,
                },
                destination: {
                    ...destination,
                    externalAccountId: destination.externalAccountId,
                    ...bankReferenceDestinationFields(destination.paymentRail, reference),
                },
                idempotencyKey: newSubmissionKey(),
            }
            if (!held) {
                keepAttempt({
                    accountId: bankAccount.id,
                    amountId: typedAmountId,
                    startedAt: Date.now(),
                    request,
                    reference,
                    ...(speedOption && { speedOption }),
                    ...(accountCurrency && quote && { quote }),
                })
            }
            const { data, error, code, status, staleFee } = await createOfframp(request)

            if (error) {
                // No status, or any 5xx: the answer was lost, or the provider's was, so a transfer may exist. The
                // same key is safe either way: the API frees it when a create fails, and the provider knows it.
                const mayExist = status === undefined || status >= 500 || code === IDEMPOTENCY_KEY_IN_PROGRESS
                if (!mayExist) dropAttempt()
                const isRateStale = code === API_ERROR_CODES.RATE_QUOTE_STALE
                const notUsable = code === API_ERROR_CODES.BANK_ACCOUNT_NOT_USABLE
                const detailsRefused = code === API_ERROR_CODES.BANK_PAYOUT_ACCOUNT_REFUSED
                if (notUsable || detailsRefused) {
                    setIsBankAccountNotUsable(true)
                    setRefusedBankAccount(bankAccount)
                }
                if (staleFee && speed) applyFreshFee(speed, staleFee)
                // the review waits here for the price that it asks to confirm again
                if (isRateStale) await bankQuote.refetch()
                setIsFeeChange(!!staleFee || isRateStale)
                // the API switched the account off: refetch so the saved list drops it
                if (notUsable) void fetchUser()
                if (code === API_ERROR_CODES.BANK_PAYOUT_AMOUNT_REFUSED)
                    setRefusedAmount({ amountId: typedAmountId, speed })
                const payoutError = bankPayoutCreateError({ error, code, status })
                setError({
                    showError: true,
                    errorMessage:
                        staleFee || isRateStale
                            ? t('reviewUpdatedQuote')
                            : payoutError
                              ? toFriendlyError(payoutError)
                              : // the API's text for these two names an idempotency key
                                code?.startsWith('IDEMPOTENCY_KEY_')
                                ? tUnconfirmed('unconfirmed')
                                : error,
                })
                errorAlreadyDisplayed = true
                throw new Error(error)
            }

            if (!data?.depositInstructions?.toAddress || !data.transferId) {
                setError({ showError: true, errorMessage: t('errors.depositAddressFailed') })
                errorAlreadyDisplayed = true
                throw new Error('Failed to get deposit address from the backend.')
            }

            // Step 2: prepare and send the transaction from peanut wallet to the deposit address
            pendingSend.begin(data.transferId, data.intentId)
            const { receipt, userOpHash, txHash } = await sendMoney(
                data.depositInstructions.toAddress as `0x${string}`,
                request.amount,
                // Card-balance funding links to this offramp, so Activity shows one withdrawal
                {
                    kind: 'FIAT_OFFRAMP',
                    fundsIntentId: data.intentId,
                    onBroadcast: (broadcast) => {
                        // out of storage now; the review keeps its numbers until this run ends
                        isAttemptKept = false
                        keepCreateAttempt(userId, null)
                        pendingSend.onBroadcast(broadcast)
                    },
                }
            )

            // sent, also where no broadcast was reported: this request is used up
            isAttemptKept = false
            keepCreateAttempt(userId, null)

            if (receipt !== null && isTxReverted(receipt)) {
                throw new Error('Transaction reverted by the network.')
            }

            // Step 3: Confirm the transfer with the backend to make it visible in history.
            // Prefer the on-chain tx hash; fall back to the collateral withdraw tx hash
            // (collateral-only path) BEFORE the userOp hash. confirmOfframp expects a real
            // 32-byte tx hash — userOpHash is an account-abstraction bundler hash, not a
            // chain tx hash, and the BE rejects it.
            const { hash: txIdentifier, source: txHashSource } = resolveSettledTxHash(
                { receipt, txHash, userOpHash },
                'withdraw-bank'
            )
            // the send resolved, so it left this device: the deposit may have moved
            if (!txIdentifier)
                throw markSpendMayHaveBroadcast(new Error('No transaction identifier returned from sendMoney'))

            // The deposit left the wallet. From here on any failure (a confirm
            // timeout included) goes to recovery, which confirms the same hash
            // again — re-running this handler would send a second deposit.
            if (txHashSource !== 'userOpHash') pendingSend.markSent(txIdentifier as Hash)
            else pendingSend.markPostSend()
            await confirmDeposit(data.transferId, txIdentifier as Hash)
            pendingSend.clear()

            // Invalidate the transactions query so the Activity widget shows
            // the pending OFFRAMP entry immediately, instead of waiting up to
            // 30s tanstack staleTime + Bridge polling cadence.
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })

            // Confirm attaches the deposit hash. The bank payout can still be processing.
            setPayoutCompleted(false)
            setBankIntentId(data.intentId ?? undefined)
            setHasReceipt(true)
            setExecutedAmountUsd(amountUsd)
            setExecutedPayout(payout)
            posthog.capture(ANALYTICS_EVENTS.WITHDRAW_COMPLETED, {
                amount_usd: amountUsd,
                method_type: 'bridge',
                country,
            })
        } catch (e) {
            // Card re-approval dismissed, or the screen left, before the
            // on-chain leg was prepared or signed. The offramp transfer row
            // exists but no funds moved, so this is control flow, not a failed
            // withdrawal: the user can run it again from the same screen.
            if (e instanceof SpendRecoveryAbortedError) {
                pendingSend.clear()
                return
            }
            // After the deposit left the wallet, any failure may hide money
            // that moved: recovery answers it, and the withdrawal stays off.
            if (pendingSend.mayHaveSent(e)) {
                setExecutedAmountUsd(amountUsd)
                setExecutedPayout(payout)
                await pendingSend.recover()
                return
            }
            pendingSend.clear()
            // the next one is a new withdrawal, at the fee of now
            if (isUsdPayout && !isAttemptKept) refreshFees()

            const error = toFriendlyError(e)
            posthog.capture(ANALYTICS_EVENTS.WITHDRAW_FAILED, {
                method_type: 'bridge',
                error_message: error,
            })
            if (!errorAlreadyDisplayed) {
                setError({ showError: true, errorMessage: error })
            }
        } finally {
            if (!isAttemptKept) setAttempt(null)
            pendingSend.release()
            setIsLoading(false)
        }
    }

    // A fresh closure every render, on purpose (Chip review round 4): a
    // useCallback here froze the FIRST render's proceedWithOfframp — its
    // captured `gate`/`balance` never updated (the deps are all stable for
    // the page's lifetime), so a click after capabilities resolved ran the
    // stale `gate.kind === 'loading'` no-op forever. Nothing needs a stable
    // identity: this is a button onClick, not an effect dep.
    const handleCreateAndInitiateOfframp = () => void proceedWithOfframp()
    const resumeAfterTos = () => void proceedWithOfframp({ afterTos: true })

    useEffect(() => {
        fetchUser()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Balance validation
    useEffect(() => {
        // Skip balance check if transaction is pending
        // isLoading covers the gap between sendMoney completing and confirmOfframp completing
        if (hasPendingTransactions || isLoading) {
            return
        }

        if (!amountToWithdraw || amountToWithdraw === '0' || isNaN(Number(amountToWithdraw)) || balance === undefined) {
            setBalanceErrorMessage(null)
            return
        }

        // gate on the displayed total; an in-transit shortfall passes here and
        // fails late with the settling message at execution.
        setBalanceErrorMessage(
            isAmountWithinBalance(amountToWithdraw, balance) ? null : tErrors('notEnoughBalanceAddFunds')
        )
    }, [amountToWithdraw, balance, hasPendingTransactions, isLoading, tErrors])

    return {
        step,
        stepper,
        // the account the URL names could not be read: the live profile failed, so it is not "gone"
        savedAccountReadFailed: !!accountParam && !bankAccount && urlAccountParam.status === 'failed',
        // submit stays disabled until the spendable balance has loaded — an
        // unloaded balance must not be treated as headroom (Chip round 3) —
        // and, for GB/MX, until the FX rate behind the rail minimum has
        // loaded (Chip round 5)
        // and while a withdrawal to this account may still land
        isSubmitReady:
            balance !== undefined &&
            isMinReady &&
            (!isPayoutQuoted || isQuoteCurrent) &&
            isSpeedReady &&
            isUsdPriced &&
            !limitsValidation.isBlocking &&
            !pendingSend.isPending,
        limitsValidation,
        payoutCompleted,
        bankIntentId,
        // The receipt shows the confirmed deposit amount, even before the bank payout completes.
        executedAmountUsd,
        executedPayout,
        amountToWithdraw,
        // the balance the gate and the submit check read (displayed total); the balance offer reads it too
        spendableBalance: balance,
        // the sum typed for a dollar account fits the balance; the total with the fee does not
        isOnlyFeeShort: !!balanceErrorMessage && !!usdBankSum && isAmountWithinBalance(usdBankSum, balance),
        // "Withdraw $<balance>" on a short balance (TASK-25467): a USD total in place of the amount asked
        setAmountUsd: (usd: string) => {
            void setUrlAmount(usd)
            void setDestinationAmountParam(null)
        },
        payout,
        // a small payout in another currency pays a flat fee on top of its price (usd-payout-fee.ts in the API)
        convertedFeeUsd: accountCurrency && Number(quote?.feeUsd) > 0 ? quote!.feeUsd! : null,
        isRateLoading: !!accountCurrency && !quote && bankQuote.isFetching,
        // a quote that failed: the review offers a retry, and the confirm waits for a current one
        retryQuote:
            accountCurrency && bankQuote.isError && !held?.quote
                ? () => void bankQuote.refetch()
                : isUsdPayout && areSpeedsRead && !usdQuote
                  ? refreshFees
                  : undefined,
        // bank amount typed in its currency (TASK-23054): null on the USD path
        bankAmount: bankCurrency
            ? {
                  currency: bankCurrency,
                  destinationAmount,
                  quote,
                  quoteFailed: bankQuote.isError,
                  refetchQuote: bankQuote.refetch,
              }
            : null,
        bankAccount,
        country,
        countryFromPath,
        fromSendFlow,
        user,
        // the notice names the fee on screen now: a later read can change it again
        error:
            isFeeChange && error.showError && speedFeeUsd !== null
                ? {
                      ...error,
                      errorMessage: t('bank.feeChanged', { fee: formatBankAmount(Number(speedFeeUsd), 'USD') }),
                  }
                : error,
        isLoading: isLoading || pendingSend.isRecovering,
        isPaymentStatusUnknown,
        sentTxHash,
        balanceErrorMessage,
        reference,
        setReference,
        referenceSpec,
        payoutNoteKey,
        payoutDefaultReferenceNoteKey,
        referenceProblem,
        isFeeChange,
        // USD speed choice: null for any other currency
        usdSpeed: isUsdPayout
            ? {
                  options: speedOptions,
                  selected: speed ?? DEFAULT_USD_PAYOUT_SPEED,
                  onSelect: (next: (typeof USD_PAYOUT_SPEEDS)[number]) => {
                      setSubmitted(null)
                      endAttempt()
                      void setAskedSpeed(next)
                  },
                  quote: usdQuote,
                  isFeeLoading: !isSpeedReady,
                  hasPayoutFee: !!speedOption?.hasPayoutFee,
                  // read after the held fee, so the two can disagree
                  monthlyAllowance: heldOption && speedOption === heldOption ? null : monthlyAllowance,
              }
            : null,
        pointsData,
        onBack,
        handleCreateAndInitiateOfframp,
        resumeAfterTos,
        // Set while the refused amount stands. The error stays up until the amount step reads the amount again:
        // cleared here, it would put Withdraw under a second tap.
        onChangeAmount:
            error.showError && refusedAmount?.amountId === typedAmountId
                ? () => {
                      // a reload keeps the account (it is in the URL) and loses the method, which the amount step needs
                      if (!selectedMethod) setSelectedMethod({ type: 'bridge', countryPath: country, title: 'To Bank' })
                      // Never back to the earlier amount step: "Withdraw $<balance>" changes the amount and its
                      // currency on the review alone, so that entry can hold another amount than the refused one.
                      router.replace(
                          withdrawAmountStepUrl({
                              method: fromSendFlow ? 'bank' : null,
                              // the amount step of a dollar account has one dollar field
                              amount: isUsdPayout ? destinationAmount || urlAmount : urlAmount,
                              destinationAmount: isUsdPayout ? null : destinationAmount,
                              amountCurrency: accountCurrency && urlAmount && !destinationAmount ? 'usd' : null,
                              isTotal: isUsdPayout && !destinationAmount,
                          })
                      )
                  }
                : undefined,
        // Clearing the account sends the review back to this country's bank
        // form with the amount kept (see the redirect effect above).
        onAddBankAccountAgain: isBankAccountNotUsable
            ? () => {
                  setIsBankAccountNotUsable(false)
                  setError({ showError: false, errorMessage: '' })
                  setSelectedBankAccount(null)
                  // the refused account the URL names must not hold the recovery redirect back
                  void setAccountParam(null)
              }
            : undefined,
        // gate + modal surface
        gate,
        capabilities,
        nextActions,
        sumsubFlow,
        showKycModal,
        setShowKycModal,
        showProvideEmail,
        setShowProvideEmail,
        resetUpliftFunnel,
        showBridgeTos,
        hideTos,
        advisoryDeadline,
        pendingModal,
    }
}
