'use client'

/**
 * hook for semantic request flow
 *
 * handles the full payment lifecycle for semantic url payments:
 * 1. creates a charge with recipient/amount details
 * 2. for same-chain usdc: sends directly via peanut wallet
 * 3. for cross-chain/different token: calculates route, shows confirm view
 * 4. executes swap/bridge transaction
 * 5. records payment to backend
 *
 * supports route expiry handling - auto-refreshes routes when expired
 */

import { useCallback, useMemo, useEffect, useContext, useRef } from 'react'
import { formatUnits, parseUnits, type Address, type Hash } from 'viem'
import { useSemanticRequestFlowContext } from './SemanticRequestFlowContext'
import { useChargeManager } from '@/features/payments/shared/hooks/useChargeManager'
import { readChargeUntilFinal } from '@/features/payments/shared/utils/charge-receipt.utils'
import { usePendingChargeSend } from '@/features/payments/shared/hooks/usePendingChargeSend'
import {
    chargeOrderState,
    unlockOrderState,
    type PendingChargeSend,
} from '@/features/payments/shared/utils/pending-charge-send'
import { usePaymentRecorder } from '@/features/payments/shared/hooks/usePaymentRecorder'
import { useCrossChainTransfer } from '@/features/payments/shared/hooks/useCrossChainTransfer'
import { isQuoteNearExpiry } from '@/services/rhino-bridge'
import { useWallet } from '@/hooks/wallet/useWallet'
import { SpendRecoveryAbortedError } from '@/hooks/wallet/signSpendRetry'
import { useAuth } from '@/context/authContext'
import { tokenSelectorContext } from '@/context/tokenSelector.context'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN, PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import { useTranslations } from 'next-intl'
import { areEvmAddressesEqual } from '@/utils/general.utils'
import { useQueryClient } from '@tanstack/react-query'
import { TRANSACTIONS } from '@/constants/query.consts'
import { resolveSettledTxHash } from '@/utils/settled-tx-hash.utils'
import { holdUnlockPayment, releaseUnlockPayment } from '@/services/unlock-payment'
import type { TRequestChargeResponse } from '@/services/services.types'
import { chargesApi } from '@/services/charges'
import { toApiAmount } from '@/components/Request/link/requestCurrency'
import { isRequestToken, isUnpayableRequestCharge } from '@/utils/request-token.utils'
import { requestPayTokenMeta } from './request-token-meta.utils'

async function reserveRefund(charge: TRequestChargeResponse) {
    if (!charge.companyCharge) return
    if (charge.companyCharge !== 'unlock_refund' || !charge.unlockHoldSupported) throw new Error('Payment unavailable')
    const id = crypto.randomUUID()
    const held = await holdUnlockPayment(charge.uuid, id)
    if (!held || held === 'unsupported') throw new Error('Payment unavailable')
    return id
}

