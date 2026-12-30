'use client'

import { MutationResponseTimeoutError } from '@/utils/connection-timeout-error'
import { usePendingChargeSend } from '@/features/payments/shared/hooks/usePendingChargeSend'
import {
    chargeOrderState,
    isAbandonedClaim,
    pendingChargeSendKey,
    readPendingChargeSend,
    type PendingChargeSend,
} from '@/features/payments/shared/utils/pending-charge-send'
import { useAuth } from '@/context/authContext'
import { PaymentConfirmingView } from '@/features/payments/shared/components/PaymentConfirmingView'
import { formatBankAmount } from '@/utils/currency'
import { isDemoMode } from '@/utils/demo'

import ActionModal from '@/components/Global/ActionModal'
import SlideToConfirm from '@/components/0_Bruddle/SlideToConfirm'
import AddressLink from '@/components/Global/AddressLink'
import PaymentSuccessView from '@/features/payments/shared/components/PaymentSuccessView'
import ConfirmWithdrawView from '@/features/withdraw/views/ConfirmWithdrawView'
import InitialWithdrawView from '@/features/withdraw/views/InitialWithdrawView'
import ScannedDestinationPayView from '@/features/withdraw/views/ScannedDestinationPayView'
import { useWithdrawFlow } from '@/features/withdraw/WithdrawFlowContext'
import { useWithdrawAmount } from '@/features/withdraw/useWithdrawAmount'
import { useFlowStepper } from '@/hooks/useFlowStepper'
import { WITHDRAW_CRYPTO_STEPS, type WithdrawData } from '@/features/withdraw/types'
import { cryptoStepGuards } from '@/features/withdraw/step-guards'
import { cryptoWithdrawMinUsd, validateCryptoWithdrawAmount } from '@/features/withdraw/amount-validation'
import { useWallet } from '@/hooks/wallet/useWallet'
import { SpendRecoveryAbortedError } from '@/hooks/wallet/signSpendRetry'
import { markSpendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'
import { chargesApi } from '@/services/charges'
import type { CreateChargeRequest, TCharge } from '@/services/services.types'
import { NATIVE_TOKEN_ADDRESS } from '@/utils/token.utils'
import { isWithdrawFeeDisproportionate, feeConsumesWithdrawal } from '@/utils/cross-chain-fee.utils'
import { isAmountWithinBalance } from '@/utils/balance.utils'
import { isBelowRhinoMinDeposit, resolveWithdrawAmount } from '@/utils/withdraw.utils'
import * as peanutInterfaces from '@/interfaces/peanut-sdk-types'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { captureMessage } from '@sentry/nextjs'
import { captureNetworkTriagedFailure } from '@/utils/network-triage'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { useSafeBack } from '@/hooks/useSafeBack'
import { WITHDRAW_BACK_FALLBACK_URL } from '@/features/withdraw/routes'
import { useSendFlowOrigin } from '@/hooks/useSendFlowOrigin'
import type { Address, Hash, Hex, TransactionReceipt } from 'viem'
import { parseUnits, formatUnits } from 'viem'
import { WithdrawAmountView } from '@/features/withdraw/views/WithdrawAmountView'
import { tokenSelectorContext } from '@/context/tokenSelector.context'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN, PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useCrossChainTransfer } from '@/features/payments/shared/hooks/useCrossChainTransfer'
import { isQuoteNearExpiry } from '@/services/rhino-bridge'
import { usePaymentRecorder } from '@/features/payments/shared/hooks/usePaymentRecorder'
import { isStableCoin, isTxReverted, printableAddress, validateEnsName } from '@/utils/general.utils'
import { appBaseUrl } from '@/utils/url.utils'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useTranslations } from 'next-intl'
import { resolveSettledTxHash } from '@/utils/settled-tx-hash.utils'
import { toError } from '@/utils/to-error'
import { useSavedAddresses } from '@/hooks/useSavedAddresses'
import SaveAddressPrompt from '@/features/withdraw/components/AddressBook/SaveAddressPrompt'
import { savedAddressLabel } from '@/utils/saved-address.utils'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { ADD_MONEY_RETURN_PARAM, keepWithdrawAddMoneyReturn } from '@/features/withdraw/add-money-return'
import type { WithdrawShortfall } from '@/features/withdraw/components/WithdrawShortfallActions'

/** One withdrawal per destination at a time: the double-send guard's intent. */
const withdrawIntent = ({ chain, address }: Pick<WithdrawData, 'chain' | 'address'>) =>
    `withdraw-crypto:${chain.chainId}:${address.toLowerCase()}`

