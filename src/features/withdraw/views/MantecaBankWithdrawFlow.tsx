'use client'
import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import { useSendFlowOrigin } from '@/hooks/useSendFlowOrigin'

import { API_ERROR_CODES, wireErrorCode } from '@/services/api-error'
import { MantecaAccountUnavailable } from '@/components/Common/MantecaAccountUnavailable'

import {
    isSpendRecoveryOutcome,
    SpendRecoveryAbortedError,
    SpendRecoveryQuoteReviewError,
    submitSignedSpend,
} from '@/hooks/wallet/signSpendRetry'
import { describeSignedUserOp, markSpendMayHaveBroadcast, type SpendBroadcast } from '@/hooks/wallet/spendBroadcast'
import { usePendingChargeSend } from '@/features/payments/shared/hooks/usePendingChargeSend'
import {
    forgetLegacyMantecaWithdrawMarkers,
    heldMantecaWithdrawIntent,
    mantecaWithdrawAccountId,
    mantecaWithdrawIntent,
    subscribePendingChargeSend,
    type PendingChargeSend,
    type SendOrderRead,
} from '@/features/payments/shared/utils/pending-charge-send'
import { PaymentConfirmingView } from '@/features/payments/shared/components/PaymentConfirmingView'
import Badge, { STATUS_LABEL_KEYS } from '@/components/Global/Badges/Badge'
import { rainApi } from '@/services/rain'
import { serverFetch } from '@/utils/api-fetch'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import AvatarWithBadge from '@/components/Profile/AvatarWithBadge'
import { getFlagUrl } from '@/constants/countryCurrencyMapping'
import { Field } from '@/components/0_Bruddle/Field'
import { Callout } from '@/components/0_Bruddle/Callout'
import CooldownErrorText from '@/components/Global/RainCooldown/CooldownErrorText'
import { useWallet } from '@/hooks/wallet/useWallet'
import { useSignSpendBundle, type SignedSpendArtifact } from '@/hooks/wallet/useSignSpendBundle'
import { useSmartSpendPreparation } from '@/hooks/wallet/useSmartSpendPreparation'
import { useRainControllerRepair } from '@/hooks/wallet/useRainControllerRepair'
import { useSignedSpendRecovery } from '@/hooks/wallet/useSignedSpendRecovery'
import { useStaleSessionGuard } from '@/hooks/wallet/useStaleSessionGuard'
import { SessionKeyGrantRequiredError } from '@/hooks/wallet/spendPreflight'
import { friendlyError, type FriendlyErrorCode } from '@/utils/friendly-error.utils'
import { isCeremonyTimeoutError } from '@/utils/webauthn.utils'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import { resolveOfframpSpendRecipient } from '@/utils/manteca.utils'
import { rainCentsToUsdcUnits, isAmountWithinBalance, parseUsdAmountToUnits } from '@/utils/balance.utils'
import { useRainCardOverview } from '@/hooks/useRainCardOverview'
import { useState, useMemo, useContext, useEffect, useCallback, useId, useRef, useSyncExternalStore } from 'react'
import { sleepUnlessCancelled } from '@/utils/cancellable-wait'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/authContext'
import { AccountType } from '@/interfaces/interfaces'
import { useReturnTo, useSafeBack } from '@/hooks/useSafeBack'
import { WITHDRAW_BACK_FALLBACK_URL } from '@/features/withdraw/routes'
import { SAVED_ACCOUNT_PARAM, useSavedAccountParam } from '@/features/withdraw/useSavedAccountParam'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import NavHeader from '@/components/Global/NavHeader'
import { Icon } from '@/components/Global/Icons/Icon'
import Loading from '@/components/Global/Loading'
import RateGateScreen from '@/components/Global/RateUnavailable/RateGateScreen'
import { mantecaApi, type WithdrawInitRequest, type WithdrawPriceLock } from '@/services/manteca'
import { isLockExpired, receiveLock, type ReceivedLock } from '@/utils/price-lock.utils'
import { useCurrency } from '@/hooks/useCurrency'
import { loadingStateContext } from '@/context/loadingStates.context'
import { countryData } from '@/components/AddMoney/consts'
import { formatBankAmount, formatFiatRate } from '@/utils/currency'
import { formatCurrency } from '@/utils/general.utils'
import { qrPaymentDisplayStatus } from '@/utils/qr-payment.utils'
import { validateCbuCvuAlias } from '@/utils/withdraw.utils'
import ValidatedInput from '@/components/Global/ValidatedInput'
import AmountInput from '@/components/Global/AmountInput'
import { formatUnits, isAddress, parseUnits, type Address } from 'viem'
import { PaymentInfoRow } from '@/components/Payment/PaymentInfoRow'
import { useModalsContext } from '@/context/ModalsContext'
import BaseSelect from '@/components/0_Bruddle/BaseSelect'
import { SoundPlayer } from '@/components/Global/SoundPlayer'
import { SuccessHaptic } from '@/components/Global/SuccessHaptic'
import { useQueryClient } from '@tanstack/react-query'
import { captureNetworkTriagedFailure, isNetworkLayerFailure } from '@/utils/network-triage'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { useCapabilities } from '@/hooks/useCapabilities'
import { deriveProviderRejection } from '@/utils/provider-rejection.utils'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { InitiateKycModal } from '@/components/Kyc/InitiateKycModal'
import { usePendingTransactions } from '@/hooks/wallet/usePendingTransactions'
import { PointsAction } from '@/services/services.types'
import { usePointsConfetti } from '@/hooks/usePointsConfetti'
import { usePointsCalculation } from '@/hooks/usePointsCalculation'
import PointsCard from '@/components/Common/PointsCard'
import {
    MANTECA_COUNTRIES_CONFIG,
    MantecaAccountType,
    isMantecaSupportedCountryCode,
    type MantecaBankCode,
} from '@/constants/manteca.consts'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { TRANSACTIONS } from '@/constants/query.consts'
import { useLimitsValidation, type LimitCheckAmount } from '@/features/limits/hooks/useLimitsValidation'
import { useMantecaLimitIncrease } from '@/hooks/useMantecaLimitIncrease'
import { useVerificationDrawer } from '@/features/verification/verificationDrawerParams'
import { MIN_MANTECA_WITHDRAW_AMOUNT } from '@/constants/payment.consts'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import LimitsWarningCard from '@/features/limits/components/LimitsWarningCard'
import OverLimitButton from '@/features/limits/components/OverLimitButton'
import { getLimitsWarningCardProps, isBrUserEligibleForLimitIncrease, overLimitAction } from '@/features/limits/utils'
import { isPeriodLimitConstraint } from '@/features/limits/providerLimits'
import { useSumsubActionFlow } from '@/hooks/useSumsubActionFlow'
import { initiateIncreaseLimits } from '@/app/actions/increase-limits'
import { SumsubKycWrapper } from '@/components/Kyc/SumsubKycWrapper'
import { useLimits } from '@/hooks/useLimits'
import { useVerification } from '@/hooks/useVerification'
import { useFlowStepper } from '@/hooks/useFlowStepper'
import { useWithdrawAmount } from '@/features/withdraw/useWithdrawAmount'
import { shouldShowAmountError } from '@/features/limits/amount-error-gating'
import { useAmountErrorScroll } from '@/features/withdraw/useAmountErrorScroll'
import { useMantecaAmountSeed } from '@/features/withdraw/useMantecaAmountSeed'
import {
    lockedUsdDisplayAmount,
    mantecaWithdrawInitRequest,
    sameWithdrawInitRequest,
} from '@/features/withdraw/manteca-withdraw-amount'
import {
    classifyMantecaHistoryEntries,
    isAmbiguousMantecaSubmitResult,
    refusedAfterFundingMessage,
    resolveMantecaReadDestination,
    type BookedMantecaWithdrawal,
} from '@/features/withdraw/manteca-withdraw-recovery'
import { parseHistoryPage } from '@/services/history-response'
import {
    forgetUnsavedWithdrawDestination,
    recallUnsavedWithdrawDestination,
    rememberUnsavedWithdrawDestination,
} from '@/features/withdraw/manteca-unsaved-destination'
import { WITHDRAW_MANTECA_STEPS } from '@/features/withdraw/types'
import { mantecaStepGuards, type MantecaOutcome } from '@/features/withdraw/step-guards'
import { useLocale, useTranslations } from 'next-intl'
import { loadingStateKey } from '@/i18n/app/loading-states'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { KycControlFlowProvider } from '@/features/paperwork-verification/analytics'
import { RateHelpTrigger } from '@/features/rates-fees/RateInfoDrawer'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { estimatedTargetUsd } from '@/features/add-money/drawer/addMoneyDrawerPlan'
import { WithdrawAddMoneyActions } from '@/features/withdraw/components/WithdrawAddMoneyActions'
import { spendableBalanceOffer } from '@/features/withdraw/amount-validation'

/**
 * Passkey failures whose copy tells the user to try again. They end the signature, before
 * anything is ordered or sent, so Withdraw stays enabled for the next try. A failure after the
 * submit never carries these codes: it goes to recovery (MantecaWithdrawRecovery.tla).
 */
const RETRYABLE_PASSKEY_CODES: ReadonlySet<string> = new Set<FriendlyErrorCode>([
    'passkeyNotCompleted',
    'passkeyVerificationIncomplete',
    'passkeyAssociationUnavailable',
    'passkeyDeviceLocked',
    'passkeyBiometryRequired',
    'passkeySettling',
    'passkeyStillOpen',
])

/** The order a signed withdrawal pays: the card preparation when it has one, else the price lock. */
const withdrawalOrderId = (artifact: SignedSpendArtifact, priceLockCode: string) =>
    artifact.strategy === 'collateral-only'
        ? artifact.rainWithdrawal.preparationId
        : artifact.strategy === 'mixed'
          ? artifact.rainPreparationId
          : priceLockCode

/** What a price lock moves, for the limits check: its USDC is what leaves, not a conversion of the bank amount. */
const lockedAmounts = (lock: WithdrawPriceLock): LimitCheckAmount => ({
    amount: lock.usdAmount,
    localAmount: lock.fiatAmount,
    exchangeRate: parseFloat(lock.price),
    isUsdExact: true,
})

/** What leaves this device with a signed withdrawal, so recovery can look it up. */
function withdrawalBroadcast(artifact: SignedSpendArtifact): SpendBroadcast {
    // the backend submits a card-balance withdrawal itself
    if (artifact.strategy === 'collateral-only') return { via: 'backend' }
    const { signedUserOp, chainId, entryPointAddress } = artifact.signedUserOp
    // the wallet signs EntryPoint 0.7 ops (USER_OP_ENTRY_POINT)
    const account = {
        address: signedUserOp.sender,
        entryPoint: { address: entryPointAddress, version: '0.7' as const },
    }
    return {
        via: 'wallet',
        userOp: describeSignedUserOp(account, Number(chainId), signedUserOp, signedUserOp.signature),
    }
}