export function useSemanticRequestFlow() {
    const t = useTranslations('payment')
    const toFriendlyError = useFriendlyError()
    const {
        amount,
        setAmount,
        usdAmount,
        setUsdAmount,
        currentView,
        setCurrentView,
        parsedUrl,
        recipient,
        chargeIdFromUrl,
        isAmountFromUrl,
        isTokenFromUrl,
        isChainFromUrl,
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
        resetSemanticRequestFlow,
        isPaymentStatusUnknown,
        setIsPaymentStatusUnknown,
        isExternalWalletPayment,
        setIsExternalWalletPayment,
    } = useSemanticRequestFlowContext()

    const { user } = useAuth()
    const queryClient = useQueryClient()
    const { createCharge, fetchCharge, isCreating: isCreatingCharge, isFetching: isFetchingCharge } = useChargeManager()
    const { recordPayment, isRecording } = usePaymentRecorder()
    const {
        transactions: routeTransactions,
        estimatedGasCostUsd: calculatedGasCost,
        receiveAmount: calculatedReceiveAmount,
        payAmount: calculatedPayAmount,
        feeUsd: calculatedFeeUsd,
        quoteExpiresAt,
        calculate: calculateRoute,
        isCalculating: isCalculatingRoute,
        isFeeEstimationError,
        error: routeError,
        reset: resetRoute,
    } = useCrossChainTransfer()
    const {
        address: walletAddress,
        sendMoney,
        sendTransactions,
        formattedSpendableBalance,
        spendableBalanceDecimal,
        hasSufficientSpendableBalance: hasSufficientBalance,
        isFetchingSpendableBalance,
        availableSpendableBalance,
        isSpendableBalanceReady,
        isSpendableBalanceSettled,
    } = useWallet()

    // the live spendable total in dollars, as Send reads it; undefined until both terms read, so a
    // cached display balance never reads as funded (TASK-25467)
    const liveSpendableUsd = useMemo(
        () =>
            isSpendableBalanceReady && availableSpendableBalance !== undefined
                ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
                : undefined,
        [isSpendableBalanceReady, availableSpendableBalance]
    )

    // Not a price reader (useReadsSelectedTokenPrice): a request is paid in
    // USDC or USDT at $1, so it never needs the context's price query.
    // use token selector context for ui integration
    const { selectedChainID, selectedTokenAddress, selectedTokenData, setSelectedChainID, setSelectedTokenAddress } =
        useContext(tokenSelectorContext)

    // The charge the recovery read last. A recovered payment is booked with the
    // charge's own chain, token and symbol, which the live path books from the
    // selector set to them: a reload resets the selector.
    const recoveredChargeRef = useRef<Awaited<ReturnType<typeof fetchCharge>> | null>(null)
    const recordedRefundHash = useRef<string | undefined>(undefined)
    const readCharge = useCallback(
        async ({ chargeId, txHash, paidUsdAtSend }: PendingChargeSend) => {
            const found = await fetchCharge(chargeId)
            recoveredChargeRef.current = found
            const state =
                paidUsdAtSend !== undefined
                    ? unlockOrderState(found, txHash, recordedRefundHash.current)
                    : chargeOrderState(found.status)
            return { state, show: () => setCharge(found) }
        },
        [fetchCharge, setCharge]
    )
    const recordFoundPayment = useCallback(
        async ({ chargeId }: PendingChargeSend, txHash: string) => {
            // the recovery books only after a round that read this charge
            const found = recoveredChargeRef.current?.uuid === chargeId ? recoveredChargeRef.current : null
            const payment = await recordPayment({
                chargeId,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: walletAddress as Address,
                sourceChainId: found?.chainId,
                sourceTokenAddress: found?.tokenAddress,
                sourceTokenSymbol: found?.tokenSymbol,
            })
            return () => setPayment(payment)
        },
        [recordPayment, walletAddress, setPayment]
    )
    const pendingSend = usePendingChargeSend({
        intent: recipient ? `request:${recipient.resolvedAddress.toLowerCase()}` : null,
        walletAddress: walletAddress as Address | undefined,
        readOrder: readCharge,
        recordPayment: recordFoundPayment,
        canResume: currentView === 'INITIAL' || currentView === 'CONFIRM',
        setIsSuccess,
        setIsPaymentStatusUnknown,
        setCurrentView,
        setError,
    })

    const isLoggedIn = !!user?.user?.userId

    // The amount is always USD: a request is paid in USDC or USDT only (TASK-23850).
    useEffect(() => {
        if (!charge) setUsdAmount(amount)
    }, [charge, amount, setUsdAmount])

    // clear error
    const clearError = useCallback(() => {
        setError({ showError: false, errorMessage: '' })
    }, [setError])

    // check if payment is to peanut wallet token on peanut wallet chain (USDC on Arbitrum)
    const isSameChainSameToken = useMemo(() => {
        if (!selectedChainID || !selectedTokenAddress) return false
        return (
            selectedChainID === PEANUT_WALLET_CHAIN.id.toString() &&
            areEvmAddressesEqual(selectedTokenAddress, PEANUT_WALLET_TOKEN)
        )
    }, [selectedChainID, selectedTokenAddress])

    // check if this is cross-chain or different token
    const isXChain = useMemo(() => {
        if (!selectedChainID) return false
        return selectedChainID !== PEANUT_WALLET_CHAIN.id.toString()
    }, [selectedChainID])

    const isDiffToken = useMemo(() => {
        if (!selectedTokenAddress) return false
        return !areEvmAddressesEqual(selectedTokenAddress, PEANUT_WALLET_TOKEN)
    }, [selectedTokenAddress])

    // check if needs route (cross-chain or different token)
    const needsRoute = isXChain || isDiffToken

    // check if can proceed to confirm/payment
    const canProceed = useMemo(() => {
        if (!amount || !recipient) return false
        const amountNum = parseFloat(amount)
        if (isNaN(amountNum) || amountNum <= 0) return false
        if (!selectedTokenAddress || !selectedChainID) return false
        return true
    }, [amount, recipient, selectedTokenAddress, selectedChainID])

    // check if has sufficient balance for current amount
    const hasEnoughBalance = useMemo(() => {
        if (!amount) return false
        return hasSufficientBalance(amount)
    }, [amount, hasSufficientBalance])

    // check if should show insufficient balance error
    // gate on !isFetchingSpendableBalance (NOT isFetchingBalance) so we wait
    // for BOTH the smart-account AND the Rain collateral query to settle
    // before deciding the user has insufficient funds. Otherwise a user with
    // (smart < amount < smart+collateral) sees a flash of "insufficient" while
    // collateral is still loading, which redirects them to /add-money even
    // though useSpendBundle would route through collateral.
    // Short only once the live total is read (TASK-25467): the gate and the "Add $X" gap both run on
    // `liveSpendableUsd`, so a half-read balance is neither short nor funded.
    const isInsufficientBalance = useMemo(() => {
        return (
            isLoggedIn &&
            !!amount &&
            liveSpendableUsd !== undefined &&
            !hasEnoughBalance &&
            !isFetchingSpendableBalance &&
            !isLoading &&
            !isCreatingCharge &&
            !isFetchingCharge &&
            !isRecording &&
            !isCalculatingRoute &&
            // a payment that may still land is not a shortfall
            !pendingSend.isPending
        )
    }, [
        isLoggedIn,
        amount,
        liveSpendableUsd,
        hasEnoughBalance,
        isFetchingSpendableBalance,
        isLoading,
        isCreatingCharge,
        isFetchingCharge,
        isRecording,
        isCalculatingRoute,
        pendingSend.isPending,
    ])

    // validate username recipient can only receive on arbitrum
    const validateUsernameRecipient = useCallback((): string | null => {
        if (recipient?.recipientType === 'USERNAME') {
            // for username recipients, only arbitrum is allowed
            if (selectedChainID && selectedChainID !== PEANUT_WALLET_CHAIN.id.toString()) {
                return t('errors.usernameArbitrumOnly')
            }
        }
        return null
    }, [recipient?.recipientType, selectedChainID, t])

    // update url with chargeId (shallow update - no re-render)
    const updateUrlWithChargeId = useCallback((chargeId: string) => {
        const currentUrl = new URL(window.location.href)
        if (currentUrl.searchParams.get('chargeId') !== chargeId) {
            currentUrl.searchParams.set('chargeId', chargeId)
            window.history.replaceState({}, '', currentUrl.pathname + currentUrl.search)
        }
    }, [])

    // remove chargeId from url (shallow update - no re-render)
    const removeChargeIdFromUrl = useCallback(() => {
        const currentUrl = new URL(window.location.href)
        if (currentUrl.searchParams.has('chargeId')) {
            currentUrl.searchParams.delete('chargeId')
            window.history.replaceState({}, '', currentUrl.pathname + currentUrl.search)
        }
    }, [])

    // handle payment button click - decides whether to skip confirm or not
    // - if logged in + peanut wallet + same chain/token → create charge and pay directly
    // - if logged in + peanut wallet + cross-chain/diff token → go to confirm view
    // - if not logged in → action list handles it
    const handlePayment = useCallback(
        async (
            shouldReturnAfterCreatingCharge: boolean = false,
            bypassLoginCheck: boolean = false
        ): Promise<{ success: boolean }> => {
            if (!recipient || !amount || !selectedTokenAddress || !selectedChainID) {
                setError({ showError: true, errorMessage: t('errors.missingData') })
                return { success: false }
            }

            // validate username recipient
            const validationError = validateUsernameRecipient()
            if (validationError) {
                setError({ showError: true, errorMessage: validationError })
                return { success: false }
            }

            // if not logged in, don't proceed (action list handles this)
            if (!bypassLoginCheck && (!isLoggedIn || !walletAddress)) {
                setError({ showError: true, errorMessage: t('errors.logInToContinue') })
                return { success: false }
            }
            // a payment to this recipient may still land, or a tap in this tick started one:
            // paying stays off until it is final
            if (!pendingSend.claim()) return { success: false }

            setIsLoading(true)
            clearError()

            let unlockHoldId: string | undefined
            try {
                // step 1: use existing charge if available (from url), otherwise create new one
                let chargeResult = charge // use existing charge if loaded from chargeIdFromUrl
                let amountToSend = amount

                // An open-amount request is priced by its requestee before it is
                // paid: every payment path reads the amount from the charge.
                if (chargeResult?.openAmount) {
                    amountToSend = toApiAmount(amount)
                    await chargesApi.setAmount(chargeResult.uuid, amountToSend)
                    chargeResult = { ...chargeResult, tokenAmount: amountToSend, currencyAmount: amountToSend }
                    setCharge(chargeResult)
                    setUsdAmount(amountToSend)
                }

                if (!chargeResult) {
                    // USDC and USDT are $1 (TASK-23850): the charge needs only their
                    // symbol and decimals, which are known without the chain list or
                    // a price. Existing charges already fix their token amount and
                    // metadata, so they never depend on the price service here.
                    const token = requestPayTokenMeta(selectedTokenAddress, selectedChainID)
                    if (!token || !isRequestToken(token.symbol)) {
                        throw new Error('Only USDC and USDT are supported for requests.')
                    }
                    // USDC and USDT only (TASK-23850): the token amount is the USD amount
                    const paymentUsdAmount = Number(amount)
                    if (!Number.isFinite(paymentUsdAmount) || paymentUsdAmount <= 0) {
                        throw new Error('Token price is unavailable. Please try again.')
                    }
                    // only create new charge if we don't have one already
                    chargeResult = await createCharge({
                        tokenAmount: amount,
                        tokenAddress: selectedTokenAddress as Address,
                        chainId: selectedChainID,
                        tokenSymbol: token.symbol,
                        tokenDecimals: token.decimals,
                        recipientAddress: recipient.resolvedAddress,
                        // The only place the typed recipient still exists — the
                        // charge carries the address. createCharge keeps it only
                        // if it is an ENS name, so pass it as-is.
                        recipientEnsName: recipient.identifier,
                        transactionType: 'REQUEST',
                        reference: attachment.message,
                        attachment: attachment.file,
                        currencyAmount: paymentUsdAmount.toString(),
                        currencyCode: 'USD',
                    })
                    setCharge(chargeResult)
                    setUsdAmount(paymentUsdAmount.toString())
                }

                if (shouldReturnAfterCreatingCharge) {
                    setIsLoading(false)
                    return { success: true }
                }

                let success = true
                // step 2: decide flow based on token/chain
                // if same chain and same token (USDC on Arb) → pay directly (skip confirm)
                // if cross-chain or different token → go to confirm view
                if (isSameChainSameToken) {
                    // direct payment - same as old flow when isPeanutWallet && same token/chain
                    unlockHoldId = await reserveRefund(chargeResult)
                    pendingSend.begin(
                        chargeResult.uuid,
                        undefined,
                        unlockHoldId ? Number(chargeResult.settledAmount ?? 0) : undefined
                    )
                    const txResult = await sendMoney(
                        unlockHoldId
                            ? (chargeResult.requestLink.recipientAddress as Address)
                            : recipient.resolvedAddress,
                        unlockHoldId ? chargeResult.tokenAmount : amountToSend,
                        {
                            kind: 'REQUEST_PAY',
                            // Lets the backend settle the charge directly when the spend
                            // routes through Rain card collateral (the on-chain validator
                            // can't verify a collateral-contract tx). recordPayment below
                            // is then routed through the same trusted-completion path.
                            chargeId: chargeResult.uuid,
                            unlockHoldId,
                            onBroadcast: pendingSend.onBroadcast,
                        }
                    )
                    if (unlockHoldId) pendingSend.markPostSend()
                    // For the collateral-only strategy useSpendBundle returns only
                    // `txHash` (Rain coordinator submits the on-chain tx). Fall
                    // back to it so card-collateral users don't get an
                    // undefined hash here.
                    const { hash, source: txHashSource } = resolveSettledTxHash(txResult, 'semantic-request')
                    if (txHashSource !== 'userOpHash') pendingSend.markSent(hash)
                    else {
                        if (unlockHoldId) throw new Error('Awaiting refund receipt')
                        pendingSend.markPostSend()
                    }
                    setTxHash(hash)

                    // record payment
                    const paymentResult = await recordPayment({
                        chargeId: chargeResult.uuid,
                        chainId: PEANUT_WALLET_CHAIN.id.toString(),
                        txHash: hash,
                        tokenAddress: PEANUT_WALLET_TOKEN as Address,
                        payerAddress: walletAddress as Address,
                    })

                    setPayment(paymentResult)
                    if (unlockHoldId) {
                        recordedRefundHash.current = hash
                        success = (await pendingSend.recover()) === 'completed'
                    } else {
                        pendingSend.clear()
                        setIsSuccess(true)
                        setCurrentView('STATUS')
                    }

                    // refetch history and balance to immediately show updated status
                    // invalidate first to mark as stale, then refetch to force immediate update
                    queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
                    queryClient.refetchQueries({
                        queryKey: [TRANSACTIONS],
                        type: 'active', // force refetch even if data is fresh
                    })
                    queryClient.invalidateQueries({ queryKey: ['balance'] })
                } else {
                    // cross-chain or different token → go to confirm view
                    // update url with chargeId
                    updateUrlWithChargeId(chargeResult.uuid)
                    setCurrentView('CONFIRM')
                }
                setIsLoading(false)
                return { success }
            } catch (err) {
                // After the send left the wallet, any failure may hide money
                // that moved: recovery answers it, and paying stays off meanwhile.
                if (pendingSend.mayHaveSent(err)) {
                    const outcome = await pendingSend.recover()
                    setIsLoading(false)
                    return { success: outcome === 'completed' }
                }
                pendingSend.clear()
                if (unlockHoldId) void releaseUnlockPayment(unlockHoldId).catch(() => undefined)

                // Card re-approval dismissed, or the screen left, before
                // anything was prepared or signed — control flow, not a failed
                // payment. The charge stays open for another attempt.
                if (err instanceof SpendRecoveryAbortedError) {
                    setIsLoading(false)
                    return { success: false }
                }
                const errorMessage = toFriendlyError(err)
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
            attachment,
            walletAddress,
            selectedTokenAddress,
            selectedChainID,
            charge,
            isLoggedIn,
            isSameChainSameToken,
            validateUsernameRecipient,
            createCharge,
            sendMoney,
            pendingSend,
            recordPayment,
            queryClient,
            updateUrlWithChargeId,
            setCharge,
            setTxHash,
            setPayment,
            setIsSuccess,
            setCurrentView,
            setError,
            setIsLoading,
            setUsdAmount,
            clearError,
            toFriendlyError,
            t,
        ]
    )

    // prepare route when entering confirm view
    const prepareRoute = useCallback(async () => {
        if (!charge || !walletAddress) return

        // check if charge is for same chain and same token (no route needed)
        const isChargeSameChainToken =
            charge.chainId === PEANUT_WALLET_CHAIN.id.toString() &&
            areEvmAddressesEqual(charge.tokenAddress, PEANUT_WALLET_TOKEN)

        // The charge supplies all destination details, even when the token-price query failed.
        if (!isChargeSameChainToken) {
            await calculateRoute({
                source: {
                    address: walletAddress as Address,
                    tokenAddress: PEANUT_WALLET_TOKEN as Address,
                    chainId: PEANUT_WALLET_CHAIN.id.toString(),
                },
                destination: {
                    recipientAddress: charge.requestLink.recipientAddress as Address,
                    tokenAddress: charge.tokenAddress as Address,
                    tokenAmount: charge.tokenAmount,
                    tokenDecimals: charge.tokenDecimals,
                    tokenType: 1, // ERC20
                    chainId: charge.chainId,
                },
                context: 'pay-request',
                contextId: charge.uuid,
                senderPeanutWalletAddress: walletAddress as Address,
            })
        }
    }, [charge, walletAddress, calculateRoute])

    // fetch charge from url if chargeIdFromUrl is present but charge is not loaded
    useEffect(() => {
        if (
            chargeIdFromUrl &&
            !charge &&
            (currentView === 'INITIAL' || currentView === 'CONFIRM' || currentView === 'RECEIPT') &&
            !isFetchingCharge
        ) {
            fetchCharge(chargeIdFromUrl)
                .then((fetchedCharge) => {
                    setCharge(fetchedCharge)

                    // check if charge is already paid - if so, switch to receipt view
                    const isPaid = fetchedCharge.fulfillmentPayment?.status === 'SUCCESSFUL'
                    if (isPaid && (currentView === 'CONFIRM' || currentView === 'INITIAL')) {
                        setCurrentView('RECEIPT')
                        return
                    }
                    // A request in a token requests no longer take (ETH) can't be
                    // paid anymore: the page says so and never opens Confirm, so
                    // nothing here selects its token (TASK-23850).
                    if (isUnpayableRequestCharge(fetchedCharge)) return
                    // the requestee chooses an open amount on the input view
                    if (fetchedCharge.openAmount && currentView === 'CONFIRM') {
                        setCurrentView('INITIAL')
                    }

                    // set amount from charge if not already set. A fixed charge always sets it: an
                    // ?amount= in the URL is only for an amount the requestee chooses (TASK-25467)
                    if ((!amount || !fetchedCharge.openAmount) && fetchedCharge.tokenAmount) {
                        setAmount(fetchedCharge.tokenAmount)
                        setUsdAmount(fetchedCharge.currencyAmount || '')
                    }
                    // set token/chain from charge for token selector context
                    if (fetchedCharge.chainId) {
                        setSelectedChainID(fetchedCharge.chainId)
                    }
                    if (fetchedCharge.tokenAddress) {
                        setSelectedTokenAddress(fetchedCharge.tokenAddress)
                    }
                })
                .catch((err) => {
                    console.error('failed to fetch charge:', err)
                    setError({ showError: true, errorMessage: t('errors.paymentDetailsLoadFailed') })
                })
        }
    }, [
        chargeIdFromUrl,
        charge,
        currentView,
        isFetchingCharge,
        fetchCharge,
        setCharge,
        amount,
        setAmount,
        setUsdAmount,
        setError,
        setSelectedChainID,
        setSelectedTokenAddress,
        setCurrentView,
        t,
    ])

    const isPendingSendRef = useRef(pendingSend.isPending)
    isPendingSendRef.current = pendingSend.isPending

    // call prepareRoute when entering confirm view and charge is ready
    useEffect(() => {
        if (currentView === 'CONFIRM' && charge && !isPendingSendRef.current) {
            prepareRoute()
        }
    }, [currentView, charge, prepareRoute])

    // SDA deposit addresses don't expire — no route-expiry handlers needed.

    // execute payment from confirm view (handles both same-chain and cross-chain)
    const executePayment = useCallback(async () => {
        if (!recipient || !amount || !walletAddress || !charge) {
            setError({ showError: true, errorMessage: t('errors.missingData') })
            return
        }

        // The prepared route carries Rhino's quote only until it expires.
        // Decided at the tap (a render-time flag goes stale on an open screen):
        // past expiry, re-quote and let the user confirm the fresh numbers
        // instead of broadcasting the stale route.
        if (needsRoute && quoteExpiresAt && isQuoteNearExpiry(quoteExpiresAt)) {
            await prepareRoute()
            return
        }
        // a payment to this recipient may still land, or a tap in this tick started one:
        // paying stays off until it is final
        if (!pendingSend.claim()) return

        setIsLoading(true)
        clearError()

        let unlockHoldId: string | undefined
        try {
            let hash: Hash
            let txHashSource: 'receipt' | 'txHash' | 'userOpHash'

            // check if charge is for same chain and same token (usdc on arbitrum)
            const isChargeSameChainToken =
                charge.chainId === PEANUT_WALLET_CHAIN.id.toString() &&
                areEvmAddressesEqual(charge.tokenAddress, PEANUT_WALLET_TOKEN)

            if (charge.companyCharge && !isChargeSameChainToken) throw new Error('Payment unavailable')
            unlockHoldId = await reserveRefund(charge)
            pendingSend.begin(charge.uuid, undefined, unlockHoldId ? Number(charge.settledAmount ?? 0) : undefined)
            if (isChargeSameChainToken) {
                // direct payment for same-chain same-token (e.g. direct requests)
                const txResult = await sendMoney(charge.requestLink.recipientAddress as Address, charge.tokenAmount, {
                    kind: 'REQUEST_PAY',
                    // See sibling site (~line 297): lets the backend settle the
                    // charge directly when the spend routes through Rain card
                    // collateral; recordPayment below is routed through the same
                    // trusted-completion path.
                    chargeId: charge.uuid,
                    unlockHoldId,
                    onBroadcast: pendingSend.onBroadcast,
                })
                if (unlockHoldId) pendingSend.markPostSend()
                // collateral-only routes return `txHash` only — see
                // sibling site at line ~293 for the same fallback.
                const settled = resolveSettledTxHash(txResult, 'semantic-request-pay')
                hash = settled.hash
                txHashSource = settled.source
            } else if (needsRoute && routeTransactions && routeTransactions.length > 0) {
                // cross-chain or token swap payment via Rhino SDA. Pass
                // `requiredUsdcAmount = payAmount` (principal + Rhino fee on SDA
                // path) so a collateral-only payer auto-tops-up the kernel from
                // their card before the route's transfer fires; without this,
                // `useWallet.sendTransactions` falls through to the smart-only
                // legacy path and the spend reverts with ERC20 insufficient
                // balance. payAmount is null only when the route hasn't been
                // calculated yet — gated by `needsRoute && routeTransactions`.
                const requiredUsdcAmount = calculatedPayAmount
                    ? parseUnits(calculatedPayAmount, PEANUT_WALLET_TOKEN_DECIMALS)
                    : undefined
                const txResult = await sendTransactions(
                    routeTransactions.map((tx) => ({
                        to: tx.to,
                        data: tx.data,
                        value: tx.value,
                    })),
                    requiredUsdcAmount !== undefined
                        ? {
                              chainId: PEANUT_WALLET_CHAIN.id.toString(),
                              requiredUsdcAmount,
                              kind: 'REQUEST_PAY',
                              onBroadcast: pendingSend.onBroadcast,
                          }
                        : undefined
                )
                const settled = resolveSettledTxHash(txResult, 'semantic-request-fulfill')
                hash = settled.hash
                txHashSource = settled.source
            } else {
                throw new Error('route not ready for cross-chain payment')
            }

            if (txHashSource !== 'userOpHash') pendingSend.markSent(hash)
            else {
                if (unlockHoldId) throw new Error('Awaiting refund receipt')
                pendingSend.markPostSend()
            }
            setTxHash(hash)

            // record payment to backend
            // Under the Rhino SDA flow, BRIDGE_EXECUTED webhook is authoritative
            // for charge completion — this recordPayment writes the optimistic row
            // so UI + history update immediately. Cross-chain
            // path uses the SDA-address + bridgeId correlation in the backend.
            const paymentResult = await recordPayment({
                chargeId: charge.uuid,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash: hash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: walletAddress as Address,
                sourceChainId: selectedChainID || undefined,
                sourceTokenAddress: selectedTokenAddress || undefined,
                sourceTokenSymbol: charge.tokenSymbol,
            })

            setPayment(paymentResult)
            if (unlockHoldId) {
                recordedRefundHash.current = hash
                await pendingSend.recover()
            } else {
                pendingSend.clear()
                setIsSuccess(true)
                setCurrentView('STATUS')
            }

            // refetch history and balance to immediately show updated status
            // invalidate first to mark as stale, then refetch to force immediate update
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            queryClient.refetchQueries({
                queryKey: [TRANSACTIONS],
                type: 'active', // force refetch even if data is fresh
            })
            queryClient.invalidateQueries({ queryKey: ['balance'] })
        } catch (err) {
            // After the send left the wallet, any failure may hide money that
            // moved: recovery answers it, and paying stays off meanwhile.
            if (pendingSend.mayHaveSent(err)) {
                await pendingSend.recover()
                return
            }
            pendingSend.clear()
            if (unlockHoldId) void releaseUnlockPayment(unlockHoldId).catch(() => undefined)

            // Card re-approval dismissed, or the screen left, before anything
            // was prepared or signed — control flow, not a failed payment.
            if (err instanceof SpendRecoveryAbortedError) return

            const errorMessage = toFriendlyError(err)
            setError({ showError: true, errorMessage })
        } finally {
            pendingSend.release()
            setIsLoading(false)
        }
    }, [
        recipient,
        amount,
        walletAddress,
        charge,
        needsRoute,
        routeTransactions,
        calculatedPayAmount,
        quoteExpiresAt,
        prepareRoute,
        selectedChainID,
        selectedTokenAddress,
        sendMoney,
        sendTransactions,
        pendingSend,
        recordPayment,
        queryClient,
        setTxHash,
        setPayment,
        setIsSuccess,
        setCurrentView,
        setError,
        setIsLoading,
        clearError,
        toFriendlyError,
        t,
    ])

    // go back from confirm to initial
    const goBackToInitial = useCallback(() => {
        setCurrentView('INITIAL')
        setCharge(null)
        resetRoute()
        removeChargeIdFromUrl()
    }, [setCurrentView, setCharge, resetRoute, removeChargeIdFromUrl])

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
     * is read until it is final before the success screen states an amount or
     * a status (TASK-23856). Meanwhile `isLoading` keeps the deposit screen on
     * its confirming state. A failed or cancelled charge goes back to the
     * amount screen with an error; one still open after a minute shows the
     * success screen in its confirming form.
     */
    const completeExternalWalletPayment = useCallback(async () => {
        if (charge) {
            setIsLoading(true)
            const { charge: booked, outcome } = await readChargeUntilFinal(() => fetchCharge(charge.uuid), {
                isCancelled: () => hasLeftScreenRef.current,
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
        }
        setIsExternalWalletPayment(true)
        setCurrentView('STATUS')
    }, [charge, fetchCharge, setCharge, setIsLoading, setError, t, setIsExternalWalletPayment, setCurrentView])

    return {
        // state
        amount,
        usdAmount,
        currentView,
        parsedUrl,
        recipient,
        chargeIdFromUrl,
        isAmountFromUrl,
        isTokenFromUrl,
        isChainFromUrl,
        attachment,
        charge,
        payment,
        txHash,
        error,
        // a pending payment keeps paying busy until recovery says it is final
        isLoading:
            isLoading ||
            isCreatingCharge ||
            isFetchingCharge ||
            isRecording ||
            isCalculatingRoute ||
            pendingSend.isPending,
        isSuccess,
        isFetchingCharge,
        isPaymentStatusUnknown,
        isExternalWalletPayment,

        // route calculation state (for confirm view)
        routeTransactions,
        calculatedGasCost,
        calculatedReceiveAmount,
        calculatedFeeUsd,
        isCalculatingRoute,
        isFeeEstimationError,
        routeError,

        // computed
        canProceed,
        hasSufficientBalance: hasEnoughBalance,
        isInsufficientBalance,
        isLoggedIn,
        walletAddress,
        formattedBalance: formattedSpendableBalance,
        balanceFillAmount: spendableBalanceDecimal,
        liveSpendableUsd,
        isSpendableBalanceSettled,
        isXChain,
        isDiffToken,
        needsRoute,
        isSameChainSameToken,

        // token selector (from context for ui)
        selectedChainID,
        selectedTokenAddress,
        selectedTokenData,
        setSelectedChainID,
        setSelectedTokenAddress,

        // actions
        setAmount,
        setAttachment,
        clearError,
        handlePayment,
        prepareRoute,
        executePayment,
        goBackToInitial,
        resetSemanticRequestFlow,
        setCurrentView,
        setIsExternalWalletPayment,
        completeExternalWalletPayment,
    }
}