export default function WithdrawCryptoPage() {
    const t = useTranslations('withdraw')
    const tCommon = useTranslations('common')
    const tErrors = useTranslations('errors')
    const tNav = useTranslations('navigation')
    const toFriendlyError = useFriendlyError()
    const userId = useAuth().user?.user?.userId
    const { isFromSendFlow } = useSendFlowOrigin()
    const onBack = useSafeBack(isFromSendFlow ? '/send' : WITHDRAW_BACK_FALLBACK_URL)
    const {
        address,
        sendTransactions,
        sendMoney,
        spendableBalance,
        formattedSpendableBalance,
        availableSpendableBalance,
        isSpendableBalanceReady,
        isSpendableBalanceSettled,
    } = useWallet()
    const {
        resetTokenContextProvider,
        selectedChainID,
        selectedTokenAddress,
        setSelectedChainID,
        setSelectedTokenAddress,
    } = useContext(tokenSelectorContext)
    const {
        isMaxWithdrawal,
        setIsMaxWithdrawal,
        withdrawData,
        setWithdrawData,
        showCompatibilityModal,
        setShowCompatibilityModal,
        isPreparingReview,
        setIsPreparingReview,
        paymentError,
        setPaymentError,
        error: withdrawError,
        setError: setWithdrawError,
        chargeDetails,
        setChargeDetails,
        transactionHash,
        setTransactionHash,
        paymentDetails,
        setPaymentDetails,
        setRecipient,
        setIsValidRecipient,
        recipient,
        scannedRecipient,
        setScannedRecipient,
        addMoneyReturn,
    } = useWithdrawFlow()

    // A scanned destination opens on the pay screen (address, amount and
    // pickers together) instead of the destination form and the amount step.
    // Only while the flow still holds the recipient: a refresh loses both and
    // falls back to the form. A scanned ENS name that misses on a newly picked
    // network keeps its name and loses its address, so the name keeps the
    // screen and the user picks another network there.
    const scannedEntry = recipient.address || recipient.name ? scannedRecipient : null
    const [isPaymentStatusUnknown, setIsPaymentStatusUnknown] = useState(false)
    // the recovery read the charge as booked: its owner holds the proof, even
    // when neither the marker nor the charge carries the transfer hash
    const [isRecoveredComplete, setIsRecoveredComplete] = useState(false)
    // Broadcasting an operation or funding a bridge does not prove delivery.
    const [deliveredChargeId, setDeliveredChargeId] = useState<string | null>(null)

    // the one typed amount (USD), carried in the URL from the shared amount step
    const [amountToWithdraw, setAmountToWithdraw] = useWithdrawAmount()
    // back from a bank page or /verify opened by "Add $X" (TASK-25467): the destination comes back with it
    const [destination, setDestination] = useState<Omit<WithdrawData, 'amount'> | null>(
        () => addMoneyReturn?.destination ?? null
    )
    // and the scanned pay screen's network and token
    useEffect(() => {
        if (!addMoneyReturn?.pick) return
        setSelectedChainID(addMoneyReturn.pick.chainId)
        setSelectedTokenAddress(addMoneyReturn.pick.tokenAddress)
    }, [addMoneyReturn, setSelectedChainID, setSelectedTokenAddress])
    const filledFromBalance = useRef<string | null>(null)
    const usdAmount = amountToWithdraw

    // What the withdrawal should actually move: a max withdrawal (balance tap,
    // unedited) settles the sub-cent remainder too, so the wallet reaches a
    // true zero instead of stranding dust that displays as $0.00. Resolved
    // against the live balance; frozen per charge the moment the request/charge
    // is created (setupAmountRef). See resolveWithdrawAmount for the guard
    // that keeps a moved balance from changing what the user agreed to.
    const liveResolvedAmount = useMemo(
        () => resolveWithdrawAmount(amountToWithdraw, spendableBalance, isMaxWithdrawal, PEANUT_WALLET_TOKEN_DECIMALS),
        [amountToWithdraw, spendableBalance, isMaxWithdrawal]
    )

    // own key, not the bank one: pt-BR "saque" means a Pix withdrawal (glossary.pt-br.md)
    const belowMinimumText = useCallback(
        (minUsd: number) =>
            t(isFromSendFlow ? 'errors.minimumSend' : 'errors.minimumCryptoWithdrawal', {
                amount: formatBankAmount(minUsd, 'USD'),
            }),
        [t, isFromSendFlow]
    )

    // recipient → amount → review → success as named screen ids in the URL. The guards
    // cover refresh/deep-link into a step whose prepared state (charge, route)
    // did not survive — and the success step additionally demands EXECUTION
    // proof (the broadcast transaction identifier), so a hand-edited
    // ?step=success can never render a success screen for a transfer that
    // never ran (Chip review, PR #2917).
    const stepper = useFlowStepper({
        steps: WITHDRAW_CRYPTO_STEPS,
        guards: cryptoStepGuards({
            hasDestination: !!destination,
            prepared: !!(chargeDetails && withdrawData),
            // a recovery that could not confirm the outcome shows the
            // confirming screen, which claims nothing
            executed: !!transactionHash || isPaymentStatusUnknown || isRecoveredComplete,
        }),
    })

    // hooks for route calculation and payment recording
    const {
        transactions,
        receiveAmount,
        payAmount,
        feeUsd,
        minDepositLimitUsd,
        isCalculating,
        isXChain,
        isDiffToken,
        error: routeError,
        isFeeEstimationError,
        quoteExpiresAt,
        calculate: calculateRoute,
        reset: resetRouteCalculation,
    } = useCrossChainTransfer()

    const { isRecording, error: recordError, recordPayment, reset: resetPaymentRecorder } = usePaymentRecorder()

    // The USD amount the request/charge rows were created for, pinned to the
    // charge id. The confirm leg broadcasts THIS, not the still-editable
    // `?amount=` — otherwise an edit between review and confirm moves a
    // different amount on-chain than the records say (Chip review round 4).
    const setupAmountRef = useRef<{ chargeId: string; amountUsd: string } | null>(null)

    // Only drafts created by this mounted flow belong to its cleanup. Once
    // signing starts, a transport failure is ambiguous: never cancel that charge.
    const draftRef = useRef<{ id: string; signingStarted: boolean } | null>(null)
    // Charges this page cancelled, or paid: nothing is quoted or sent for them again.
    const closedChargeIdsRef = useRef(new Set<string>())
    const setupGenerationRef = useRef(0)
    const setupInFlightRef = useRef(false)
    const cancelUnpaidDraft = useCallback((id: string) => {
        closedChargeIdsRef.current.add(id)
        void chargesApi.cancel(id).catch((error: unknown) => {
            void captureNetworkTriagedFailure(error, {
                tags: { ...criticalFlowTags('withdraw-crypto'), withdraw_step: 'cancel-draft' },
                extra: { chargeId: id },
            })
        })
    }, [])
    const abandonDraft = useCallback(() => {
        ++setupGenerationRef.current
        setIsPreparingReview(false)
        const draft = draftRef.current
        if (!draft || draft.signingStarted) return
        draftRef.current = null
        cancelUnpaidDraft(draft.id)
    }, [cancelUnpaidDraft, setIsPreparingReview])

    useEffect(() => () => abandonDraft(), [abandonDraft])
    const previousStepRef = useRef(stepper.step)
    useEffect(() => {
        if (previousStepRef.current === 'review' && stepper.step !== 'review') {
            abandonDraft()
            // a quote still on its way, or waiting for the last one to expire, is for the review just left
            if (isCalculating) resetRouteCalculation()
        }
        previousStepRef.current = stepper.step
    }, [stepper.step, abandonDraft, isCalculating, resetRouteCalculation])

    // local state for transaction execution
    const [isSendingTx, setIsSendingTx] = useState(false)
    // crypto address book: prompt to save the destination on review, label it when already saved
    const { findSaved, save: saveAddress } = useSavedAddresses()
    const [saveToBook, setSaveToBook] = useState(false)
    const [bookNickname, setBookNickname] = useState('')
    const existingSaved = withdrawData ? findSaved(withdrawData.chain.chainId, withdrawData.address) : undefined
    const trimmedBookNickname = bookNickname.trim()
    // success screen: the saved nickname, or the one just chosen at submit
    const successNickname = existingSaved?.nickname ?? (saveToBook && trimmedBookNickname ? trimmedBookNickname : null)
    // The USD amount the executed withdrawal actually moved (the charge-pinned
    // broadcast amount). The success screen and the completion analytics read
    // THIS — `?amount=` stays user-editable after execution, and rendering it
    // would let a URL edit forge the receipt (Chip round 7).
    const [executedAmountUsd, setExecutedAmountUsd] = useState<string | null>(null)

    // helper to manage errors consistently
    const setError = useCallback(
        (error: string | null) => {
            setPaymentError(error)
            // also set the withdraw flow error state for display in InitialWithdrawView
            setWithdrawError({
                showError: !!error,
                errorMessage: error || '',
            })
        },
        [setPaymentError, setWithdrawError]
    )

    const clearErrors = useCallback(() => {
        setError(null)
    }, [setError])

    // The double-send guard (usePendingChargeSend): one withdrawal per
    // destination at a time, and a lost answer is read back, never re-sent.
    const readCharge = useCallback(
        async ({ chargeId }: PendingChargeSend) => {
            const found = await chargesApi.get(chargeId)
            return {
                state: chargeOrderState(found.status),
                txHash: found.fulfillmentPayment?.payerTransactionHash as Hash | undefined,
                show: () => {
                    setChargeDetails(found)
                    // A recovery resumed on the amount step, after a revisit,
                    // reads an earlier withdrawal: its screens show its own
                    // destination and amount, never the ones typed since.
                    if (!withdrawData && destination) setWithdrawData({ ...destination, amount: found.tokenAmount })
                    setExecutedAmountUsd((amount) => amount ?? found.currencyAmount ?? null)
                },
            }
        },
        [setChargeDetails, withdrawData, destination, setWithdrawData]
    )
    const recordFoundPayment = useCallback(
        async ({ chargeId }: PendingChargeSend, txHash: Hash) => {
            const payment = await recordPayment({
                chargeId,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: address as Address,
            })
            return () => setPaymentDetails(payment)
        },
        [recordPayment, address, setPaymentDetails]
    )
    // Pay again (`INITIAL`) stays on the screen the recovery ran on: the
    // review of this charge, or the amount step, where Continue then creates
    // a new charge for the amount typed there.
    const showRecoveredView = useCallback(
        (view: 'INITIAL' | 'STATUS') => {
            if (view === 'STATUS') void stepper.goTo('success')
        },
        [stepper]
    )
    const showRecoveryError = useCallback((error: { errorMessage: string }) => setError(error.errorMessage), [setError])
    // The destination picked on this visit, before any charge exists, so a
    // withdrawal to it that is still pending holds Continue on the amount step
    // and is read back there (Release 171 review, ui-money#3).
    const intentDestination = destination ?? withdrawData
    const pendingSend = usePendingChargeSend({
        intent: intentDestination ? withdrawIntent(intentDestination) : null,
        walletAddress: address as Address | undefined,
        readOrder: readCharge,
        recordPayment: recordFoundPayment,
        canResume:
            stepper.step === 'review' || stepper.step === 'amount' || (stepper.step === 'recipient' && !!scannedEntry),
        // the success step's execution proof is the hash the recovery found,
        // or the booked charge it read
        setIsSuccess: setIsRecoveredComplete,
        setTxHash: setTransactionHash,
        setIsPaymentStatusUnknown,
        setCurrentView: showRecoveredView,
        setError: showRecoveryError,
    })

    // The scanned pay screen holds Continue only while its live pick is the
    // destination the guard holds: another network of the address has its own hold.
    const holdsScannedPick =
        pendingSend.isPending &&
        !!destination &&
        String(destination.chain.chainId) === selectedChainID &&
        destination.address.toLowerCase() === recipient.address.toLowerCase()

    // combined processing state: a send that may still land keeps Confirm off
    const isProcessing = isSendingTx || isRecording || pendingSend.isPending || pendingSend.isRecovering

    // reset on mount
    useEffect(() => {
        setChargeDetails(null)
        setTransactionHash(null)
        setPaymentDetails(null)
        resetRouteCalculation()
        resetPaymentRecorder()
    }, [setChargeDetails, setTransactionHash, setPaymentDetails, resetRouteCalculation, resetPaymentRecorder])

    // clear errors when amount changes (the charge pinned to the old amount
    // goes with them; setupAmountRef only ever resolves against the live charge)
    useEffect(() => {
        if (amountToWithdraw) {
            abandonDraft()
            clearErrors()
            setChargeDetails(null)
        }
    }, [amountToWithdraw, clearErrors, setChargeDetails, abandonDraft])

    // propagate route/record errors
    useEffect(() => {
        const error = routeError || recordError
        if (error) {
            setPaymentError(error)
        }
    }, [routeError, recordError, setPaymentError])

    const quoteAmount =
        setupAmountRef.current?.chargeId === chargeDetails?.uuid
            ? (setupAmountRef.current?.amountUsd ?? liveResolvedAmount)
            : liveResolvedAmount

    // Quote the route (Rhino preview + SDA / bridge quote, or the same-chain
    // tx). Runs on entering the review step and again before signing when the
    // quote on screen has expired.
    const quoteRoute = useCallback(() => {
        if (!chargeDetails || !withdrawData || !address || closedChargeIdsRef.current.has(chargeDetails.uuid))
            return Promise.resolve()
        return calculateRoute({
            source: {
                address: address as Address,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                // USD-denominated; source token is USDC (1:1). Required for
                // the bridge path's 'pay' mode (cross-chain ETH/etc). Pinned
                // to the amount the charge was created for — the URL param
                // stays editable and must not re-route the quote.
                tokenAmount: quoteAmount,
            },
            destination: {
                recipientAddress: chargeDetails.requestLink.recipientAddress as Address,
                tokenAddress: chargeDetails.tokenAddress as Address,
                tokenAmount: chargeDetails.tokenAmount,
                tokenDecimals: chargeDetails.tokenDecimals,
                tokenType: Number(chargeDetails.tokenType),
                chainId: chargeDetails.chainId,
            },
            context: 'withdraw',
            contextId: chargeDetails.uuid,
            senderPeanutWalletAddress: address as Address,
        })
    }, [chargeDetails, withdrawData, calculateRoute, address, quoteAmount])

    // prepare transaction when entering the review step
    useEffect(() => {
        if (stepper.step === 'review' && !isProcessing) void quoteRoute()
    }, [stepper.step, quoteRoute, isProcessing])

    const handleSetupReview = useCallback(
        async (data: Omit<WithdrawData, 'amount'>) => {
            if (setupInFlightRef.current) return
            // Read for the tapped destination, not the guard's intent: the pay
            // screen picks its network at this tap, so the intent may still name
            // another one. A new charge while an earlier withdrawal to the same
            // destination is unresolved would let its recovery swap that charge
            // in under the new amount.
            const held = userId ? readPendingChargeSend(pendingChargeSendKey(userId, withdrawIntent(data))) : null
            if (held && !isAbandonedClaim(held)) return
            // fresh review → fresh save prompt (a previous destination's nickname must not carry over)
            setSaveToBook(false)
            setBookNickname('')
            if (!amountToWithdraw) {
                console.error('Amount to withdraw is not set or not available from context')
                setError(t('errors.amountMissing'))
                return
            }

            // `?amount=` is user-editable URL text — validate and normalize it
            // BEFORE any request/charge is persisted (Chip review round 4):
            // finite, positive, plain-decimal, within the loaded balance.
            // Validate the RESOLVED amount — for a max withdrawal that is the
            // full-precision balance, for anything else the typed value. The
            // render checks the route minimum live and disables Continue below
            // it; this re-check holds at the tap because Rhino parks (doesn't
            // auto-refund) deposits below the route minimum, so no
            // request/charge may be created for one. amountToWithdraw is USD.
            const minUsd = cryptoWithdrawMinUsd(data.chain.chainId, data.token.address)
            const amountCheck = validateCryptoWithdrawAmount(liveResolvedAmount, spendableBalance, minUsd)
            if (!amountCheck.ok) {
                setError(
                    amountCheck.reason === 'insufficientBalance'
                        ? tErrors('notEnoughBalanceAddFunds')
                        : amountCheck.reason === 'balanceLoading'
                          ? t('errors.prepareFailed')
                          : amountCheck.reason === 'belowMinimum'
                            ? belowMinimumText(minUsd)
                            : t('errors.invalidAmount')
                )
                return
            }
            const amountUsd = amountCheck.normalized

            abandonDraft()
            const generation = setupGenerationRef.current
            setupInFlightRef.current = true
            clearErrors()
            setChargeDetails(null)
            // a NEW attempt invalidates the previous one's execution proof —
            // without this, ?step=success re-renders the old success screen
            // while the new attempt is mid-flight (Chip round 7)
            setTransactionHash(null)
            setExecutedAmountUsd(null)
            setDeliveredChargeId(null)
            setIsRecoveredComplete(false)
            setIsPreparingReview(true)

            try {
                // AmountInput's primary denomination is USD ($), so amountUsd is
                // what the user spends. A stablecoin delivers it 1:1. For ETH and
                // BNB the destination amount is unknown, so omit it and let the
                // API record what actually arrives at completion (TASK-23850).
                const usdValue = parseFloat(amountUsd)
                const isNativeDestination = data.token.address.toLowerCase() === NATIVE_TOKEN_ADDRESS.toLowerCase()
                const destinationTokenAmount = isStableCoin(data.token.symbol) ? amountUsd : '0'

                const completeWithdrawData = { ...data, amount: destinationTokenAmount }
                setWithdrawData(completeWithdrawData)
                const recipientEnsName = recipient.name?.trim().toLowerCase()
                const chargePayload: CreateChargeRequest = {
                    pricing_type: 'fixed_price',
                    local_price: { amount: usdValue.toString(), currency: 'USD' },
                    baseUrl: appBaseUrl(),
                    requestProps: {
                        chainId: completeWithdrawData.chain.chainId.toString(),
                        ...(isNativeDestination ? {} : { tokenAmount: destinationTokenAmount }),
                        tokenAddress: completeWithdrawData.token.address,
                        tokenType: isNativeDestination
                            ? peanutInterfaces.EPeanutLinkType.native
                            : peanutInterfaces.EPeanutLinkType.erc20,
                        tokenSymbol: completeWithdrawData.token.symbol,
                        tokenDecimals: Number(completeWithdrawData.token.decimals),
                        recipientAddress: completeWithdrawData.address,
                        // Withdrawing to a name is still paying at one, and the
                        // input keeps the name that produced this address.
                        ...(validateEnsName(recipientEnsName) ? { recipientEnsName } : {}),
                    },
                    transactionType: 'WITHDRAW',
                }
                const createdCharge: TCharge = await chargesApi.create(chargePayload)

                if (!createdCharge || !createdCharge.data || !createdCharge.data.id) {
                    throw new Error(t('errors.chargeFailed'))
                }

                if (generation !== setupGenerationRef.current) {
                    cancelUnpaidDraft(createdCharge.data.id)
                    return
                }
                draftRef.current = { id: createdCharge.data.id, signingStarted: false }
                const fullChargeDetails = await chargesApi.get(createdCharge.data.id)
                if (generation !== setupGenerationRef.current) return

                // the confirm leg broadcasts the amount these records were
                // created for — never re-read from the editable URL
                setupAmountRef.current = { chargeId: fullChargeDetails.uuid, amountUsd }

                setChargeDetails(fullChargeDetails)
                setShowCompatibilityModal(true)
            } catch (err) {
                if (generation !== setupGenerationRef.current) return
                const failedDraft = draftRef.current
                draftRef.current = null
                if (failedDraft && !failedDraft.signingStarted) cancelUnpaidDraft(failedDraft.id)
                void captureNetworkTriagedFailure(err, {
                    tags: { ...criticalFlowTags('withdraw-crypto'), withdraw_step: 'setup-review' },
                    analytics: {
                        event: ANALYTICS_EVENTS.WITHDRAW_FAILED,
                        props: {
                            method_type: 'crypto',
                            stage: 'setup',
                            error_name: err instanceof Error ? err.name : 'unknown',
                        },
                    },
                })
                console.error('Error during setup review (charge creation):', err)
                const errorMessage = err instanceof Error && err.message ? err.message : t('errors.prepareFailed')
                setError(errorMessage)
            } finally {
                setupInFlightRef.current = false
                if (generation === setupGenerationRef.current) setIsPreparingReview(false)
            }
        },
        [
            userId,
            amountToWithdraw,
            liveResolvedAmount,
            spendableBalance,
            clearErrors,
            setChargeDetails,
            setTransactionHash,
            setIsPreparingReview,
            abandonDraft,
            cancelUnpaidDraft,
            setWithdrawData,
            setShowCompatibilityModal,
            setError,
            recipient,
            t,
            tErrors,
            belowMinimumText,
        ]
    )

    const handleCompatibilityProceed = useCallback(() => {
        setShowCompatibilityModal(false)
        if (chargeDetails && withdrawData) {
            void stepper.goTo('review')
        } else {
            console.error('Proceeding to confirm, but charge details or withdraw data are missing.')
            setError(t('errors.confirmDetailsFailed'))
        }
    }, [chargeDetails, withdrawData, stepper, setShowCompatibilityModal, setError, t])

    // True when the withdraw needs a Rhino path (SDA or bridge swap) rather
    // than a direct USDC transfer. Crosses a chain boundary OR a token
    // boundary — `isCrossChainWithdrawal` historically only checked chains,
    // which silently downgraded cross-token same-chain (USDC → ETH on Arb)
    // to a plain USDC.transfer to the recipient.
    const isCrossChainWithdrawal = useMemo<boolean>(() => {
        if (!withdrawData || !chargeDetails) return false
        return isXChain || isDiffToken
    }, [withdrawData, chargeDetails, isXChain, isDiffToken])

    const handleConfirmWithdrawal = useCallback(async () => {
        if (!chargeDetails || !withdrawData || !amountToWithdraw || !address) {
            console.error('Withdraw data, active charge details, or amount missing for final confirmation')
            setError(t('errors.essentialInfoMissing'))
            return
        }

        if (closedChargeIdsRef.current.has(chargeDetails.uuid)) return
        if (!transactions || transactions.length === 0) {
            // Nothing prepared — the route never resolved, an expiry refresh
            // failed, or a route error (a quote rate-limit 429, a quote
            // failure) left nothing built. Quote again instead of dead-ending
            // on "not prepared"; a persistent failure keeps surfacing through
            // routeError. One recalculation at a time: a double-tap must not
            // provision twice (each provision binds the charge to its quote on
            // the API) or race the route state.
            clearErrors()
            if (isCalculating) return
            void quoteRoute()
            return
        }

        // The numbers on screen are Rhino's quote only until it expires. Decide
        // that NOW, at the tap — a render-time flag goes stale on a screen left
        // open — with the signing lead time the bridge path uses. Past expiry,
        // refresh and let the user confirm the fresh numbers instead of signing
        // a stale pay amount.
        if (quoteExpiresAt && isQuoteNearExpiry(quoteExpiresAt)) {
            clearErrors()
            await quoteRoute()
            return
        }

        // Broadcast the amount the charge was created for (pinned at setup) —
        // `?amount=` stays editable between review and confirm, and re-reading
        // it here would move a different amount on-chain than the records say.
        // Re-validate it against the LIVE balance right before the money moves
        // (Chip review round 4).
        const pinnedAmount =
            setupAmountRef.current?.chargeId === chargeDetails.uuid ? setupAmountRef.current.amountUsd : null
        // no route minimum here: setup checked it against this pinned amount,
        // and the review CTA gates Rhino's quoted minimum (belowMinimumMessage)
        const amountCheck = validateCryptoWithdrawAmount(pinnedAmount ?? liveResolvedAmount, spendableBalance, 0)
        if (!amountCheck.ok) {
            setError(
                amountCheck.reason === 'insufficientBalance'
                    ? tErrors('notEnoughBalanceAddFunds')
                    : amountCheck.reason === 'balanceLoading'
                      ? t('errors.prepareFailed')
                      : t('errors.invalidAmount')
            )
            return
        }
        const broadcastAmount = amountCheck.normalized
        // The CTA gate is a render-time value and the Retry button sits on
        // a different branch, so re-check the fee against what is about to
        // move. A fee that takes the whole amount strands the deposit at
        // the SDA with nothing delivered.
        if (isCrossChainWithdrawal && feeConsumesWithdrawal(feeUsd, parseFloat(broadcastAmount))) {
            setError(t('errors.feeExceedsAmount'))
            return
        }

        // A withdrawal to this destination may still land, or a tap in this
        // tick started one: Confirm stays off until it is final.
        if (!pendingSend.claim()) return
        if (draftRef.current?.id === chargeDetails.uuid) draftRef.current.signingStarted = true
        clearErrors()
        setIsSendingTx(true)

        // save-at-submit: fire alongside the on-chain leg; a failure here must not block the withdraw
        if (!existingSaved && saveToBook && trimmedBookNickname) {
            saveAddress.mutate({
                address: withdrawData.address,
                chainId: withdrawData.chain.chainId,
                nickname: trimmedBookNickname,
            })
        }

        posthog.capture(ANALYTICS_EVENTS.WITHDRAW_CONFIRMED, {
            amount_usd: usdAmount,
            method_type: 'crypto',
        })

        let finalTxHash: Hex | undefined
        let txHashSource: 'receipt' | 'txHash' | 'userOpHash' | undefined
        pendingSend.begin(chargeDetails.uuid)
        try {
            // For same-chain + same-token withdraws, useCrossChainTransfer
            // produces a single `usdc.transfer(recipient, amount)` call. Route
            // through sendMoney instead of sendTransactions so `useSpendBundle`
            // can take the collateral-only path (directTransfer=true straight
            // to the external recipient — no smart-account hop). Cross-chain
            // goes through Rhino SDA on the kernel, so it stays on the
            // sendTransactions mixed path.
            let receipt: TransactionReceipt | null = null
            // 'collateral-only' | 'smart-only' | 'mixed' — how the spend was
            // funded; drives how strictly the recordPayment result is treated
            // (see the recordPayment note below).
            let strategy: 'collateral-only' | 'smart-only' | 'mixed' | undefined

            if (!isCrossChainWithdrawal) {
                const {
                    userOpHash,
                    txHash,
                    receipt: r,
                    strategy: s,
                } = await sendMoney(withdrawData.address as Address, broadcastAmount, {
                    kind: 'CRYPTO_WITHDRAW',
                    // Lets the backend settle the charge directly when the spend
                    // routes through Rain card collateral (collateral-only): the
                    // charge intent becomes the withdrawal preparation and
                    // /submit completes it server-side. Without this the charge
                    // rots PENDING and the successful withdrawal never shows in
                    // Activity (same contract as direct-send / request-pay).
                    chargeId: chargeDetails.uuid,
                    onBroadcast: pendingSend.onBroadcast,
                })
                receipt = r
                strategy = s
                if (receipt !== null && isTxReverted(receipt)) {
                    throw new Error(`Transaction failed (reverted). Hash: ${receipt.transactionHash}`)
                }
                const settled = resolveSettledTxHash({ receipt, userOpHash, txHash }, 'withdraw-crypto')
                finalTxHash = settled.hash as Hex
                txHashSource = settled.source
            } else {
                // payAmount is the USDC the kernel actually needs on-hand to execute
                // the first tx — principal + Rhino fee on the SDA path (mode='receive'),
                // principal on the bridge path. Passing the principal alone here
                // under-funds the mixed-strategy collateral sweep and the subsequent
                // transfer reverts with `ERC20: transfer amount exceeds balance`.
                const sourceUsdcAmount = payAmount ?? usdAmount.toString()
                const requiredUsdcAmount = parseUnits(sourceUsdcAmount, PEANUT_WALLET_TOKEN_DECIMALS)
                const txResult = await sendTransactions(transactions, {
                    chainId: PEANUT_WALLET_CHAIN.id.toString(),
                    requiredUsdcAmount,
                    kind: 'CRYPTO_WITHDRAW',
                    onBroadcast: pendingSend.onBroadcast,
                })
                receipt = txResult.receipt
                strategy = txResult.strategy
                if (receipt !== null && isTxReverted(receipt)) {
                    throw new Error(`Transaction failed (reverted). Hash: ${receipt.transactionHash}`)
                }
                const settled = resolveSettledTxHash({ receipt, userOpHash: txResult.userOpHash }, 'withdraw-crypto')
                finalTxHash = settled.hash as Hex
                txHashSource = settled.source
            }

            // the send resolved, so it left this device: the money may have moved
            if (!finalTxHash)
                throw markSpendMayHaveBroadcast(new Error('Withdrawal returned no transaction identifier'))

            const minedTxHash = receipt?.transactionHash as Hex | undefined

            // Record the payment against the charge on EVERY path — completing
            // the user-facing charge is what makes the withdrawal appear in
            // Activity:
            //  - collateral-only: /prepare tagged the charge (chargeId above)
            //    and /submit completed it server-side; recordPayment re-enters
            //    the same trusted-completion path (idempotent) — the designed
            //    recovery net when /submit's post-mining bookkeeping fails.
            //  - mixed: the kernel sent a plain usdc.transfer(recipient) that
            //    the on-chain validator matches — the normal recordPayment path.
            //  - smart-only / cross-chain: unchanged — recordPayment has always
            //    been their only charge-completion trigger.
            // This used to be SKIPPED for collateral-routed same-chain
            // withdraws, which left the charge PENDING forever: history hides
            // never-paid charges as abandoned drafts and hides the rain-prepare
            // intent as a phantom, so a successful withdrawal was completely
            // invisible in Activity while the balance dropped.
            const routedThroughCollateral = strategy === 'collateral-only' || strategy === 'mixed'
            const collateralRoutedSameChain = routedThroughCollateral && !isCrossChainWithdrawal

            // An untagged mixed same-chain charge goes through the on-chain
            // validator, which needs a MINED tx hash — a userOp hash can never
            // match, and validator retry-exhaustion would flip the successful
            // withdrawal to FAILED (worse than the pre-fix stuck-PENDING). If
            // the receipt wait timed out, skip the record (pre-fix behavior)
            // and leave a breadcrumb. collateral-only is safe regardless: its
            // hash is a backend-broadcast EVM tx and the tagged charge settles
            // via the trusted path.
            const mixedWithoutMinedHash = strategy === 'mixed' && !isCrossChainWithdrawal && !minedTxHash

            // Funds moved (a userOp hash is not a transfer the recovery can
            // record): from here on, any failure goes to recovery, never to a
            // second broadcast.
            if (!mixedWithoutMinedHash && txHashSource !== 'userOpHash') pendingSend.markSent(finalTxHash)
            else pendingSend.markPostSend()

            let payment: Awaited<ReturnType<typeof recordPayment>> | null = null
            if (mixedWithoutMinedHash) {
                captureMessage('withdraw: skipping recordPayment — mixed spend without mined receipt', {
                    level: 'warning',
                    extra: { chargeId: chargeDetails.uuid, userOpOrTxHash: finalTxHash, strategy },
                })
            } else {
                try {
                    payment = await recordPayment({
                        chargeId: chargeDetails.uuid,
                        chainId: PEANUT_WALLET_CHAIN.id.toString(),
                        txHash: finalTxHash,
                        tokenAddress: PEANUT_WALLET_TOKEN as Address,
                        payerAddress: address as Address,
                    })
                } catch (err) {
                    // Funds already moved on-chain. On collateral-routed same-chain
                    // paths a recordPayment hiccup must not read as a failed
                    // withdrawal (collateral-only is already settled server-side;
                    // mixed then just stays PENDING, exactly like pre-fix) —
                    // degrade to the success view without payment details. A
                    // lost answer, and every other path, goes to recovery.
                    if (!collateralRoutedSameChain || err instanceof MutationResponseTimeoutError) throw err
                    console.error('recordPayment failed after collateral-routed withdrawal (funds moved):', err)
                    captureMessage('withdraw: recordPayment failed after collateral-routed spend', {
                        level: 'warning',
                        extra: { chargeId: chargeDetails.uuid, txHash: finalTxHash, strategy },
                    })
                }
            }

            pendingSend.clear()
            closedChargeIdsRef.current.add(chargeDetails.uuid)
            // Keep execution proof for this charge even after recording succeeds.
            setTransactionHash(finalTxHash)
            setExecutedAmountUsd(broadcastAmount)
            setPaymentDetails(payment)
            // A successful simulated debit has no chain receipt. Live sends need proof of delivery.
            if (isDemoMode() || (!isCrossChainWithdrawal && (strategy === 'collateral-only' || minedTxHash))) {
                setDeliveredChargeId(chargeDetails.uuid)
            }
            void stepper.goTo('success')
            posthog.capture(ANALYTICS_EVENTS.WITHDRAW_COMPLETED, {
                // the amount that moved, not the still-editable URL param
                amount_usd: broadcastAmount,
                method_type: 'crypto',
            })
        } catch (err) {
            // Card re-approval dismissed, or the screen left, before anything
            // was prepared, signed or broadcast: nothing moved and no order
            // exists. Control flow, not a failed withdrawal — the review screen
            // stays as it was, with no error copy and no Sentry report.
            if (err instanceof SpendRecoveryAbortedError) {
                pendingSend.clear()
                return
            }
            // After the send left the wallet, any failure (a lost answer, a 5xx
            // on recording, a dropped connection) may hide money that moved:
            // recovery answers it, and Confirm stays off meanwhile.
            const mayHaveSent = pendingSend.mayHaveSent(err)
            if (!mayHaveSent) pendingSend.clear()

            console.error('Withdrawal execution failed:', toError(err))
            const errMsg = toFriendlyError(err)
            // Reported here rather than left to the console-capture integration,
            // which the noise filters then drop: a crypto withdrawal dying was
            // leaving no queryable Sentry record at all, and `error_message` is
            // the LOCALIZED copy so it can't be grouped on (TASK-21956). A
            // withdrawal that may have moved money is not counted as failed.
            void captureNetworkTriagedFailure(err, {
                tags: {
                    ...criticalFlowTags('withdraw-crypto'),
                    withdraw_step: 'execute',
                    may_have_sent: String(mayHaveSent),
                },
                extra: { chargeId: chargeDetails?.uuid, usdAmount },
                ...(mayHaveSent
                    ? {}
                    : {
                          analytics: {
                              event: ANALYTICS_EVENTS.WITHDRAW_FAILED,
                              props: {
                                  method_type: 'crypto',
                                  error_message: errMsg,
                                  error_name: err instanceof Error ? err.name : 'unknown',
                                  error_raw: err instanceof Error ? err.message : String(err),
                              },
                          },
                      }),
            })
            if (!mayHaveSent) {
                setError(errMsg)
                return
            }
            if (finalTxHash) setTransactionHash(finalTxHash)
            setExecutedAmountUsd(broadcastAmount)
            setPaymentDetails(null)
            // money that moved, or may still land, closes this charge
            if ((await pendingSend.recover()) !== 'not-sent') closedChargeIdsRef.current.add(chargeDetails.uuid)
        } finally {
            pendingSend.release()
            setIsSendingTx(false)
        }
    }, [
        chargeDetails,
        withdrawData,
        amountToWithdraw,
        liveResolvedAmount,
        spendableBalance,
        address,
        transactions,
        payAmount,
        feeUsd,
        quoteExpiresAt,
        quoteRoute,
        usdAmount,
        sendTransactions,
        sendMoney,
        isCrossChainWithdrawal,
        recordPayment,
        pendingSend,
        stepper,
        setTransactionHash,
        setPaymentDetails,
        clearErrors,
        isCalculating,
        setError,
        t,
        tErrors,
        toFriendlyError,
        existingSaved,
        saveToBook,
        trimmedBookNickname,
        saveAddress,
    ])

    const handleBackFromConfirm = useCallback(() => {
        abandonDraft()
        // the pay screen holds the amount itself; a scan has no amount step to go back to
        void stepper.goTo(scannedEntry ? 'recipient' : 'amount')
        clearErrors()
        setChargeDetails(null)
    }, [stepper, scannedEntry, clearErrors, setChargeDetails, abandonDraft])

    // Clear crypto-TRANSIENT flow memory when this page unmounts (charge,
    // route, recipient, token selection) — on unmount rather than in the
    // success view's onComplete to avoid a race with the '/home' navigation
    // from "Back to home". Deliberately NOT resetWithdrawFlow(): back from the
    // recipient screen is an intra-/withdraw transition, and nuking
    // selectedMethod here made the root amount guard bounce that back-nav to
    // method selection instead of the amount step (Chip review, PR #2917).
    // Leaving /withdraw entirely unmounts the provider, which clears the rest.
    // The reset reads the latest callbacks from a ref: some change identity
    // while mounted (resetTokenContextProvider follows wallet readiness), and a
    // cleanup keyed on them wiped the typed recipient mid-flow.
    const resetOnUnmountRef = useRef<() => void>(() => {})
    resetOnUnmountRef.current = () => {
        resetRouteCalculation()
        resetPaymentRecorder()
        resetTokenContextProvider() // reset token selector context to make sure previously selected token is not cached
        setWithdrawData(null)
        setChargeDetails(null)
        setTransactionHash(null)
        setPaymentDetails(null)
        setRecipient({ address: '', name: '' })
        setIsValidRecipient(false)
        setScannedRecipient(null)
        setPaymentError(null)
        setWithdrawError({ showError: false, errorMessage: '' })
        setShowCompatibilityModal(false)
    }
    useEffect(() => () => resetOnUnmountRef.current(), [])
    // Display payment errors first (user actions), then route errors (system limitations)
    const displayError = paymentError

    // Get network fee from Rhino preview. Under SDA the fee is a transparent
    // bridge-fee in USD — no slippage distinction. The quote is the only
    // source: it is account-bound, so it already reflects whichever networks
    // Peanut sponsors, and it is re-fetched on every attempt. `receiveAmount`
    // comes from the same quote and already has the fee taken off (withdraw
    // quotes are pay mode), so the row below needs no arithmetic here.
    const networkFee = useMemo<number>(() => feeUsd ?? 0, [feeUsd])

    // Non-blocking heads-up when the bridge fee is a large share of the amount
    // (flat mainnet gas dominating a small withdraw). The user can still proceed
    // — the fee is shown honestly; we just flag it so a tiny mainnet withdrawal
    // isn't a silent footgun. See cross-chain-fee.utils.ts.
    const showHighFeeWarning = useMemo<boolean>(
        () => isCrossChainWithdrawal && isWithdrawFeeDisproportionate(networkFee, parseFloat(usdAmount)),
        [isCrossChainWithdrawal, networkFee, usdAmount]
    )

    // Pre-sign affordability gate on every path: what the kernel spends must fit
    // the LIVE balance. The input-time gate saw the balance at input; a card
    // spend settling, another withdrawal landing first, or a quoted fee can
    // leave it short here — and the send would surface the misleading "balance
    // isn't fully available yet" (settling) error instead of an honest "not
    // enough balance".
    //
    // The spend is not the same number on both paths. Cross-chain the kernel
    // sends the quote's pay side (`payAmount`, via requiredUsdcAmount); it is
    // null until the route resolves, so the gate simply doesn't fire while
    // calculating — the CTA is disabled by isCalculating anyway. Same-chain the
    // kernel sends the amount pinned to the charge at setup. Gating on that
    // pinned amount is what makes the gate honest: it is the number that will
    // actually leave the wallet.
    const kernelSpend = isCrossChainWithdrawal
        ? payAmount
        : chargeDetails && setupAmountRef.current?.chargeId === chargeDetails.uuid
          ? setupAmountRef.current.amountUsd
          : liveResolvedAmount
    const insufficientBalance = useMemo<boolean>(
        () =>
            kernelSpend != null &&
            kernelSpend !== '' &&
            spendableBalance !== undefined &&
            !isAmountWithinBalance(kernelSpend, spendableBalance),
        [kernelSpend, spendableBalance]
    )

    // Rhino accepts SDA deposits below the route minimum on-chain but never
    // bridges them — funds strand at the SDA, uncredited. Block the CTA before
    // the user signs. Same-chain USDC transfers have no minimum.
    const belowMinimumMessage = useMemo<string | null>(() => {
        if (!isCrossChainWithdrawal) return null
        if (minDepositLimitUsd != null && isBelowRhinoMinDeposit(payAmount, minDepositLimitUsd)) {
            return belowMinimumText(minDepositLimitUsd)
        }
        // Rhino's route minimum is about the bridge rejecting a small deposit,
        // not about the fee. A quote whose fee takes the whole amount leaves
        // nothing to deliver, so block it rather than show the recipient a
        // delivery they will never see. Measured against the amount pinned to
        // the charge — `?amount=` stays editable here and is not what moves.
        if (feeConsumesWithdrawal(networkFee, parseFloat(quoteAmount))) {
            return t('errors.feeExceedsAmount')
        }
        return null
    }, [isCrossChainWithdrawal, payAmount, minDepositLimitUsd, networkFee, quoteAmount, belowMinimumText, t])

    // the route the typed amount goes to, so its minimum is checked as the
    // amount changes (TASK-23878): the picked destination on the amount step,
    // the live network and token pickers on the scanned pay screen
    const amountRoute = scannedEntry
        ? { chainId: selectedChainID, tokenAddress: selectedTokenAddress }
        : { chainId: destination?.chain.chainId, tokenAddress: destination?.token.address }
    const minWithdrawUsd =
        amountRoute.chainId && amountRoute.tokenAddress
            ? cryptoWithdrawMinUsd(amountRoute.chainId, amountRoute.tokenAddress)
            : 0
    const amountCheck = validateCryptoWithdrawAmount(liveResolvedAmount, spendableBalance, minWithdrawUsd)
    const amountError =
        amountToWithdraw && !amountCheck.ok
            ? amountCheck.reason === 'insufficientBalance'
                ? tErrors('notEnoughBalanceAddFunds')
                : amountCheck.reason === 'balanceLoading'
                  ? tErrors('balanceSettling')
                  : amountCheck.reason === 'belowMinimum'
                    ? belowMinimumText(minWithdrawUsd)
                    : t('errors.invalidAmount')
            : ''

    // A short balance adds the gap in place (TASK-25467), as on Send, on the amount step, the scanned pay
    // screen and the review. The gates and their errors stay; the gap reads the live balance. A
    // cross-chain review asks for what the quote spends plus 1% for the quote to move (Kush, 2026-11-27).
    const onReview = stepper.step === 'review'
    const isShort = onReview
        ? insufficientBalance && !isProcessing && !displayError
        : !!amountToWithdraw && !amountCheck.ok && amountCheck.reason === 'insufficientBalance'
    const liveSpendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const spendUsd = Number(onReview ? kernelSpend : liveResolvedAmount) || 0
    const addMoney = useAddMoneyAction({
        place: 'withdraw_crypto',
        targetUsd: onReview && isCrossChainWithdrawal ? spendUsd * 1.01 : spendUsd,
        spendableUsd: liveSpendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: `${stepper.step}:${amountToWithdraw}`,
        // the review's charge does not survive leaving: the way back is the amount step, or the pay screen
        urlState: {
            step: scannedEntry ? undefined : 'amount',
            amount: amountToWithdraw,
            [ADD_MONEY_RETURN_PARAM]: '1',
        },
    })
    const [fillBalanceRequest, setFillBalanceRequest] = useState(0)
    const balanceUsd = Number(formatUnits(spendableBalance ?? 0n, PEANUT_WALLET_TOKEN_DECIMALS))
    // What "Withdraw $<balance>" offers. Across chains the quote can spend more than the amount (a fee
    // on top): the full balance would come back short, so it offers the balance less that extra
    // (Chip on ui#4340). Floored to the cent.
    const quoteExtraUsd =
        onReview && isCrossChainWithdrawal ? Math.max(Number(payAmount ?? 0) - Number(quoteAmount || 0), 0) : 0
    const offerUsd = Math.floor((balanceUsd - quoteExtraUsd) * 100) / 100
    // and nothing below the route minimum, which the amount would fail on
    const balanceOfferUsd = offerUsd > 0 && offerUsd >= minWithdrawUsd ? offerUsd : 0
    const shortfall: WithdrawShortfall | undefined = isShort
        ? {
              gapUsd: addMoney.gapUsd,
              onAdd: () => {
                  // a bank page or /verify leaves /withdraw: the destination comes back from here
                  keepWithdrawAddMoneyReturn({
                      destination: scannedEntry ? null : destination,
                      recipient,
                      scannedRecipient,
                      pick: scannedEntry ? { chainId: selectedChainID, tokenAddress: selectedTokenAddress } : undefined,
                  })
                  addMoney.openAddMoney()
              },
              balanceUsd: balanceOfferUsd,
              onWithdrawBalance: () => {
                  if (!onReview) {
                      setFillBalanceRequest((n) => n + 1)
                      return
                  }
                  // the review's charge is pinned to its amount: the offer gets a new one, below
                  const value = String(balanceOfferUsd)
                  // the whole balance only when no quote extra was taken off
                  const isWholeBalance = quoteExtraUsd === 0
                  filledFromBalance.current = isWholeBalance ? value : null
                  setIsMaxWithdrawal(isWholeBalance)
                  void setAmountToWithdraw(value)
                  if (withdrawData) {
                      const { token, chain, address } = withdrawData
                      setRequote({ amount: value, data: { token, chain, address } })
                  }
                  handleBackFromConfirm()
              },
              bankSent: addMoney.bankSent,
              isFromSendFlow,
              drawer: addMoney.drawer,
          }
        : undefined

    // "Withdraw $<balance>" on the review (TASK-25467): once the step it went back to holds the offer, the
    // amount step's own setup makes a new charge and quote, and the review comes back with Confirm for the user
    // to tap. A setup that fails or stops leaves the user on that step, with its error.
    const [requote, setRequote] = useState<{
        amount: string
        data: Omit<WithdrawData, 'amount'>
        started?: boolean
    } | null>(null)
    useEffect(() => {
        if (!requote) return
        if (!requote.started) {
            if (stepper.step === 'review' || amountToWithdraw !== requote.amount) return
            if (!amountCheck.ok || isPreparingReview) {
                setRequote(null)
                return
            }
            setRequote({ ...requote, started: true })
            void handleSetupReview(requote.data)
            return
        }
        // the destination was confirmed on the way to the review just left: no second compatibility prompt
        if (showCompatibilityModal && chargeDetails && withdrawData) {
            setRequote(null)
            handleCompatibilityProceed()
        } else if (!isPreparingReview) {
            setRequote(null)
        }
    }, [
        requote,
        stepper.step,
        amountToWithdraw,
        amountCheck.ok,
        isPreparingReview,
        handleSetupReview,
        showCompatibilityModal,
        chargeDetails,
        withdrawData,
        handleCompatibilityProceed,
    ])

    // the amount field, on the amount step and on the pay screen alike
    const amountField = {
        initialAmount: amountToWithdraw,
        walletBalance: spendableBalance === undefined ? '' : formattedSpendableBalance,
        balanceFillAmount: Number(formatUnits(spendableBalance ?? 0n, PEANUT_WALLET_TOKEN_DECIMALS)),
        onBalanceFilled: (value: string) => {
            filledFromBalance.current = value
            setIsMaxWithdrawal(true)
        },
        onAmountChange: (value: string | undefined) => {
            if (value !== filledFromBalance.current) {
                filledFromBalance.current = null
                setIsMaxWithdrawal(false)
            }
            void setAmountToWithdraw(value || null)
            clearErrors()
        },
    }

    return (
        <div className="mx-auto flex min-h-inherit w-full max-w-md flex-col gap-4 self-center">
            {stepper.step === 'recipient' && scannedEntry && (
                <ScannedDestinationPayView
                    addressFamily={scannedEntry.addressFamily}
                    {...amountField}
                    onBack={onBack}
                    onContinue={(data) => {
                        setDestination(data)
                        clearErrors()
                        void handleSetupReview(data)
                    }}
                    continueDisabled={!amountCheck.ok || isPreparingReview || holdsScannedPick}
                    isLoading={isPreparingReview || (holdsScannedPick && pendingSend.isRecovering)}
                    shortfall={shortfall}
                    fillBalanceRequest={fillBalanceRequest}
                    amountError={amountError || undefined}
                    // the flow error carries the ENS re-resolution miss; paymentError the preparation failures
                    error={{
                        showError: !!paymentError || withdrawError.showError,
                        errorMessage: paymentError || withdrawError.errorMessage,
                    }}
                />
            )}

            {stepper.step === 'recipient' && !scannedEntry && (
                <InitialWithdrawView
                    onContinue={(data) => {
                        setDestination(data)
                        clearErrors()
                        void stepper.goTo('amount')
                    }}
                    onBack={onBack}
                    isProcessing={isPreparingReview}
                    isFromSendFlow={isFromSendFlow}
                />
            )}

            {stepper.step === 'amount' && destination && (
                <WithdrawAmountView
                    pageTitle={isFromSendFlow ? tNav('send') : tNav('withdraw')}
                    heading={isFromSendFlow ? t('amountToSend') : t('amountToWithdraw')}
                    {...amountField}
                    onBack={() => {
                        abandonDraft()
                        setChargeDetails(null)
                        clearErrors()
                        void stepper.goTo('recipient')
                    }}
                    onContinue={() => void handleSetupReview(destination)}
                    // a withdrawal to this destination that may still land holds Continue
                    continueDisabled={!amountCheck.ok || isPreparingReview || pendingSend.isPending}
                    isLoading={isPreparingReview || pendingSend.isRecovering}
                    error={{
                        showError: !!(amountError || paymentError),
                        errorMessage: amountError || paymentError || '',
                    }}
                    isCryptoWithdraw
                    shortfall={shortfall}
                    fillBalanceRequest={fillBalanceRequest}
                />
            )}

            {stepper.step === 'review' && withdrawData && chargeDetails && (
                <ConfirmWithdrawView
                    amount={usdAmount}
                    token={withdrawData.token}
                    chain={withdrawData.chain}
                    toAddress={withdrawData.address}
                    onConfirm={handleConfirmWithdrawal}
                    onBack={handleBackFromConfirm}
                    isProcessing={isProcessing}
                    error={displayError}
                    networkFee={networkFee}
                    isCrossChain={isCrossChainWithdrawal}
                    isCalculating={isCalculating}
                    quoteFailed={isFeeEstimationError}
                    receiveAmount={receiveAmount}
                    payAmount={payAmount}
                    showHighFeeWarning={showHighFeeWarning}
                    insufficientBalance={insufficientBalance}
                    shortfall={shortfall}
                    belowMinimumMessage={belowMinimumMessage}
                    isFromSendFlow={isFromSendFlow}
                    toNickname={existingSaved?.nickname}
                    confirmDisabled={!existingSaved && saveToBook && !trimmedBookNickname}
                    saveAddressPrompt={
                        !existingSaved && (
                            <SaveAddressPrompt
                                checked={saveToBook}
                                nickname={bookNickname}
                                onCheckedChange={setSaveToBook}
                                onNicknameChange={setBookNickname}
                            />
                        )
                    }
                />
            )}

            {stepper.step === 'success' && withdrawData && chargeDetails && isPaymentStatusUnknown && (
                <PaymentConfirmingView headerTitle={isFromSendFlow ? tNav('send') : tNav('withdraw')} />
            )}

            {stepper.step === 'success' && withdrawData && chargeDetails && !isPaymentStatusUnknown && (
                <>
                    <PaymentSuccessView
                        headerTitle={isFromSendFlow ? tNav('send') : tNav('withdraw')}
                        recipientType="ADDRESS"
                        type="SEND"
                        receiptStatus={
                            deliveredChargeId === chargeDetails.uuid || chargeDetails.status === 'COMPLETED'
                                ? 'completed'
                                : 'processing'
                        }
                        amount={executedAmountUsd ?? usdAmount}
                        // Stays true even from the send flow: it also suppresses the
                        // recipient render (no recipientName is passed here) and picks
                        // the "to" prefix, both correct for a send to an address.
                        // Only the title needs the send framing.
                        isWithdrawFlow={true}
                        isFromSendFlow={isFromSendFlow}
                        // the quote the review screen showed, read as an estimate
                        // until the history entry states the settled fee
                        quotedNetworkFeeUsd={isCrossChainWithdrawal ? networkFee : undefined}
                        redirectTo="/home"
                        chargeDetails={chargeDetails}
                        paymentDetails={paymentDetails}
                        usdAmount={executedAmountUsd ?? usdAmount}
                        message={
                            successNickname ? (
                                <span className="text-body-s text-foreground-secondary">
                                    {savedAddressLabel(successNickname, withdrawData.address)}
                                </span>
                            ) : (
                                <AddressLink
                                    className="text-body-s font-normal text-foreground-secondary no-underline"
                                    address={withdrawData.address}
                                />
                            )
                        }
                    />
                </>
            )}

            <ActionModal
                visible={showCompatibilityModal}
                onClose={() => {
                    if (isPreparingReview) return
                    abandonDraft()
                    setChargeDetails(null)
                    setShowCompatibilityModal(false)
                }}
                preventClose={isPreparingReview}
                title={t('compatibilityModal.title')}
                description={
                    <div className="space-y-2">
                        <p>{t('compatibilityModal.description')}</p>
                        {/* Show the concrete destination so the user confirms a real
                            address, not an abstract warning — for ENS recipients this
                            is the first time the resolved address is visible. */}
                        {!!withdrawData?.address && (
                            <p>
                                {t('compatibilityModal.sendingTo')}{' '}
                                <span className="font-mono font-medium text-foreground-primary dark:text-foreground-inverse">
                                    {printableAddress(withdrawData.address)}
                                </span>
                            </p>
                        )}
                    </div>
                }
                tone="attention"
                icon="alert"
                footer={
                    <div className="w-full">
                        <SlideToConfirm label={tCommon('slideToProceed')} onConfirm={handleCompatibilityProceed} />
                    </div>
                }
            />
        </div>
    )
}