async function readBookedWithdrawal(
    send: PendingChargeSend,
    destination: string | null,
    showBooked: (booked: BookedMantecaWithdrawal) => void
): Promise<SendOrderRead> {
    if (destination === null && !send.txHash) return { state: 'settling' }
    const query = new URLSearchParams({ from: new Date(send.startedAt).toISOString(), limit: '100' })
    const response = await serverFetch(`/users/history?${query.toString()}`, { method: 'GET', cache: 'no-store' })
    if (!response.ok) throw new Error(`Failed to read the withdrawal: ${response.status}`)
    // a body that is not a history page throws like a failed read, so the send stays held (PEANUT-UI-V2T);
    // it threw before too, on `entries`, which keeps MantecaWithdrawRecovery.tla's ownHistory = "none"
    const page = parseHistoryPage(await response.json())
    if (!page) throw new Error('The withdrawal read has the wrong shape.')
    return classifyMantecaHistoryEntries(page.entries, destination, showBooked, send.txHash)
}

/**
 * Where a withdrawal whose answer was lost stands. The backend submits it
 * before it creates the Manteca order, so the chain (the user op, read by the
 * recovery) or the card preparation says whether money moved, and the booked
 * order says whether it completed. A closed order alone never says that nothing
 * moved: Manteca can refuse it after the money arrived. The hold then ends with
 * the refund of that transfer.
 */
async function readWithdrawal(
    send: PendingChargeSend,
    destination: string | null,
    showBooked: (booked: BookedMantecaWithdrawal) => void
): Promise<SendOrderRead> {
    const booked = await readBookedWithdrawal(send, destination, showBooked)
    if (!send.backendBroadcast || booked.state === 'completed' || booked.state === 'returned') return booked
    const preparation = await rainApi.getWithdrawalStatus(send.chargeId)
    if (preparation.state === 'failed' || preparation.state === 'cancelled') return { state: 'closed' }
    return preparation.state === 'completed' && preparation.txHash
        ? { state: booked.state, txHash: preparation.txHash as `0x${string}` }
        : { state: 'settling' }
}

