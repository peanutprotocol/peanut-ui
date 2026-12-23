'use client'

/**
 * hook for contribute pot flow
 *
 * handles the full payment lifecycle for request pot contributions:
 * 1. validates amount and checks balance
 * 2. creates a charge in backend
 * 3. sends payment via peanut wallet
 * 4. records the payment to backend
 *
 * also provides smart defaults for the contribution slider
 * based on existing contributions (e.g. suggests 1/3 for split bills)
 */

import { isPositiveFiniteAmount } from '@/lib/validation/amount'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { formatUnits, type Address } from 'viem'
import { useContributePotFlowContext } from './ContributePotFlowContext'
import { useChargeManager } from '@/features/payments/shared/hooks/useChargeManager'
import { usePendingChargeSend } from '@/features/payments/shared/hooks/usePendingChargeSend'
import { chargeOrderState, type PendingChargeSend } from '@/features/payments/shared/utils/pending-charge-send'
import { usePaymentRecorder } from '@/features/payments/shared/hooks/usePaymentRecorder'
import { useWallet } from '@/hooks/wallet/useWallet'
import { SpendRecoveryAbortedError } from '@/hooks/wallet/signSpendRetry'
import { useAuth } from '@/context/authContext'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN, PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import { useTranslations } from 'next-intl'
import { API_ERROR_CODES, wireErrorCode } from '@/services/api-error'
import { resolveSettledTxHash } from '@/utils/settled-tx-hash.utils'
import { remainingToPay } from './collected'
import { readChargeUntilFinal } from '@/features/payments/shared/utils/charge-receipt.utils'
import { isPartialContribution } from '@/utils/request-pot.utils'