export default function MantecaBankWithdrawFlow({ searchParams }: { searchParams: Pick<URLSearchParams, 'get'> }) {
    const t = useTranslations('withdraw')
    const locale = useLocale()
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')
    const tLoading = useTranslations('loadingStates')
    const tErrors = useTranslations('errors')
    const toFriendlyError = useFriendlyError()
    const flowId = useId() // Unique ID per flow instance to prevent cache collisions
    const [currencyAmount, setCurrencyAmount] = useState<string | undefined>(undefined)
    const [usdAmount, setUsdAmount] = useState<string | undefined>(undefined)
    // The amount field can toggle to USD; the review and success lead with the currency typed.
    const [isAmountTypedInUsd, setIsAmountTypedInUsd] = useState(false)
    // The currency the user last entered the amount in: the lock prices that
    // amount exactly (TASK-23997). A ?amount= hand-off and a balance fill are
    // USD; toggling the field's display does not change it.
    const [amountEnteredIn, setAmountEnteredIn] = useState<'local' | 'usd'>('local')
    const [balanceErrorMessage, setBalanceErrorMessage] = useState<string | null>(null)
    // USD amount handed over by the shared /withdraw amount step (TASK-21664)
    const [urlAmount] = useWithdrawAmount()
    const { user, isUserLive } = useAuth()
    // a saved account arrives by id (`SAVED_ACCOUNT_PARAM`); its CBU or alias never rides in the URL
    // the page waits for the live profile before it mounts this flow
    const savedAccountParam = useSavedAccountParam(searchParams)
    const paramAddress = savedAccountParam.status === 'ready' ? (savedAccountParam.account?.identifier ?? null) : null
    const isSavedAccount = !!paramAddress && validateCbuCvuAlias(paramAddress).valid
    const [destinationConfirmed, setDestinationConfirmed] = useState(isSavedAccount)
    const [destinationAddress, setDestinationAddress] = useState<string>(paramAddress ?? '')
    const [selectedBank, setSelectedBank] = useState<MantecaBankCode | null>(null)
    const [accountType, setAccountType] = useState<MantecaAccountType | null>(null)
    // client-side destination/bank-details validation renders as the field's
    // own error under the inputs; errorMessage keeps flow failures (rate lock,
    // provider, signing) in the Callout
    const [fieldError, setFieldError] = useState<string | null>(null)
    const [errorMessage, setErrorMessageRaw] = useState<string | null>(null)
    // Companion code for `errorMessage` so the retry-vs-block gate compares a
    // stable identifier, never the localized string. Every set clears it unless
    // a code is passed explicitly.
    const [errorCode, setErrorCode] = useState<string | null>(null)
    const setErrorMessage = useCallback((message: string | null, errCode: string | null = null) => {
        setErrorMessageRaw(message)
        setErrorCode(errCode)
    }, [])
    const [isDestinationAddressValid, setIsDestinationAddressValid] = useState(false)
    const [isDestinationAddressChanging, setIsDestinationAddressChanging] = useState(false)
    // price lock state - holds the locked price from /withdraw/init
    const [priceLock, setPriceLock] = useState<ReceivedLock<WithdrawPriceLock> | null>(null)
    // The request that minted `priceLock`. A re-quote sends it again, so the
    // new lock prices the same amount in the same currency.
    const [withdrawInitRequest, setWithdrawInitRequest] = useState<WithdrawInitRequest | null>(null)
    // A lock that needed more USDC than the balance, and the request that
    // minted it. The lock itself is dropped; the amount step says why while
    // the screen would send the same request again.
    const [unaffordableQuote, setUnaffordableQuote] = useState<{
        request: WithdrawInitRequest
        usdAmount: string
    } | null>(null)
    // A lock over the user's limits, and the request that minted it: the locked
    // rate can take an amount over a cap that it fits at the indicative rate.
    // Dropped and explained on the amount step the same way.
    const [overLimitQuote, setOverLimitQuote] = useState<{
        request: WithdrawInitRequest
        lock: ReceivedLock<WithdrawPriceLock>
    } | null>(null)
    // An expired quote says nothing about today's rate, so the same amount may ask for a new one.
    useEffect(() => {
        const deadline = overLimitQuote?.lock.deadline
        if (deadline === undefined) return
        const timer = setTimeout(() => setOverLimitQuote(null), Math.max(0, deadline - Date.now()))
        return () => clearTimeout(timer)
    }, [overLimitQuote])
    // Neutral notice shown on review after a controller-rotation re-quote.
    const [quoteUpdatedNotice, setQuoteUpdatedNotice] = useState<string | null>(null)
    /** The replacement quote could not be minted: the review control retries the
     *  QUOTE only — it can never sign or submit against the dead lock. */
    const [requoteFailed, setRequoteFailed] = useState(false)
    const quoteRecoveryCancelledRef = useRef(false)
    const quoteRecoveryInFlightRef = useRef(false)
    useEffect(
        () => () => {
            quoteRecoveryCancelledRef.current = true
        },
        []
    )
    const [isLockingPrice, setIsLockingPrice] = useState(false)
    // Execution proof for the terminal steps: set only by the withdrawal
    // submission. A hand-edited ?step=success (or =failure) with no completed
    // operation falls back to a working step (Chip review, PR #2917).
    const [outcome, setOutcome] = useState<MantecaOutcome>(null)
    const [submittedStatus, setSubmittedStatus] = useState<string>()
    // Destination first; the rate is locked only after the amount is entered.
    const stepper = useFlowStepper({
        steps: WITHDRAW_MANTECA_STEPS,
        defaultStep: isSavedAccount ? 'amount' : 'bank-details',
        guards: mantecaStepGuards({
            hasDestination: destinationConfirmed,
            hasAmount: !!usdAmount,
            priceLocked: !!priceLock,
            outcome,
        }),
    })
    const step = stepper.step
    // Cold reload with ?account=<id>: useAuth().user hydrates after mount, so
    // paramAddress arrives after useState initialized. Sync it once when ready.
    const hydratedSavedAccountRef = useRef(isSavedAccount)
    useEffect(() => {
        if (hydratedSavedAccountRef.current || !isSavedAccount || !paramAddress) return
        hydratedSavedAccountRef.current = true
        setDestinationAddress(paramAddress)
        setDestinationConfirmed(true)
        if (stepper.step === 'bank-details') void stepper.goTo('amount')
    }, [isSavedAccount, paramAddress, stepper])
    const router = useRouter()
    // rewinds to home past every entry the flow pushed; a replace kept the
    // earlier entries, so back from home re-entered the flow
    const leaveToHome = useReturnTo('/home')
    const {
        address: walletAddress,
        balance: smartBalance,
        spendableBalance: balance,
        formattedSpendableBalance,
        spendableBalanceDecimal,
        availableSpendableBalance,
        isSpendableBalanceReady,
        isSpendableBalanceSettled,
    } = useWallet()
    const { signSpend } = useSignSpendBundle()
    const repairRainController = useRainControllerRepair()
    const recoverSignedSpend = useSignedSpendRecovery()
    const handleStaleSession = useStaleSessionGuard()
    const { overview: rainCardOverview } = useRainCardOverview()
    const { isLoading, loadingState, setLoadingState } = useContext(loadingStateContext)
    const { setIsSupportModalOpen, openSupportWithMessage } = useModalsContext()
    const queryClient = useQueryClient()
    // The pool→full upgrade gate reads identityVerification (Sumsub-cleared
    // the human), not rail-approval. Same fix-pattern as Profile/ProfileEdit.
    const { rails, nextActions } = useCapabilities()
    const { identityVerified: isUserIdentityVerified, canUse } = useVerification()
    const mantecaRejection = useMemo(() => deriveProviderRejection(rails, 'MANTECA', nextActions), [rails, nextActions])
    const { hasPendingTransactions } = usePendingTransactions()

    // The double-send guard (usePendingChargeSend): a submission whose answer
    // was lost is read back, and no new quote is taken until its outcome is
    // known. One withdrawal per destination account at a time.
    const [isPaymentStatusUnknown, setIsPaymentStatusUnknown] = useState(false)
    const showRecoveredReview = useCallback(
        (view: 'INITIAL' | 'STATUS') => {
            if (view === 'INITIAL') void stepper.goTo('review')
        },
        [stepper]
    )
    // A recovered withdrawal that completed shows the success its answer would
    // have. After a reload there is no quote: the success shows what the booked
    // withdrawal says it paid.
    const [bookedAmounts, setBookedAmounts] = useState<BookedMantecaWithdrawal | null>(null)
    const showRecoveredSuccess = useCallback(
        (success: boolean) => {
            if (!success) return
            setOutcome('success')
            void stepper.goTo('success')
        },
        [stepper]
    )
    const showRecoveryError = useCallback(
        (error: { errorMessage: string }) => setErrorMessage(error.errorMessage, 'paymentNotSent'),
        [setErrorMessage]
    )
    // The read names the destination the way the withdrawal sends it.
    const pendingDestination =
        destinationConfirmed && destinationAddress.trim() ? destinationAddress.trim().toLowerCase() : null
    // The hold names a saved account by its id, never by the destination
    // (mantecaWithdrawIntent). While this user has a Manteca hold, every
    // Manteca withdrawal uses it, so its read resumes and Pay stays off: the
    // same bank account can come back under another intent (typed again, by
    // alias, or saved by the backend with the withdrawal).
    const userId = user?.user.userId
    useEffect(() => forgetLegacyMantecaWithdrawMarkers(userId), [userId])
    const heldIntent = useSyncExternalStore(
        subscribePendingChargeSend,
        () => heldMantecaWithdrawIntent(userId),
        () => null
    )
    // Only the live profile holds the saved accounts. Before it, or after a failed read, a typed
    // destination that is a saved account goes out under the unsaved intent, as one typed before it
    // was saved does: this tab keeps its destination for the read, and like every hold it stops each
    // Manteca withdrawal of the user until its outcome is known, so no second send can start.
    const savedAccountForDestination =
        pendingDestination && isUserLive
            ? (user?.accounts?.find(
                  (account) =>
                      account.type === AccountType.MANTECA && account.identifier.toLowerCase() === pendingDestination
              )?.id ?? null)
            : null
    const intent = pendingDestination ? (heldIntent ?? mantecaWithdrawIntent(savedAccountForDestination)) : null
    // The read matches the booked row strictly by the held send's destination:
    // a saved account's, or for an unsaved (`new`) one, the destination this tab
    // sent that order to (session storage). Until /users/me answers, wait
    // (`settling`): the profile saved on the device holds no bank accounts, so the
    // held account would read as deleted. verification/tla/MantecaWithdrawRecovery.tla
    // takes accountsLoaded as an input; this only picks the profile read that feeds it.
    // For a deleted account, or an unsaved one sent from another tab, history matching
    // stays `settling` so another device's completed withdrawal never clears this hold.
    const heldAccountId = intent ? mantecaWithdrawAccountId(intent) : null
    const readTarget = resolveMantecaReadDestination({
        heldAccountId,
        accountsLoaded: isUserLive,
        accounts: user?.accounts,
    })
    const readTargetKind = readTarget.kind
    const readDestination = readTarget.kind === 'resolved' ? readTarget.destination : null
    const isUnsavedHold = intent !== null && heldAccountId === null
    const readThisWithdrawal = useCallback(
        (send: PendingChargeSend) => {
            if (readTargetKind === 'loading') return Promise.resolve({ state: 'settling' as const })
            const destination = isUnsavedHold
                ? recallUnsavedWithdrawDestination(userId, send.chargeId)
                : readDestination
            return readWithdrawal(send, destination, setBookedAmounts)
        },
        [readTargetKind, readDestination, isUnsavedHold, userId]
    )
    // nothing is held: the unsaved destination has nothing left to match
    useEffect(() => {
        if (!heldIntent) forgetUnsavedWithdrawDestination(userId)
    }, [heldIntent, userId])
    const pendingSend = usePendingChargeSend({
        intent,
        walletAddress: walletAddress as Address | undefined,
        readOrder: readThisWithdrawal,
        canResume: step === 'amount' || step === 'review',
        setIsSuccess: showRecoveredSuccess,
        setIsPaymentStatusUnknown,
        setCurrentView: showRecoveredReview,
        setError: showRecoveryError,
    })

    // The locked withdrawal the tap signs: its USDC and the lock's deposit address.
    const lockedSpend = useMemo(() => {
        if (!priceLock) return null
        try {
            return {
                requiredUsdcAmount: parseUnits(priceLock.usdAmount, PEANUT_WALLET_TOKEN_DECIMALS),
                recipient: resolveOfframpSpendRecipient(priceLock),
            }
        } catch {
            // A malformed amount fails at the tap with the sign error it always did.
            return null
        }
    }, [priceLock])
    // Build the unsigned smart-only op while the review is on screen, as the QR payment does, so the
    // tap only re-checks nonce + sponsorship and signs. Only while the wallet's own USDC covers the
    // lock (routing stays live at the tap), and off while an attempt, a re-quote or a hold is open.
    // The recovery model (verification/tla/MantecaWithdrawRecovery.tla) starts at the submit: the op
    // is only built earlier, for the same calls and lock, so its holds and outcomes are as before.
    const { takePreparedSmartSpend } = useSmartSpendPreparation({
        enabled:
            step === 'review' &&
            !!lockedSpend &&
            !isLoading &&
            !isLockingPrice &&
            !pendingSend.isPending &&
            smartBalance !== undefined &&
            smartBalance >= lockedSpend.requiredUsdcAmount,
        accountAddress: walletAddress && isAddress(walletAddress) ? walletAddress : null,
        requiredUsdcAmount: lockedSpend?.requiredUsdcAmount ?? null,
        recipient: lockedSpend?.recipient ?? null,
        lockCode: priceLock?.priceLockCode ?? null,
        lockExpiresAt: priceLock?.deadline ?? null,
    })

    // inline sumsub kyc flow for manteca users who need LATAM verification
    // regionIntent is NOT passed here to avoid creating a backend record on mount.
    // intent is passed at call time: handleInitiateKyc('LATAM')
    const sumsubFlow = useMultiPhaseKycFlow({})
    const [showKycModal, setShowKycModal] = useState(false)
    const [rejectedCountry, setRejectedCountry] = useState<string | null>(null)

    useEffect(() => {
        if (showKycModal && sumsubFlow.isModalOpen) setShowKycModal(false)
    }, [showKycModal, sumsubFlow.isModalOpen])

    // Get method and country from URL parameters
    const countryFromUrl = searchParams.get('country') // argentina, brazil, etc.
    const countryPath = countryFromUrl
    const accountRejected = rejectedCountry !== null && rejectedCountry === countryPath

    // Map country path to CountryData for KYC
    const selectedCountry = useMemo(() => {
        if (!countryPath) return undefined
        return countryData.find((country) => country.type === 'country' && country.path === countryPath)
    }, [countryPath])

    const { isFromSendFlow } = useSendFlowOrigin()
    const backToWithdraw = useSafeBack(WITHDRAW_BACK_FALLBACK_URL)
    const onBack = () => (isFromSendFlow ? router.replace('/send') : backToWithdraw())

    const countryConfig = useMemo(() => {
        if (!selectedCountry || !isMantecaSupportedCountryCode(selectedCountry.id)) return undefined
        return MANTECA_COUNTRIES_CONFIG[selectedCountry.id]
    }, [selectedCountry])
    const isUserMantecaKycApprovedForCountry = selectedCountry ? canUse('withdraw', selectedCountry.id) : false

    const {
        code: currencyCode,
        price: currencyPrice,
        isLoading: isCurrencyLoading,
        refetch: refetchCurrency,
    } = useCurrency(selectedCountry?.currency ?? null)

    // Clear stale price lock only when transitioning OUT of review back to amount/bank-details (R2-F31),
    // including via browser back navigation — never when handleContinue sets priceLock right before
    // stepper.goTo('review') finishes updating the URL step.
    const prevWithdrawStepRef = useRef(step)
    useEffect(() => {
        const prevStep = prevWithdrawStepRef.current
        prevWithdrawStepRef.current = step
        if (prevStep === 'review' && (step === 'amount' || step === 'bank-details')) {
            setPriceLock(null)
            setWithdrawInitRequest(null)
        }
    }, [step])

    // The lock request Continue would send for the amount on screen.
    const requestOnScreen = useMemo(
        () =>
            usdAmount && currencyCode
                ? mantecaWithdrawInitRequest({ usdAmount, currencyAmount, currency: currencyCode, amountEnteredIn })
                : null,
        [usdAmount, currencyAmount, currencyCode, amountEnteredIn]
    )

    // validates withdrawal against user's limits — use locked quote values ONLY while on review (R2-F31),
    // or while the amount on screen is the one whose lock went over a limit,
    // passing local amount + sell rate so USD per-tx caps and local-currency limits never mix units
    const overLimitLock =
        overLimitQuote && requestOnScreen && sameWithdrawInitRequest(overLimitQuote.request, requestOnScreen)
            ? overLimitQuote.lock
            : null
    const checkedLock = step === 'review' ? priceLock : overLimitLock
    const limitsValidation = useLimitsValidation({
        flowType: 'offramp',
        currency: selectedCountry?.currency,
        ...(checkedLock
            ? lockedAmounts(checkedLock)
            : {
                  amount: usdAmount,
                  localAmount: currencyAmount,
                  exchangeRate: currencyPrice?.sell,
                  isUsdExact: amountEnteredIn === 'usd',
              }),
    })
    const { validateAmount } = limitsValidation
    const mantecaGeo = selectedCountry?.id === 'AR' ? 'AR' : selectedCountry?.id === 'BR' ? 'BR' : null
    const inAppLimitIncrease = useMantecaLimitIncrease({
        geo: mantecaGeo,
        enabled: !!mantecaGeo && !limitsValidation.servedByAvenia,
    })
    const { openLimitIncrease } = useVerificationDrawer()
    const [fundOriginBlockedGeo, setFundOriginBlockedGeo] = useState<'AR' | 'BR' | null>(null)
    const tLimits = useTranslations('limits')
    // the card is the only thing that can replace the amount message, so the
    // message rule reads the same props the card is rendered from
    const limitsCardProps = getLimitsWarningCardProps({
        validation: limitsValidation,
        flowType: 'offramp',
        currency: limitsValidation.currency,
    })
    const amountError = shouldShowAmountError({
        showError: !!balanceErrorMessage,
        showsLimitsCard: !!limitsCardProps,
        limitsBlocking: limitsValidation.isBlocking,
    })
        ? balanceErrorMessage
        : undefined
    const amountField = useAmountErrorScroll(step === 'amount' ? amountError : undefined)

    // Synchronous twin of the balanceErrorMessage effect below (same
    // minimum/ceiling predicates, live balance). Effect-set state lags the
    // render by a tick, so every decision that must not outrun the balance —
    // the price lock and the submission itself —
    // asks this instead of the message state (Chip rounds 3+6).
    const isAmountWithinLiveBalance = useCallback(
        (usd: string) => {
            if (balance === undefined) return false
            const paymentAmount = parseUnits(usd, PEANUT_WALLET_TOKEN_DECIMALS)
            if (paymentAmount < parseUnits(MIN_MANTECA_WITHDRAW_AMOUNT.toString(), PEANUT_WALLET_TOKEN_DECIMALS)) {
                return false
            }
            return isAmountWithinBalance(usd, balance)
        },
        [balance]
    )

    const setSeededCurrencyAmount = useCallback((local: string) => {
        setCurrencyAmount(local)
        setAmountEnteredIn('usd')
    }, [])
    const { resetSeed } = useMantecaAmountSeed({
        urlAmount,
        currencyPriceSell: currencyPrice?.sell,
        setUsdAmount,
        setCurrencyAmount: setSeededCurrencyAmount,
    })

    // BR self-service limit increase flow (scoped to BRL/USDT so dual-geo AR+BR users on ARS never hit BR Sumsub — R2-F34)
    const { mantecaLimits, refetch: refetchLimits } = useLimits()
    const isBrEligible =
        !limitsValidation.servedByAvenia && isBrUserEligibleForLimitIncrease(mantecaLimits, selectedCountry?.currency)
    const limitIncreaseFlow = useSumsubActionFlow({
        fetchToken: initiateIncreaseLimits,
        onSuccess: refetchLimits,
        onNeedsSupport: () => openSupportWithMessage(t('manteca.increaseLimitsMessage')),
    })

    const countryFlagCode = selectedCountry?.iso2?.toLowerCase()

    const validateDestinationAddress = async (value: string) => {
        value = value.trim()
        if (!value) {
            return false
        }

        let isValid = false
        switch (countryPath) {
            case 'argentina':
                const argResult = validateCbuCvuAlias(value)
                isValid = argResult.valid
                if (!argResult.valid) {
                    setFieldError(argResult.message!)
                }
                break
            default:
                isValid = true
                break
        }

        return isValid
    }

    const handleMantecaError = useCallback(
        (error: string, code?: string): boolean => {
            if (code === API_ERROR_CODES.MANTECA_ACCOUNT_REJECTED) {
                setShowKycModal(false)
                setRejectedCountry(countryPath)
                return true
            }
            const onboardingErrorPatterns = [
                'fund origin',
                'profile incomplete',
                'onboarding required',
                'manteca kyc',
                'manteca_kyc_required',
            ]
            const normalizedError = error.toLowerCase()
            const isOnboardingError =
                code === API_ERROR_CODES.MANTECA_KYC_REQUIRED ||
                onboardingErrorPatterns.some((pattern) => normalizedError.includes(pattern))
            if (!isOnboardingError) return false

            setErrorMessage(t('errors.completeAccountSetup'))
            return true
        },
        [t, countryPath, setErrorMessage]
    )

    const isCompleteBankDetails = useMemo<boolean>(() => {
        return (
            !!destinationAddress.trim() &&
            (!countryConfig?.needsBankCode || selectedBank != null) &&
            (!countryConfig?.needsAccountType || accountType != null)
        )
    }, [selectedBank, accountType, countryConfig, destinationAddress, setErrorMessage])

    const validateSubmissionAmount = useCallback(() => {
        const units = parseUsdAmountToUnits(usdAmount ?? '')
        if (
            units === null ||
            units < parseUnits(MIN_MANTECA_WITHDRAW_AMOUNT.toString(), PEANUT_WALLET_TOKEN_DECIMALS)
        ) {
            setErrorMessage(t('errors.minWithdrawAmount', { amount: MIN_MANTECA_WITHDRAW_AMOUNT }))
            return false
        }
        if (!isAmountWithinBalance(usdAmount!, balance)) {
            setErrorMessage(
                balance === undefined ? tErrors('balanceSettling') : tErrors('notEnoughBalanceAddFunds'),
                balance === undefined ? 'balanceSettling' : null
            )
            return false
        }
        return true
    }, [usdAmount, balance, t, tErrors, setErrorMessage])

    const handlePrepareReview = useCallback(async () => {
        if (accountRejected) return
        // prevent duplicate requests from rapid clicks
        if (isLockingPrice) return
        // a withdrawal to this account may still land: no new quote until it is final
        if (pendingSend.isPending) return
        if (!validateSubmissionAmount()) {
            void stepper.goTo('amount')
            return
        }

        if (!destinationConfirmed || !destinationAddress.trim()) {
            setFieldError(t('errors.enterAccountAddress'))
            return
        }
        if ((countryConfig?.needsBankCode && !selectedBank) || (countryConfig?.needsAccountType && !accountType)) {
            setFieldError(t('errors.completeBankDetails'))
            return
        }
        setFieldError(null)
        setErrorMessage(null)

        if (!isUserMantecaKycApprovedForCountry) {
            setShowKycModal(true)
            return
        }

        // The amount may have arrived via the user-editable ?amount= and the
        // async balance/limits gates live on the amount screen — re-check them
        // before locking a price, against the LIVE balance (the message state
        // is effect-set and lags a render). A failure returns to the amount
        // screen, which renders the reason (Chip review rounds 3+6).
        if (
            balance === undefined ||
            balanceErrorMessage ||
            (usdAmount && !isAmountWithinLiveBalance(usdAmount)) ||
            limitsValidation.isLoading ||
            limitsValidation.isBlocking
        ) {
            void stepper.goTo('amount')
            return
        }

        // lock the price before showing review screen
        // this ensures user sees the exact amount they'll receive
        if (!requestOnScreen) return

        setIsLockingPrice(true)
        setFundOriginBlockedGeo(null)
        try {
            const result = await mantecaApi.initiateWithdraw(requestOnScreen)

            if (result.error) {
                if (handleMantecaError(result.error, result.code)) return
                if (result.code === API_ERROR_CODES.MANTECA_FUND_ORIGIN_REQUIRED) {
                    const targetGeo = result.geo ?? mantecaGeo
                    const canUpload = !!targetGeo && (result.canRequestLimitIncrease || inAppLimitIncrease.canRequest)
                    if (canUpload) setFundOriginBlockedGeo(targetGeo)
                    setErrorMessage(
                        !result.allOperationsBlocked
                            ? tErrors('mantecaFundOriginRequired')
                            : canUpload
                              ? tLimits('increaseDrawer.allOperationsBlockedError')
                              : tErrors('providerRejected'),
                        result.code
                    )
                    return
                }
                if (result.code === API_ERROR_CODES.MANTECA_SOURCE_OVER_MONTHLY_CAP) {
                    // the locked rate or a payment made since put it over; fresh limits bring back the limit card
                    void refetchLimits()
                    setErrorMessage(t('errors.overRemainingLimit'))
                    return
                }
                setErrorMessage(
                    result.code === API_ERROR_CODES.MANTECA_TEMPORARILY_UNAVAILABLE
                        ? tErrors('transferTemporarilyUnavailable')
                        : result.code === API_ERROR_CODES.PROVIDER_REJECTED
                          ? tErrors('providerRejected')
                          : result.error
                )
                return
            }

            if (result.data) {
                // Over a limit adding money cannot help, so this comes before the balance.
                if (validateAmount(lockedAmounts(result.data)).isBlocking) {
                    setOverLimitQuote({ request: requestOnScreen, lock: receiveLock(result.data) })
                    return
                }
                setOverLimitQuote(null)
                // A typed local amount is priced at the locked rate, which can
                // be worse than the rate this screen converts with, so the lock
                // can need more USDC than the balance. Drop it and let the
                // amount step say so.
                if (!isAmountWithinBalance(result.data.usdAmount, balance)) {
                    setUnaffordableQuote({ request: requestOnScreen, usdAmount: result.data.usdAmount })
                    return
                }
                setUnaffordableQuote(null)
                // The field keeps the amount the user entered; review shows
                // the lock's amounts.
                setWithdrawInitRequest(requestOnScreen)
                setPriceLock(receiveLock(result.data))
                void stepper.goTo('review')
            }
        } catch (error) {
            if (wireErrorCode(error) === API_ERROR_CODES.MANTECA_ACCOUNT_REJECTED) {
                handleMantecaError('', wireErrorCode(error))
                return
            }
            void captureNetworkTriagedFailure(error, {
                tags: { ...criticalFlowTags('withdraw-manteca'), withdraw_step: 'lock-rate' },
            })
            setErrorMessage(t('errors.lockRateFailed'))
        } finally {
            setIsLockingPrice(false)
        }
    }, [
        selectedBank,
        accountType,
        destinationAddress,
        countryConfig?.needsBankCode,
        countryConfig?.needsAccountType,
        usdAmount,
        requestOnScreen,
        isAmountWithinLiveBalance,
        isUserMantecaKycApprovedForCountry,
        inAppLimitIncrease.canRequest,
        mantecaGeo,
        tLimits,
        isLockingPrice,
        pendingSend.isPending,
        validateSubmissionAmount,
        destinationConfirmed,
        handleMantecaError,
        refetchLimits,
        accountRejected,
        balance,
        balanceErrorMessage,
        limitsValidation.isLoading,
        limitsValidation.isBlocking,
        validateAmount,
        stepper,
        t,
        tErrors,
        setErrorMessage,
    ])

    /*
     * Controller-rotation handoff for the offramp. Nothing was ordered or
     * broadcast: wait out Rain's cooldown (cancellable by leaving the screen),
     * then re-lock the SAME request/recipient through the existing rate-lock
     * handler, which returns the user to review to confirm the new quote.
     */
    const runQuoteRecovery = async (recovery: SpendRecoveryQuoteReviewError) => {
        if (!withdrawInitRequest) return
        // One recovery at a time: a second entry would race two quotes.
        if (quoteRecoveryInFlightRef.current) return
        quoteRecoveryInFlightRef.current = true
        quoteRecoveryCancelledRef.current = false
        setQuoteUpdatedNotice(t('reviewUpdatedQuote'))
        setLoadingState('Idle')
        void stepper.goTo('review')
        // The OLD quote stays on screen (disabled by isLockingPrice) until the
        // new one lands: clearing it would trip the review step guard back to
        // the amount screen.
        setIsLockingPrice(true)
        try {
            if (recovery.retryAfterSec) {
                const proceed = await sleepUnlessCancelled(
                    recovery.retryAfterSec * 1000 + 1_000,
                    () => quoteRecoveryCancelledRef.current
                )
                if (!proceed) return
            }
            const result = await mantecaApi.initiateWithdraw(withdrawInitRequest)
            if (quoteRecoveryCancelledRef.current) return
            if (result.error && handleMantecaError(result.error, result.code)) return
            if (result.error || !result.data) {
                // Neutral review/retry state — the payment did not fail. The
                // review control retries the QUOTE, never the old lock.
                setRequoteFailed(true)
                setErrorMessage(t('errors.lockRateFailed'))
                return
            }
            // Atomic swap of the displayed quote; the amount and recipient the
            // user chose are unchanged.
            setRequoteFailed(false)
            setErrorMessage('')
            setPriceLock(receiveLock(result.data))
        } catch (error) {
            if (wireErrorCode(error) === API_ERROR_CODES.MANTECA_ACCOUNT_REJECTED) {
                handleMantecaError('', wireErrorCode(error))
                return
            }
            void captureNetworkTriagedFailure(error, {
                tags: { ...criticalFlowTags('withdraw-manteca'), withdraw_step: 'lock-rate' },
            })
            setRequoteFailed(true)
            setErrorMessage(t('errors.lockRateFailed'))
        } finally {
            setIsLockingPrice(false)
            quoteRecoveryInFlightRef.current = false
        }
    }

    const handleWithdraw = async () => {
        if (accountRejected) return
        // A quote refresh (cooldown wait included) owns the flow: re-entering
        // here would sign against the lock that refresh is replacing.
        if (quoteRecoveryInFlightRef.current) return
        if (!destinationAddress || !usdAmount || !currencyCode || !priceLock) return
        if (!validateSubmissionAmount()) {
            void stepper.goTo('amount')
            return
        }

        // last line of defense before the money operation: the balance and the
        // async LATAM limits must hold for this amount RIGHT NOW — checked
        // against the live balance, not the effect-lagged message state — and
        // a stale amount that outran the gates goes back to the amount screen,
        // which renders the reason (Chip review rounds 3+6)
        if (
            balance === undefined ||
            balanceErrorMessage ||
            !isAmountWithinLiveBalance(usdAmount) ||
            limitsValidation.isLoading ||
            limitsValidation.isBlocking
        ) {
            // A limit that changed on review, or a refreshed quote: the amount step says why.
            // Nothing is signed or sent yet, so no pay guard is held.
            if (limitsValidation.isBlocking && withdrawInitRequest) {
                setOverLimitQuote({ request: withdrawInitRequest, lock: priceLock })
            }
            void stepper.goTo('amount')
            return
        }
        // The lock's USDC is what leaves the balance, and it can be more than
        // the amount the screen estimated (a typed local amount at the locked
        // rate). The lock is dropped and the amount step says why.
        if (!isAmountWithinBalance(priceLock.usdAmount, balance)) {
            if (withdrawInitRequest)
                setUnaffordableQuote({ request: withdrawInitRequest, usdAmount: priceLock.usdAmount })
            setPriceLock(null)
            setWithdrawInitRequest(null)
            void stepper.goTo('amount')
            return
        }

        // A withdrawal to this account (or another Manteca hold in another tab)
        // may still land, or a tap in this tick started one: nothing is signed,
        // and no new quote taken, until it is final.
        const activeHold = heldMantecaWithdrawIntent(userId)
        if (activeHold && activeHold !== intent) return
        if (!pendingSend.claim()) return

        posthog.capture(ANALYTICS_EVENTS.WITHDRAW_CONFIRMED, {
            amount_usd: usdAmount,
            method_type: 'manteca',
            country: countryPath,
        })

        try {
            // The previous re-quote never landed: this tap retries the QUOTE only.
            // The user then sees the fresh terms and taps again to pay.
            if (requoteFailed) {
                setErrorMessage('')
                await runQuoteRecovery(new SpendRecoveryQuoteReviewError(new Error('quote refresh retry')))
                return
            }
            // This tap IS the confirmation of whatever quote is on screen.
            setQuoteUpdatedNotice(null)

            setLoadingState('Preparing transaction')

            // Step 1: Sign the spend artifact (but don't broadcast yet).
            // Collateral that covers the amount signs directly: one admin
            // signature for an approved account. Mixed funding combines both
            // balances and also needs a UserOp signature.
            // Same terms on a recovery re-sign: only the prep and the signature
            // are fresh — amount, recipient and the price lock below are not.
            // The lock's USDC, signed exactly: for a typed local amount it is
            // what makes the bank receive that amount (TASK-23997).
            const signSpendInput = () => ({
                requiredUsdcAmount: parseUnits(priceLock.usdAmount, PEANUT_WALLET_TOKEN_DECIMALS),
                // Entity-aware deposit address served by /withdraw/init
                // (per-entity balances from 2026-09-14); the constant is
                // only the fallback for an older API without the field.
                recipient: resolveOfframpSpendRecipient(priceLock),
                rainSpendingPower: rainCentsToUsdcUnits(rainCardOverview?.balance?.spendingPower),
                kind: 'FIAT_OFFRAMP' as const,
                // Lets an internal recovery wait out a Rain cooldown that still
                // fits this price lock instead of re-quoting.
                lockExpiresAt: priceLock.deadline,
                // Consumed whatever routing decides: only smart-only can sign it, and after the tap
                // its nonce may be spent either way. A recovery re-sign calls this again and gets none.
                preparedSmartSpend: takePreparedSmartSpend(),
            })

            /*
             * The price lock bounds EVERY attempt, not just the first
             * signature: a passkey sheet is unbounded and a replacement is
             * signed later still. An expired quote is a neutral re-lock +
             * reconfirm — never a signature, never a submission.
             */
            const quoteExpired = () => isLockExpired(priceLock)
            if (quoteExpired()) {
                await runQuoteRecovery(new SpendRecoveryQuoteReviewError(new Error('quote expired')))
                return
            }

            let signedArtifact
            try {
                signedArtifact = await signSpend(signSpendInput())
            } catch (error) {
                // Controller-recovery control flow (nothing signed, nothing
                // ordered): stay on the same payment and re-lock the quote
                // through the existing handler, or simply return to review.
                if (error instanceof SpendRecoveryQuoteReviewError) {
                    await runQuoteRecovery(error)
                    return
                }
                if (error instanceof SpendRecoveryAbortedError) {
                    setLoadingState('Idle')
                    void stepper.goTo('review')
                    return
                }
                // Route through the shared classifier so backend wire codes reach
                // this screen too; the branches ahead of it are per-flow.
                const classified = friendlyError(error)
                if (error instanceof SessionKeyGrantRequiredError) {
                    // Grant prompt was attempted inside signSpend and failed.
                    // Telling the user "you'll be asked" is misleading — they
                    // may retry and hit the same loop. Give an actionable hint.
                    setErrorMessage(tErrors('cardAuthorizationFailed'))
                } else if ((error as Error).toString().includes('not allowed')) {
                    setErrorMessage(t('errors.confirmTransaction'))
                } else if (classified.kind === 'code' && classified.code === 'genericSupport') {
                    // Keep the flow-specific fallback and the Sentry report.
                    void captureNetworkTriagedFailure(error, {
                        tags: { ...criticalFlowTags('withdraw-manteca'), withdraw_step: 'sign' },
                    })
                    setErrorMessage(t('errors.signFailed'))
                } else {
                    // A classified error is normally a deliberate non-report
                    // (backend wire code, or a user action). Network-layer
                    // failures are the exception: once `connectionLost` existed
                    // they classified HERE instead of genericSupport above, which
                    // silently ended their Sentry reporting (TASK-21956). A
                    // passkey timeout is reported for the same reason.
                    if (isNetworkLayerFailure(error) || isCeremonyTimeoutError(error)) {
                        void captureNetworkTriagedFailure(error, {
                            tags: { ...criticalFlowTags('withdraw-manteca'), withdraw_step: 'sign' },
                        })
                    }
                    setErrorMessage(toFriendlyError(error), classified.kind === 'text' ? null : classified.code)
                }
                setLoadingState('Idle')
                return
            }

            /*
             * Signing can outlive the price lock (a passkey sheet is
             * unbounded). Nothing has been ordered or broadcast yet, so an
             * expired quote here is a re-quote + reconfirm, never a submission
             * under terms the user never saw.
             */
            if (quoteExpired()) {
                await runQuoteRecovery(new SpendRecoveryQuoteReviewError(new Error('quote expired while signing')))
                return
            }

            setLoadingState('Withdrawing')

            // Step 2: Send signed artifact to backend. Only a proven pre-effect
            // failure (controller changed, or a definitive mixed revert) is
            // replaced below; pending or unknown outcomes are never re-signed.
            // Built from the artifact actually being submitted: a recovery
            // replacement carries a fresh prep + signature under the SAME lock.
            const withdrawBody = (artifact: typeof signedArtifact) => {
                const common = {
                    priceLockCode: priceLock.priceLockCode,
                    amount: priceLock.usdAmount,
                    destinationAddress: destinationAddress.toLowerCase(),
                    bankCode: selectedBank?.code,
                    accountType: accountType ?? undefined,
                    currency: currencyCode,
                }
                return artifact.strategy === 'collateral-only'
                    ? {
                          ...common,
                          kind: 'rainWithdrawal' as const,
                          signedRainWithdrawal: artifact.rainWithdrawal,
                          chainId: PEANUT_WALLET_CHAIN.id.toString(),
                      }
                    : {
                          ...common,
                          kind: 'userOp' as const,
                          signedUserOp: artifact.signedUserOp.signedUserOp,
                          chainId: artifact.signedUserOp.chainId,
                          entryPointAddress: artifact.signedUserOp.entryPointAddress,
                          // For mixed: tell backend about the Rain prepare intent
                          // embedded in the UserOp's batched callData so it can
                          // reconcile the collateral webhook to OFFRAMP in history.
                          ...(artifact.strategy === 'mixed' ? { rainPreparationId: artifact.rainPreparationId } : {}),
                      }
            }

            const result = await submitSignedSpend(
                signedArtifact,
                // Guards EVERY attempt, the recovery replacement included: it is
                // signed later still, and the lock may have died in between.
                (candidate) => {
                    if (quoteExpired()) {
                        throw new SpendRecoveryQuoteReviewError(new Error('quote expired before send'))
                    }
                    // Saved before the request leaves: a replacement is only
                    // signed once the attempt before it provably moved nothing.
                    const orderId = withdrawalOrderId(candidate, priceLock.priceLockCode)
                    if (isUnsavedHold && pendingDestination) {
                        rememberUnsavedWithdrawDestination(userId, orderId, pendingDestination)
                    }
                    pendingSend.begin(orderId)
                    pendingSend.onBroadcast(withdrawalBroadcast(candidate))
                    // A transport, timeout, abort, or non-JSON gateway failure
                    // after the request left: the backend may have broadcast the
                    // withdrawal with the answer lost.
                    return mantecaApi.withdrawWithSignedTx(withdrawBody(candidate)).catch((error: unknown) => {
                        const ambiguous =
                            isNetworkLayerFailure(error) ||
                            (error instanceof Error &&
                                (error.name === 'MutationResponseTimeoutError' ||
                                    error.name === 'AbortError' ||
                                    error instanceof SyntaxError))
                        throw ambiguous ? markSpendMayHaveBroadcast(error) : error
                    })
                },
                {
                    // Observes the FINAL failure only — cache repair, no retry.
                    // A typed recovery outcome is control flow, not a Rain leg.
                    onFailure: (failure) =>
                        isSpendRecoveryOutcome(failure)
                            ? undefined
                            : void repairRainController({ strategy: signedArtifact.strategy, error: failure }),
                    recover: (failure, artifact) =>
                        recoverSignedSpend(
                            failure,
                            artifact,
                            // Same terms, same lock — only the prep and the
                            // signature are fresh, and its own 425 is ours.
                            () => signSpend({ ...signSpendInput(), suppressCooldownEvent: true }),
                            { lockExpiresAt: priceLock.deadline }
                        ),
                }
            )

            // The backend failed without saying why, or this signed withdrawal is
            // still confirming there: it submits the withdrawal before it creates
            // the order, so the money may have moved.
            if (isAmbiguousMantecaSubmitResult(result)) {
                await pendingSend.recover()
                return
            }
            pendingSend.clear()

            if (result.error) {
                posthog.capture(ANALYTICS_EVENTS.WITHDRAW_FAILED, {
                    method_type: 'manteca',
                    error_message: result.error,
                })

                // The money moved and is coming back, so this is no review to confirm again.
                const refusedMessage = refusedAfterFundingMessage(result.code)
                if (refusedMessage) {
                    setErrorMessage(t(refusedMessage))
                    setOutcome('failure')
                    void stepper.goTo('failure')
                    return
                }
                if (result.code === API_ERROR_CODES.MANTECA_TEMPORARILY_UNAVAILABLE) {
                    setErrorMessage(tErrors('transferTemporarilyUnavailable'))
                    return
                }
                // Refused before anything was sent; the message is the provider's prose.
                if (result.code === API_ERROR_CODES.PROVIDER_REJECTED) {
                    setErrorMessage(tErrors('providerRejected'))
                    return
                }

                // Wrong-passkey session: backend rejected the signed UserOp with
                // AA24 / wapk. Unrecoverable without re-auth — force a clean logout.
                if (handleStaleSession(result.message ?? result.error)) return

                if (handleMantecaError(result.message ?? result.error, result.code)) return

                if (result.code === API_ERROR_CODES.USER_OP_REVERTED) {
                    setErrorMessage(toFriendlyError(result), 'userOpReverted')
                } else if (result.code === API_ERROR_CODES.WITHDRAWAL_SIGNATURE_REJECTED) {
                    // The API checks the signature before it funds or orders anything,
                    // so this 400 is a definite refusal (`clean_fail` in
                    // MantecaWithdrawRecovery.tla): the send guard is already clear and
                    // Withdraw stays on. A tap signs a new card withdrawal; the refused
                    // one is never sent again.
                    setErrorMessage(tErrors('cardAuthorizationFailed'), 'paymentNotSent')
                } else {
                    setErrorMessage(result.message ?? result.error)
                }
                return
            }

            setSubmittedStatus(result.data?.status)
            setOutcome('success')
            void stepper.goTo('success')
            posthog.capture(ANALYTICS_EVENTS.WITHDRAW_COMPLETED, {
                amount_usd: usdAmount,
                method_type: 'manteca',
                country: countryPath,
            })
        } catch (error) {
            // The submission left this device and its answer was lost: read
            // the withdrawal back instead of offering a new quote, which would
            // start a second withdrawal (the QR payment says the same).
            if (pendingSend.mayHaveSent(error)) {
                void captureNetworkTriagedFailure(error, {
                    tags: { ...criticalFlowTags('withdraw-manteca'), withdraw_step: 'submit', may_have_sent: 'true' },
                    extra: { amountUsd: usdAmount, country: countryPath },
                })
                await pendingSend.recover()
                return
            }
            pendingSend.clear()
            /*
             * Controller-recovery control flow, handled BEFORE any failure
             * surface: nothing moved and no provider order exists (a broadcast
             * may have happened and reverted definitively). The user returns to
             * the SAME review step — re-locking the quote through the existing
             * handler when the old lock could not outlive Rain's cooldown — and
             * confirms again. No submission happens under refreshed terms
             * without that confirmation.
             */
            if (error instanceof SpendRecoveryQuoteReviewError) {
                await runQuoteRecovery(error)
                return
            }
            if (error instanceof SpendRecoveryAbortedError) {
                void stepper.goTo('review')
                return
            }
            if (wireErrorCode(error) === API_ERROR_CODES.MANTECA_ACCOUNT_REJECTED) {
                handleMantecaError('', wireErrorCode(error))
                return
            }
            console.error('Manteca withdraw error:', error)
            if (handleStaleSession(error)) return
            // Reported here rather than left to the console-capture integration,
            // which the noise filters then drop: the money leg of an offramp
            // dying was leaving no queryable Sentry record at all (TASK-21956).
            void captureNetworkTriagedFailure(error, {
                tags: { ...criticalFlowTags('withdraw-manteca'), withdraw_step: 'submit' },
                extra: { amountUsd: usdAmount, country: countryPath },
                analytics: {
                    event: ANALYTICS_EVENTS.WITHDRAW_FAILED,
                    props: {
                        method_type: 'manteca',
                        error_message: 'Withdraw failed unexpectedly',
                        error_name: error instanceof Error ? error.name : 'unknown',
                        error_raw: error instanceof Error ? error.message : String(error),
                    },
                },
            })
            setErrorMessage(t('errors.unexpected'))
            setOutcome('failure')
            void stepper.goTo('failure')
        } finally {
            pendingSend.release()
            setLoadingState('Idle')
        }
    }

    // clears the flow's local fields; the step itself lives in the URL —
    // "Try again" pairs this with stepper.reset()
    const resetState = () => {
        resetSeed()
        setDestinationConfirmed(isSavedAccount)
        setOutcome(null)
        setSubmittedStatus(undefined)
        setCurrencyAmount(undefined)
        setUsdAmount(undefined)
        setAmountEnteredIn('local')
        setWithdrawInitRequest(null)
        setUnaffordableQuote(null)
        setOverLimitQuote(null)
        setDestinationAddress(paramAddress ?? '')
        setSelectedBank(null)
        setAccountType(null)
        setFieldError(null)
        setErrorMessage(null)
        setIsDestinationAddressValid(false)
        setIsDestinationAddressChanging(false)
        setBalanceErrorMessage(null)
        setPriceLock(null)
        setBookedAmounts(null)
        setIsLockingPrice(false)
    }

    useEffect(() => {
        // Skip balance check if transaction is being processed
        // Use hasPendingTransactions to prevent race condition with optimistic updates
        // isLoading covers the gap between sendMoney completing and API withdraw completing
        if (hasPendingTransactions || isLoading) {
            return
        }

        if (
            (!Number(usdAmount) && !Number(currencyAmount)) ||
            !usdAmount ||
            isNaN(Number(usdAmount)) ||
            balance === undefined
        ) {
            setBalanceErrorMessage(null)
            return
        }
        const paymentAmount = parseUnits(usdAmount, PEANUT_WALLET_TOKEN_DECIMALS)
        // A lock for the amount on screen needed more USDC than the estimate (a
        // typed local amount at the locked rate). It counts only while the
        // screen would send the same request: any other amount gets a new lock.
        const unaffordable =
            unaffordableQuote !== null &&
            requestOnScreen !== null &&
            sameWithdrawInitRequest(unaffordableQuote.request, requestOnScreen) &&
            !isAmountWithinBalance(unaffordableQuote.usdAmount, balance)
        // only check min amount and balance here - max amount is handled by limits validation
        if (paymentAmount < parseUnits(MIN_MANTECA_WITHDRAW_AMOUNT.toString(), PEANUT_WALLET_TOKEN_DECIMALS)) {
            setBalanceErrorMessage(t('errors.minWithdrawAmount', { amount: MIN_MANTECA_WITHDRAW_AMOUNT }))
        } else if (!isAmountWithinBalance(usdAmount, balance) || unaffordable) {
            // gate on the displayed total; an in-transit shortfall passes here and
            // fails late with the settling message at execution.
            setBalanceErrorMessage(tErrors('notEnoughBalanceAddFunds'))
        } else {
            setBalanceErrorMessage(null)
        }
    }, [
        usdAmount,
        currencyAmount,
        balance,
        unaffordableQuote,
        requestOnScreen,
        hasPendingTransactions,
        isLoading,
        t,
        tErrors,
    ])

    // A short balance adds the gap in place (TASK-25467), against the live balance as on Send. A local
    // amount leaves today's USD estimate, and a lock can need more than it, so those ask for the larger
    // plus 1%. The way back carries the USD amount; a saved account is already named by id in the URL.
    const liveSpendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const neededUsd = Math.max(Number(usdAmount) || 0, Number(unaffordableQuote?.usdAmount) || 0)
    const addMoney = useAddMoneyAction({
        place: 'withdraw_bank',
        targetUsd: amountEnteredIn === 'usd' && !unaffordableQuote ? neededUsd : estimatedTargetUsd(neededUsd),
        spendableUsd: liveSpendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: `manteca:${countryPath}:${searchParams.get(SAVED_ACCOUNT_PARAM) ?? ''}:${usdAmount ?? ''}`,
        urlState: { amount: usdAmount },
    })
    // the effect below sets this message in this render's locale, so the comparison is exact
    // Over the limit adding money cannot help: Continue and the limits card stay (Kush on ui#4342)
    const isBalanceShort =
        step === 'amount' && balanceErrorMessage === tErrors('notEnoughBalanceAddFunds') && !limitsValidation.isBlocking
    const bankSent = isBalanceShort ? addMoney.bankSent : undefined
    // "Withdraw $<balance>" fills the field again from the balance: the field reads its amount only at mount
    const [amountFieldKey, setAmountFieldKey] = useState(0)
    // one guard for Continue and the "Withdraw $<balance>" tap, so the tap can only lock a price when Continue could
    const continueDisabled =
        !Number(usdAmount) ||
        !!balanceErrorMessage ||
        limitsValidation.isLoading ||
        limitsValidation.isBlocking ||
        isLockingPrice ||
        pendingSend.isPending
    const onIncreaseLimits = !isPeriodLimitConstraint(limitsValidation)
        ? undefined
        : isBrEligible && limitsValidation.isBlocking
          ? limitIncreaseFlow.handleInitiate
          : inAppLimitIncrease.canRequest && limitsValidation.isMantecaUser && mantecaGeo
            ? () => void openLimitIncrease(mantecaGeo, limitsValidation.isBlocking ? 'cap_block' : 'close_to_limit')
            : undefined
    const increaseLimitsLoading = isBrEligible ? limitIncreaseFlow.isLoading : false
    // over the limit the primary button is the way on (Continue would stay disabled), so the card drops its
    // link. it never locks a price or sends: it opens support or the limit request
    const overLimit = overLimitAction(limitsCardProps, !!onIncreaseLimits)
    const withdrawBalance = (usd: number) => {
        setUsdAmount(usd.toFixed(2))
        if (currencyPrice) setCurrencyAmount((usd * currencyPrice.sell).toFixed(2))
        setAmountEnteredIn('usd')
        setIsAmountTypedInUsd(false)
        setAmountFieldKey((key) => key + 1)
    }

    // Fetch points early to avoid latency penalty - fetch as soon as we have usdAmount
    // Use flowId as uniqueId to prevent cache collisions between different withdrawal flows
    const { pointsData, pointsDivRef } = usePointsCalculation(PointsAction.MANTECA_TRANSFER, usdAmount, true, flowId)

    // Manteca uses the same terminal statuses as QR payments. A provider order ID cannot resolve
    // an OFFRAMP receipt. Recovery sets bookedAmounts only for a matching COMPLETED row.
    const receiptStatus = bookedAmounts ? 'completed' : qrPaymentDisplayStatus(submittedStatus)
    const confirmed = step === 'success' && !isPaymentStatusUnknown && receiptStatus === 'completed'
    const points = confirmed ? pointsData?.estimatedPoints : undefined
    usePointsConfetti(points, pointsDivRef)

    useEffect(() => {
        if (step === 'success') {
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
        }
    }, [step, queryClient])

    // redirect to withdraw page if country is missing or not supported by manteca
    useEffect(() => {
        if (!countryFromUrl || !selectedCountry || !isMantecaSupportedCountryCode(selectedCountry.id)) {
            router.replace('/withdraw')
        }
    }, [countryFromUrl, selectedCountry, router])

    if (accountRejected) {
        return (
            <MantecaAccountUnavailable
                title={tNav(isFromSendFlow ? 'send' : 'withdraw')}
                onBack={onBack}
                countryCode={selectedCountry?.id}
                onSupport={() => openSupportWithMessage(tErrors('mantecaAccountRejected'))}
            />
        )
    }

    // Rate gate keeps the header mounted so back always works (dev #2843/#1848)
    if (selectedCountry && countryConfig && (isCurrencyLoading || !currencyPrice)) {
        return (
            <RateGateScreen
                title={tNav(isFromSendFlow ? 'send' : 'withdraw')}
                onBack={onBack}
                isLoading={isCurrencyLoading}
                onRetry={refetchCurrency}
            />
        )
    }

    if (!selectedCountry || !countryConfig) {
        return <Loading variant="mascot" />
    }

    // Locked, both amounts are the lock's: fiat = USD × locked price, no fee.
    // The USD shows rounded up to the cent, what a card-funded withdrawal
    // debits. Before the lock, the amount the user did not type is an estimate.
    const estimate = priceLock ? '' : '≈ '
    const localLine = `${isAmountTypedInUsd ? estimate : ''}${currencyCode} ${formatCurrency(
        priceLock?.fiatAmount ?? currencyAmount
    )}`
    const usdLine = `${isAmountTypedInUsd ? '' : estimate}${formatBankAmount(
        priceLock ? lockedUsdDisplayAmount(priceLock.usdAmount) : (usdAmount ?? '0'),
        'USD'
    )}`
    // A success recovered after a reload has no quote: it shows the booked
    // withdrawal's own amounts, and leaves out any the row does not carry yet.
    const bookedLocalLine =
        bookedAmounts?.currency?.code && Number(bookedAmounts.currency.amount) > 0
            ? `${bookedAmounts.currency.code.toUpperCase()} ${formatCurrency(bookedAmounts.currency.amount)}`
            : null
    const bookedUsdLine =
        bookedAmounts?.amount && Number(bookedAmounts.amount) > 0 ? formatBankAmount(bookedAmounts.amount, 'USD') : null
    const [successAmount, successSubAmount] = priceLock
        ? isAmountTypedInUsd
            ? [usdLine, localLine]
            : [localLine, usdLine]
        : [bookedLocalLine ?? bookedUsdLine, bookedLocalLine ? bookedUsdLine : null]

    // A submission whose answer was lost and whose outcome the recovery could
    // not read: say so, claim nothing, and offer no new quote.
    if (isPaymentStatusUnknown) {
        return <PaymentConfirmingView headerTitle={tNav(isFromSendFlow ? 'send' : 'withdraw')} />
    }

    if (step === 'success') {
        return (
            <div className="flex min-h-inherit flex-col gap-8">
                {confirmed && (
                    <>
                        <SoundPlayer sound="success" />
                        <SuccessHaptic />
                    </>
                )}
                <NavHeader title={tNav(isFromSendFlow ? 'send' : 'withdraw')} />
                <div className="my-auto space-y-4 flex h-full flex-col justify-center">
                    <Card className="flex flex-row items-center gap-3 p-4">
                        <div className="flex size-12 shrink-0 items-center justify-center">
                            {confirmed ? (
                                <IconBubble className="app-success" icon="check" color="green" />
                            ) : (
                                <Badge status={receiptStatus} type="icon" />
                            )}
                        </div>
                        <div className="space-y-1">
                            <h1 className="text-body-s font-normal text-foreground-secondary">
                                {confirmed ? t('manteca.youJustWithdrew') : tCommon(STATUS_LABEL_KEYS[receiptStatus])}
                            </h1>
                            {/* The amounts come from the price lock or the booked withdrawal. */}
                            {successAmount && (
                                <div className="text-heading-s text-foreground-primary">{successAmount}</div>
                            )}
                            {successSubAmount && (
                                <p className="text-body-s text-foreground-secondary">{successSubAmount}</p>
                            )}
                            <h1 className="text-body-s font-normal text-foreground-secondary">
                                {t('manteca.toDestination', {
                                    destination:
                                        (!priceLock && bookedAmounts?.recipientAccount?.identifier) ||
                                        destinationAddress,
                                })}
                            </h1>
                        </div>
                    </Card>

                    {!!points && <PointsCard points={points} pointsDivRef={pointsDivRef} />}

                    <div className="space-y-4 w-full">
                        <Button
                            onClick={() => {
                                leaveToHome()
                                resetState()
                            }}
                            shadowSize="4"
                        >
                            {t('backToHome')}
                        </Button>
                    </div>
                </div>
            </div>
        )
    }

    if (step === 'failure') {
        return (
            <div className="flex min-h-inherit flex-col gap-8">
                <NavHeader title={tNav(isFromSendFlow ? 'send' : 'withdraw')} />
                <div className="my-auto space-y-4 flex h-full flex-col justify-center">
                    <CenteredStatusCard
                        title={tCommon(isFromSendFlow ? 'sendCouldNotComplete' : 'withdrawalCouldNotComplete')}
                        description={errorMessage}
                    >
                        <Button
                            onClick={() => {
                                resetState()
                                void stepper.reset()
                            }}
                            variant="primary"
                        >
                            {tCommon('tryAgain')}
                        </Button>
                        <LinkButton onClick={() => setIsSupportModalOpen(true)} className="self-center">
                            {tCommon('contactSupport')}
                        </LinkButton>
                    </CenteredStatusCard>
                </div>
            </div>
        )
    }
    return (
        <div className="flex min-h-inherit flex-col gap-8">
            {/* Explicit withdraw source keeps the KYC modal from offering add-money fallback routes. */}
            <InitiateKycModal
                source="withdraw_bank"
                cooldownActive={!!sumsubFlow.errorCooldown}
                prepPath="extended"
                taxIdCountry={selectedCountry?.id === 'AR' ? 'AR' : undefined}
                ctaTestId="kyc-identity-gate-cta"
                visible={showKycModal}
                onClose={() => setShowKycModal(false)}
                onVerify={async () => {
                    if (mantecaRejection.state === 'blocked') {
                        // blocked users cannot self-heal — route to support
                        const crisp =
                            typeof window !== 'undefined'
                                ? (window as Window & { $crisp?: string[][] }).$crisp
                                : undefined
                        if (crisp) {
                            crisp.push(['do', 'chat:open'])
                        }
                        setShowKycModal(false)
                        return
                    }
                    if (mantecaRejection.state === 'restart-identity') {
                        const opened = await sumsubFlow.handleRestartIdentity()
                        if (opened) setShowKycModal(false)
                    } else if (mantecaRejection.state === 'fixable') {
                        const opened = await sumsubFlow.handleFixableRejection(mantecaRejection)
                        if (opened) setShowKycModal(false)
                    } else {
                        const opened = await sumsubFlow.handleInitiateKyc('LATAM', undefined, true, selectedCountry?.id)
                        if (opened) setShowKycModal(false)
                    }
                }}
                isLoading={sumsubFlow.isLoading}
                error={sumsubFlow.error}
                variant={
                    mantecaRejection.state === 'blocked'
                        ? 'blocked'
                        : mantecaRejection.state === 'restart-identity'
                          ? 'restart_identity'
                          : mantecaRejection.state === 'fixable'
                            ? 'provider_rejection'
                            : isUserIdentityVerified
                              ? 'cross_region'
                              : 'default'
                }
                providerMessage={mantecaRejection.userMessage ?? undefined}
                reasonCode={mantecaRejection.reasonCode ?? undefined}
                verifyEntry={{ intent: 'LATAM', targetCountry: selectedCountry?.id }}
            />
            <SumsubKycModals flow={sumsubFlow} onCooldownClose={() => setShowKycModal(false)} />
            <KycControlFlowProvider value="kyc_provider_request">
                <SumsubKycWrapper
                    visible={limitIncreaseFlow.showWrapper}
                    accessToken={limitIncreaseFlow.accessToken}
                    onClose={limitIncreaseFlow.handleClose}
                    onComplete={limitIncreaseFlow.handleSdkComplete}
                    onRefreshToken={limitIncreaseFlow.refreshToken}
                    isMultiLevel
                />
            </KycControlFlowProvider>
            <NavHeader
                title={tNav(isFromSendFlow ? 'send' : 'withdraw')}
                onPrev={() => {
                    if (step === 'review') {
                        // clear the price lock; the field still holds the amount the user
                        // entered, and the review's error goes with its quote
                        setPriceLock(null)
                        setWithdrawInitRequest(null)
                        setErrorMessage(null)
                        void stepper.goTo('amount')
                    } else if (step === 'amount' && !isSavedAccount) {
                        void stepper.goTo('bank-details')
                    } else {
                        onBack()
                    }
                }}
            />

            {step === 'amount' && (
                <div className="my-auto space-y-4 flex h-full flex-col justify-center">
                    <div className="text-heading-xs text-foreground-primary">{t('amountToWithdraw')}</div>
                    {/* the balance error yields to the limits card only when that card renders */}
                    {/* a bank transfer on its way replaces the low-balance error with its note */}
                    <Field {...amountField} error={bankSent ? undefined : amountError}>
                        <AmountInput
                            key={amountFieldKey}
                            initialAmount={currencyAmount}
                            setPrimaryAmount={setCurrencyAmount}
                            setSecondaryAmount={setUsdAmount}
                            primaryDenomination={{
                                symbol: currencyCode!,
                                price: currencyPrice!.sell,
                                decimals: 2,
                            }}
                            secondaryDenomination={{
                                symbol: 'USD',
                                price: 1,
                                decimals: 2,
                            }}
                            setCurrentDenomination={(symbol) => setIsAmountTypedInUsd(symbol.toUpperCase() === 'USD')}
                            // a filled balance means "withdraw everything": the USD amount is the one to
                            // deliver, until the user types
                            onBalanceFilled={() => setAmountEnteredIn('usd')}
                            onAmountTyped={(symbol) => {
                                if (priceLock) setPriceLock(null)
                                setAmountEnteredIn(symbol.toUpperCase() === 'USD' ? 'usd' : 'local')
                            }}
                            walletBalance={balance !== undefined ? formattedSpendableBalance : undefined}
                            // the amount field is in the local currency while the balance row is
                            // usd, so the fill converts with currencyPrice.sell — the same
                            // "1 USD = X" rate this screen already shows on the confirm step
                            balanceFillAmount={
                                spendableBalanceDecimal !== undefined && currencyPrice
                                    ? spendableBalanceDecimal * currencyPrice.sell
                                    : undefined
                            }
                        />
                    </Field>

                    {/* limits warning/error card - uses centralized helper for props */}
                    {limitsCardProps && (
                        <LimitsWarningCard
                            {...limitsCardProps}
                            showSupportLink={!overLimit && limitsCardProps.showSupportLink}
                            onIncreaseLimits={overLimit ? undefined : onIncreaseLimits}
                            isIncreaseLimitsLoading={increaseLimitsLoading}
                        />
                    )}
                    {fundOriginBlockedGeo && (
                        <Button
                            variant="secondary"
                            className="w-full"
                            onClick={() => void openLimitIncrease(fundOriginBlockedGeo, 'uif_block')}
                            data-testid="withdraw-manteca-increase-limits-cta"
                        >
                            {tLimits('increase.cta')}
                        </Button>
                    )}

                    <WithdrawAddMoneyActions
                        short={isBalanceShort}
                        addMoney={addMoney}
                        // the displayed balance the amount gate reads (never the live one, which can differ
                        // mid-refetch), and never more than the amount asked (Chip on ui#4341)
                        balanceUsd={spendableBalanceOffer(
                            spendableBalanceDecimal === undefined
                                ? undefined
                                : Math.min(spendableBalanceDecimal, Number(usdAmount) || 0),
                            MIN_MANTECA_WITHDRAW_AMOUNT
                        )}
                        onSpendBalance={withdrawBalance}
                        onContinue={() => {
                            if (!continueDisabled) void handlePrepareReview()
                        }}
                        fromSendFlow={isFromSendFlow}
                        testId="withdraw-manteca-add-money"
                    >
                        {overLimit ? (
                            <OverLimitButton
                                action={overLimit}
                                onIncreaseLimits={onIncreaseLimits}
                                loading={increaseLimitsLoading}
                                // only Brazil's request answers here; Argentina's opens its own drawer
                                failed={isBrEligible && !!limitIncreaseFlow.error}
                                submitted={isBrEligible && limitIncreaseFlow.isComplete}
                            />
                        ) : (
                            <Button
                                variant="primary"
                                shadowSize="4"
                                onClick={handlePrepareReview}
                                loading={isLockingPrice}
                                disabled={continueDisabled}
                                className="w-full"
                            >
                                {tCommon('continue')}
                            </Button>
                        )}
                    </WithdrawAddMoneyActions>
                    {/* The price lock runs from this step, so its failure shows here.
                        An amount error already shows under the input. */}
                    {(errorMessage || sumsubFlow.error) && !amountError && (
                        <Callout priority="error">
                            <CooldownErrorText message={(errorMessage || sumsubFlow.error)!} />
                        </Callout>
                    )}
                </div>
            )}

            {step === 'bank-details' && (
                <div className="my-auto space-y-4 flex h-full flex-col justify-center">
                    {/* Bank Details Form */}
                    <div className="space-y-4">
                        <h2 className="text-heading-card text-foreground-primary">
                            {t('manteca.enterAccountDetails')}
                        </h2>
                        <p className="text-body-s text-foreground-secondary">
                            {t('manteca.accountDetailsHint', { country: selectedCountry?.id ?? '' })}
                        </p>
                        <div className="space-y-2">
                            <Field error={fieldError}>
                                <ValidatedInput
                                    value={destinationAddress}
                                    placeholder={t('manteca.destinationLabel', { country: selectedCountry?.id ?? '' })}
                                    onUpdate={(update) => {
                                        setDestinationConfirmed(false)
                                        setDestinationAddress(update.value)
                                        setIsDestinationAddressValid(update.isValid)
                                        setIsDestinationAddressChanging(update.isChanging)
                                        if (update.isValid || update.value === '') {
                                            setFieldError(null)
                                            setErrorMessage(null)
                                        }
                                    }}
                                    validate={validateDestinationAddress}
                                />
                            </Field>
                            {countryConfig?.needsAccountType && (
                                <BaseSelect
                                    value={accountType ?? undefined}
                                    onValueChange={(value) => {
                                        setAccountType(MantecaAccountType[value as keyof typeof MantecaAccountType])
                                    }}
                                    options={countryConfig.validAccountTypes.map((type) => ({
                                        label: type,
                                        value: type,
                                    }))}
                                    placeholder={t('manteca.selectAccountType')}
                                />
                            )}
                            {countryConfig?.needsBankCode && (
                                <BaseSelect
                                    value={selectedBank?.code}
                                    onValueChange={(value) => {
                                        const bank = countryConfig.validBankCodes.find((b) => b.code === value)
                                        if (bank) setSelectedBank({ code: bank.code, name: bank.name })
                                    }}
                                    options={countryConfig.validBankCodes.map((bank) => ({
                                        label: bank.name,
                                        value: bank.code,
                                    }))}
                                    placeholder={t('manteca.selectBank')}
                                />
                            )}

                            <div className="flex items-center gap-2 text-body-s text-foreground-secondary">
                                <span>{tCommon('ownAccountOnly')}</span>
                            </div>
                        </div>

                        <Button
                            onClick={() => {
                                setDestinationConfirmed(true)
                                void stepper.goTo('amount')
                            }}
                            disabled={
                                !isCompleteBankDetails || isDestinationAddressChanging || !isDestinationAddressValid
                            }
                            loading={isDestinationAddressChanging}
                            className="w-full"
                            shadowSize="4"
                        >
                            {tCommon('continue')}
                        </Button>

                        {(errorMessage || sumsubFlow.error) && (
                            <Callout priority="error">
                                <CooldownErrorText message={(errorMessage || sumsubFlow.error)!} />
                            </Callout>
                        )}
                    </div>
                </div>
            )}

            {step === 'review' && (
                <div className="my-auto space-y-4 flex h-full flex-col justify-center">
                    <Card className="p-4">
                        <div className="space-x-3 flex items-center">
                            {/* a confirm card shows its counterparty at 32, one leading
                                element: the flag, with the bank bubble if it fails to
                                load (same as WithdrawBankReviewView) */}
                            <AvatarWithBadge
                                size="s"
                                logo={getFlagUrl(countryFlagCode)}
                                fallback={<IconBubble {...CONCEPT_ICONS.bank} size="s" />}
                            />
                            <div>
                                <p className="flex items-center gap-1 text-center text-body-s text-foreground-secondary">
                                    <Icon name="arrow-up" size={10} /> {t('manteca.youreWithdrawing')}
                                </p>
                                <p className="text-heading-s text-foreground-primary">
                                    {isAmountTypedInUsd ? usdLine : localLine}
                                </p>
                                <p className="text-body-s text-foreground-secondary">
                                    {isAmountTypedInUsd ? localLine : usdLine}
                                </p>
                            </div>
                        </div>
                    </Card>
                    {/* Review Summary */}
                    <Card className="space-y-0 px-4">
                        <PaymentInfoRow
                            label={t('manteca.destinationLabel', { country: selectedCountry?.id ?? '' })}
                            value={destinationAddress}
                        />
                        <PaymentInfoRow
                            label={
                                <span className="flex items-center gap-1">
                                    {t('manteca.exchangeRate')}
                                    {/* the review rate is this withdrawal's price lock, not a QR payment's */}
                                    <RateHelpTrigger
                                        currency={currencyCode!}
                                        lockedRate={Number(priceLock?.price ?? currencyPrice!.sell)}
                                        lockMode={priceLock ? 'withdraw' : 'indicative'}
                                    />
                                </span>
                            }
                            value={`1 USD = ${formatFiatRate(priceLock?.price ?? currencyPrice!.sell, locale)} ${currencyCode!.toUpperCase()}`}
                            hideBottomBorder
                        />
                    </Card>

                    <Button
                        icon="arrow-up"
                        stationary
                        onClick={handleWithdraw}
                        // A quote refresh (cooldown wait included) owns the
                        // button: nothing may be signed against the old lock.
                        loading={isLoading || isLockingPrice}
                        disabled={
                            // settling failure is retryable — don't dead-end the button on it.
                            // A failed re-quote is retryable too: the tap fetches
                            // a new quote and cannot submit the dead one.
                            (!!errorMessage &&
                                errorCode !== 'balanceSettling' &&
                                errorCode !== 'paymentNotSent' &&
                                !(errorCode && RETRYABLE_PASSKEY_CODES.has(errorCode)) &&
                                !requoteFailed) ||
                            isLoading ||
                            isLockingPrice ||
                            pendingSend.isPending
                        }
                        shadowSize="4"
                    >
                        {isLoading ? tLoading(loadingStateKey(loadingState)) : tNav('withdraw')}
                    </Button>
                    {/* Neutral controller-rotation notice — the quote moved, the payment did not fail */}
                    {quoteUpdatedNotice && !errorMessage && (
                        <Callout priority="info" data-testid="quote-updated-notice">
                            {quoteUpdatedNotice}
                        </Callout>
                    )}
                    {(errorMessage || sumsubFlow.error) && (
                        <Callout priority="error">
                            <CooldownErrorText message={(errorMessage || sumsubFlow.error)!} />
                        </Callout>
                    )}
                </div>
            )}
        </div>
    )
}