export function useContributePotFlow() {
    const t = useTranslations('payment')
    const toFriendlyError = useFriendlyError()
    const {
        amount,
        setAmount,
        lastSuggestedAmount,
        shareAmount,
        setLastSuggestedAmount,
        usdAmount,
        setUsdAmount,
        currentView,
        setCurrentView,
        request,
        recipient,
        attachment,
        setAttachment,
        charge,
        setCharge,
        payment,
        setPayment,
        txHash,
        setTxHash,
        error,
        setError,
        isLoading,
        setIsLoading,
        isSuccess,
        setIsSuccess,
        totalAmount,
        totalCollected,
        contributors,
        resetContributePotFlow,
        isPaymentStatusUnknown,
        setIsPaymentStatusUnknown,
        isExternalWalletPayment,
        setIsExternalWalletPayment,
        refetchRequestPot,
    } = useContributePotFlowContext()

    const { user } = useAuth()
    const { createCharge, fetchCharge, isCreating: isCreatingCharge } = useChargeManager()
    const { recordPayment, isRecording } = usePaymentRecorder()
    const {
        isConnected,
        address: walletAddress,
        sendMoney,
        formattedSpendableBalance,
        spendableBalanceDecimal,
        hasSufficientSpendableBalance: hasSufficientBalance,
        availableSpendableBalance,
        isSpendableBalanceReady,
        isSpendableBalanceSettled,
    } = useWallet()

    // the live spendable total the gate runs on, in dollars; undefined until both terms read, so a
    // cached display balance never reads as funded (TASK-25467, as Send)
    const liveSpendableUsd = useMemo(
        () =>
            isSpendableBalanceReady && availableSpendableBalance !== undefined
                ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
                : undefined,
        [isSpendableBalanceReady, availableSpendableBalance]
    )

    const readCharge = useCallback(
        async ({ chargeId }: PendingChargeSend) => {
            const found = await fetchCharge(chargeId)
            return { state: chargeOrderState(found.status), show: () => setCharge(found) }
        },
        [fetchCharge, setCharge]
    )
    const recordFoundPayment = useCallback(
        async ({ chargeId }: PendingChargeSend, txHash: string) => {
            const payment = await recordPayment({
                chargeId,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: walletAddress as Address,
            })
            return () => setPayment(payment)
        },
        [recordPayment, walletAddress, setPayment]
    )
    const pendingSend = usePendingChargeSend({
        intent: request ? `pot:${request.uuid}` : null,
        walletAddress: walletAddress as Address | undefined,
        readOrder: readCharge,
        recordPayment: recordFoundPayment,
        canResume: currentView === 'INITIAL',
        setIsSuccess,
        setTxHash,
        setIsPaymentStatusUnknown,
        setCurrentView,
        setError,
    })

    const isLoggedIn = !!user?.user?.userId

    // set amount (for peanut wallet, amount is always in usd)
    const handleSetAmount = useCallback(
        (value: string) => {
            setAmount(value)
            setUsdAmount(value)
        },
        [setAmount, setUsdAmount]
    )

    // clear error
    const clearError = useCallback(() => {
        setError({ showError: false, errorMessage: '' })
    }, [setError])

    // check if can proceed
    const canProceed = useMemo(() => {
        if (!amount || !recipient || !request) return false
        if (!isPositiveFiniteAmount(amount)) return false
        return true
    }, [amount, recipient, request])

    // check if has sufficient balance for current amount
    const hasEnoughBalance = useMemo(() => {
        if (!amount) return false
        return hasSufficientBalance(amount)
    }, [amount, hasSufficientBalance])

    // check if should show insufficient balance error.
    // gate on the live balance (smart-account + Rain collateral), not the
    // displayed one: a cached total on screen is not an answer yet (TASK-19573).
    // A contribution that may still land is not a shortfall either.
    const isInsufficientBalance = useMemo(() => {
        return (
            isLoggedIn &&
            !!amount &&
            !hasEnoughBalance &&
            !isLoading &&
            !isCreatingCharge &&
            !isRecording &&
            isSpendableBalanceReady &&
            !pendingSend.isPending
        )
    }, [
        isLoggedIn,
        amount,
        hasEnoughBalance,
        isLoading,
        isCreatingCharge,
        isRecording,
        isSpendableBalanceReady,
        pendingSend.isPending,
    ])

    // What is left to pay. The slider spans it and every suggestion is capped
    // by it, so the field can never prefill more than the request still needs.
    const remainingAmount = useMemo(() => remainingToPay(totalAmount, totalCollected), [totalAmount, totalCollected])

    // calculate default slider value and suggested amount
    const sliderDefaults = useMemo(() => {
        if (remainingAmount <= 0) return { percentage: 0, suggestedAmount: 0 }

        // A suggestion is an offer to pay, so it stops at the remainder. Bank
        // deposits are counted in `totalCollected` and in nothing else the
        // payer can see, which is why a suggestion read off the charges alone
        // used to overshoot.
        const suggest = (amount: number) => {
            const suggestedAmount = Math.min(amount, remainingAmount)
            return { percentage: (suggestedAmount / remainingAmount) * 100, suggestedAmount }
        }

        // a split bill's link says what each friend owes; the whole remainder would ask one friend for everyone's share
        const share = Number(shareAmount)
        if (share > 0) return suggest(share)

        // no contributions yet - suggest the whole remainder
        if (contributors.length === 0) return suggest(remainingAmount)

        // calculate based on existing contributions
        const contributionAmounts = contributors.map((c) => parseFloat(c.amount)).filter((a) => !isNaN(a) && a > 0)

        if (contributionAmounts.length === 0) return { percentage: 0, suggestedAmount: 0 }

        // check if this is an equal-split pattern
        const collectedPercentage = (totalCollected / totalAmount) * 100
        const isOneThirdCollected = Math.abs(collectedPercentage - 100 / 3) < 2
        const isTwoThirdsCollected = Math.abs(collectedPercentage - 200 / 3) < 2

        if (isOneThirdCollected || isTwoThirdsCollected) return suggest(totalAmount / 3)

        // suggest median contribution
        const sortedAmounts = [...contributionAmounts].sort((a, b) => a - b)
        const midIndex = Math.floor(sortedAmounts.length / 2)
        const median =
            sortedAmounts.length % 2 === 0
                ? (sortedAmounts[midIndex - 1] + sortedAmounts[midIndex]) / 2
                : sortedAmounts[midIndex]

        return suggest(median)
    }, [totalAmount, totalCollected, contributors, remainingAmount, shareAmount])

    // execute the contribution
    const executeContribution = useCallback(
        async (
            shouldReturnAfterCreatingCharge: boolean = false,
            bypassLoginCheck: boolean = false
        ): Promise<{ success: boolean }> => {
            if (!recipient || !request || !isPositiveFiniteAmount(amount)) {
                setError({ showError: true, errorMessage: t('errors.missingData') })
                return { success: false }
            }

            if (!bypassLoginCheck && !walletAddress) {
                setError({ showError: true, errorMessage: t('errors.pleaseLoginToContinue') })
                return { success: false }
            }
            // a contribution to this pot may still land, or a tap in this tick started one:
            // paying stays off until it is final
            if (!pendingSend.claim()) return { success: false }

            setIsLoading(true)
            clearError()

            // A second tap on External wallet for the same amount opens the same
            // deposit address. Each tap used to create a charge with its own live
            // address, and every one of them could still take money (TASK-23856).
            // The charge in hand is a snapshot from its creation, so it is read
            // again: only a charge still PENDING is reused, never one the reaper
            // failed or one that already took money, and only while it does not
            // ask more than the request still needs. A changed amount, a failed
            // read, or an API that sends no status gets a new charge. The payer
            // cannot cancel the old one: DELETE /charges/:id answers only the
            // requester.
            if (
                shouldReturnAfterCreatingCharge &&
                charge &&
                charge.requestLink?.uuid === request.uuid &&
                Number(charge.tokenAmount) === Number(amount) &&
                Number(amount) <= remainingAmount
            ) {
                const live = await fetchCharge(charge.uuid).catch(() => null)
                if (live?.status === 'PENDING') {
                    pendingSend.release()
                    setCharge(live)
                    setIsLoading(false)
                    return { success: true }
                }
            }

            try {
                // step 1: create charge for this contribution
                const chargeResult = await createCharge({
                    tokenAmount: amount,
                    tokenAddress: PEANUT_WALLET_TOKEN as Address,
                    chainId: PEANUT_WALLET_CHAIN.id.toString(),
                    tokenSymbol: 'USDC',
                    tokenDecimals: PEANUT_WALLET_TOKEN_DECIMALS,
                    recipientAddress: recipient.address,
                    transactionType: 'REQUEST',
                    requestId: request.uuid,
                    reference: attachment.message,
                    attachment: attachment.file,
                    currencyAmount: usdAmount,
                    currencyCode: 'USD',
                })

                setCharge(chargeResult)

                // Return early after creating charge if requested, used in external wallet flow.
                if (shouldReturnAfterCreatingCharge) {
                    setIsLoading(false)
                    return { success: true }
                }

                // step 2: send money via peanut wallet
                pendingSend.begin(chargeResult.uuid)
                const txResult = await sendMoney(recipient.address, amount, {
                    kind: 'REQUEST_PAY',
                    // Lets the backend settle the charge directly when the spend
                    // routes through Rain card collateral (the on-chain validator
                    // can't verify a collateral-contract tx). recordPayment below is
                    // then routed through the same trusted-completion path.
                    chargeId: chargeResult.uuid,
                    onBroadcast: pendingSend.onBroadcast,
                })
                const { hash, source: txHashSource } = resolveSettledTxHash(txResult, 'contribute-pot')

                if (txHashSource !== 'userOpHash') pendingSend.markSent(hash)
                else pendingSend.markPostSend()
                setTxHash(hash)

                // step 3: record payment to backend
                const paymentResult = await recordPayment({
                    chargeId: chargeResult.uuid,
                    chainId: PEANUT_WALLET_CHAIN.id.toString(),
                    txHash: hash,
                    tokenAddress: PEANUT_WALLET_TOKEN as Address,
                    payerAddress: walletAddress as Address,
                })

                pendingSend.clear()
                setPayment(paymentResult)
                // the receipt reads usdAmount; the URL drops the paid amount so a return never offers it again
                setAmount('')
                setIsSuccess(true)
                setCurrentView('STATUS')
                setIsLoading(false)
                // the contributors and the remainder changed with this payment
                void refetchRequestPot()
                return { success: true }
            } catch (err) {
                // After the send left the wallet, any failure may hide money
                // that moved: recovery answers it, and paying stays off meanwhile.
                if (pendingSend.mayHaveSent(err)) {
                    const outcome = await pendingSend.recover()
                    if (outcome === 'completed') setAmount('')
                    if (outcome !== 'cancelled') void refetchRequestPot()
                    setIsLoading(false)
                    return { success: outcome === 'completed' }
                }
                pendingSend.clear()

                // Card re-approval dismissed, or the screen left, before
                // anything was prepared or signed — control flow, not a failed
                // contribution. The charge stays open for another attempt.
                if (err instanceof SpendRecoveryAbortedError) {
                    setIsLoading(false)
                    return { success: false }
                }
                // the request was closed after this page loaded; the api refuses the
                // charge before any money moves
                const errorMessage =
                    wireErrorCode(err) === API_ERROR_CODES.REQUEST_CLOSED
                        ? t('errors.requestClosedTitle')
                        : toFriendlyError(err)
                setError({ showError: true, errorMessage })
                setIsLoading(false)
                return { success: false }
            } finally {
                pendingSend.release()
            }
        },
        [
            recipient,
            amount,
            usdAmount,
            attachment,
            walletAddress,
            request,
            charge,
            remainingAmount,
            fetchCharge,
            createCharge,
            sendMoney,
            pendingSend,
            recordPayment,
            refetchRequestPot,
            setAmount,
            setCharge,
            setTxHash,
            setPayment,
            setIsSuccess,
            setCurrentView,
            setError,
            setIsLoading,
            clearError,
            toFriendlyError,
            t,
        ]
    )

    // The read-back below belongs to the screen that started it (each screen
    // calls this hook). Leaving that screen ends it, so a result that comes in
    // later never moves the payer from wherever they went.
    const hasLeftScreenRef = useRef(false)
    useEffect(() => {
        hasLeftScreenRef.current = false
        return () => {
            hasLeftScreenRef.current = true
        }
    }, [])

    /**
     * The external-wallet poll saw the deposit bridged. Rhino reports that
     * whatever amount arrived, and before the API has booked it, so the charge
     * is read until it is final before any screen states an amount or a status
     * (TASK-23856). Meanwhile `isLoading` keeps the deposit screen on its
     * confirming state.
     *
     * - completed in full: the success screen.
     * - completed short: the payer stays on the deposit card, which states
     *   what arrived and watches the address for the rest.
     * - failed or cancelled: back to the amount screen with an error.
     * - still open after a minute: the success screen in its confirming form,
     *   which states only what the charge asked.
     */
    const completeExternalWalletPayment = useCallback(async () => {
        let shortDeposit = false
        if (charge) {
            setIsLoading(true)
            // A top-up on a charge that already completed short: Rhino reports
            // the transfer before the API books it, so a COMPLETED read counts
            // only once the settled amount has moved.
            const settledBefore = charge.status === 'COMPLETED' ? (charge.settledAmount ?? null) : undefined
            const { charge: booked, outcome } = await readChargeUntilFinal(() => fetchCharge(charge.uuid), {
                isCancelled: () => hasLeftScreenRef.current,
                settledBefore,
            })
            setIsLoading(false)
            // the payer left the deposit screen meanwhile: a late result navigates nowhere
            if (outcome === 'cancelled') return
            if (booked) setCharge(booked)
            if (outcome === 'failed') {
                setError({ showError: true, errorMessage: t('errors.externalPaymentNotConfirmed') })
                setCurrentView('INITIAL')
                return
            }
            shortDeposit = booked !== null && isPartialContribution(booked)
            // paid in full: the URL drops the amount, so a refresh never offers it again. A short or
            // unconfirmed deposit keeps it.
            if (outcome === 'completed' && !shortDeposit) setAmount('')
        }
        void refetchRequestPot()
        setIsExternalWalletPayment(true)
        if (shortDeposit) return
        setCurrentView('STATUS')
    }, [
        charge,
        fetchCharge,
        setCharge,
        setIsLoading,
        setError,
        t,
        refetchRequestPot,
        setIsExternalWalletPayment,
        setCurrentView,
        setAmount,
    ])

    return {
        // state
        amount,
        lastSuggestedAmount,
        usdAmount,
        currentView,
        request,
        recipient,
        attachment,
        charge,
        payment,
        txHash,
        error,
        // a pending contribution keeps paying busy until recovery says it is final
        isLoading: isLoading || isCreatingCharge || isRecording || pendingSend.isPending,
        isSuccess,
        isPaymentStatusUnknown,
        isExternalWalletPayment,

        // derived data
        totalAmount,
        totalCollected,
        remainingAmount,
        contributors,
        sliderDefaults,

        // computed
        canProceed,
        hasSufficientBalance: hasEnoughBalance,
        isInsufficientBalance,
        // the one balance answer this screen and its action list read (TASK-25467: they used to disagree)
        isBalancePending: isLoggedIn && !isSpendableBalanceReady,
        liveSpendableUsd,
        isSpendableBalanceSettled,
        isLoggedIn,
        isConnected,
        walletAddress,
        formattedBalance: formattedSpendableBalance,
        balanceFillAmount: spendableBalanceDecimal,

        // actions
        setAmount: handleSetAmount,
        setLastSuggestedAmount,
        setAttachment,
        clearError,
        executeContribution,
        resetContributePotFlow,
        setCurrentView,
        setIsExternalWalletPayment,
        refetchRequestPot,
        completeExternalWalletPayment,
    }
}
