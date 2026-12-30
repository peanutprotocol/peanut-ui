'use client'

import { useReturnTo, useSafeBack } from '@/hooks/useSafeBack'

import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { PEANUT_WALLET_TOKEN } from '@/constants/wallet-token.consts'
import { useWallet } from '@/hooks/wallet/useWallet'
import { getCountryFromAccount } from '@/utils/bridge.utils'
import {
    BRIDGE_OFFRAMP_MIN_USD,
    bankPayoutMinimum,
    meetsBankPayoutMinimum,
    usdAmountInCents,
    spendableBalanceOffer,
} from './amount-validation'
import { formatBankAmount } from '@/utils/currency'
import { useSendFlowOrigin } from '@/hooks/useSendFlowOrigin'
import { useRouter } from 'next/navigation'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { formatUnits } from 'viem'
import { useLimitsValidation } from '@/features/limits/hooks/useLimitsValidation'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { withdrawBankUrl, withdrawCountryUrl } from '@/utils/native-routes'
import { SCAN_ID_PARAM, takeScannedDestination, withdrawTokenForChain } from './destination'
import { addressFamilyForChainId } from '@/lib/validation/addressFamily'
import { tokenSelectorContext } from '@/context/tokenSelector.context'
import { readReturnTo, RETURN_TO_PARAM } from '@/utils/return-to.utils'
import { parseAsString, parseAsBoolean, useQueryState } from 'nuqs'
import { useTranslations } from 'next-intl'
import { useFlowStepper } from '@/hooks/useFlowStepper'
import { useWithdrawFlow } from './WithdrawFlowContext'
import { useWithdrawAmount, useWithdrawAmountIsTotal, useWithdrawDestinationAmount } from './useWithdrawAmount'
import { bankAmountCurrency, isUsdBankAccount, normalizeBankAmount } from './bank-amount'
import { DEFAULT_USD_PAYOUT_SPEED } from './usd-payout-speed'
import { useBalanceOffer } from './useBalanceOffer'
import { useUsdPayoutSpeeds } from './useUsdPayoutSpeeds'
import { useDebounce } from '@/hooks/useDebounce'
import { useBridgeOfframpQuote } from '@/hooks/useBridgeOfframpQuote'
import { WITHDRAW_ROOT_STEPS, type BankCost } from './types'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { ADD_MONEY_RETURN_PARAM, keepWithdrawAddMoneyReturn } from './add-money-return'
import type { WithdrawShortfall } from './components/WithdrawShortfallActions'
import { SAVED_ACCOUNT_PARAM } from './useSavedAccountParam'

/**
 * Flow hook for the root /withdraw page: the method → amount stepper (step in
 * the URL as a named screen id), the USD amount (also in the URL), amount
 * validation, and the per-method continue routing. Views stay dumb.
 */
export function useWithdrawRootFlow() {
    const router = useRouter()
    const goBackToSend = useSafeBack('/send', { replace: true })
    const t = useTranslations('withdraw')
    const tErrors = useTranslations('errors')

    const [, setShowAll] = useQueryState('showAll', parseAsBoolean.withDefault(false))
    const [methodParam] = useQueryState('method', parseAsString)
    const [scanIdParam] = useQueryState(SCAN_ID_PARAM, parseAsString)
    const [returnToParam] = useQueryState(RETURN_TO_PARAM, parseAsString)
    // an explicit origin (e.g. the exchange-rate widget's "Try it!" CTA) wins
    // over /home, which only fits tab-bar entries. Rewinds rather than pushes:
    // a pushed /home kept the withdraw flow under it, so back from home
    // reopened it.
    const leaveFlow = useReturnTo(
        readReturnTo({ get: (key: string) => (key === RETURN_TO_PARAM ? returnToParam : null) }, '/withdraw') ?? '/home'
    )
    const { isFromSendFlow, isCryptoFromSend, isBankFromSend } = useSendFlowOrigin()

    const {
        error,
        setError,
        selectedMethod,
        selectedBankAccount,
        setSelectedBankAccount,
        setSelectedMethod,
        isMaxWithdrawal,
        setIsMaxWithdrawal,
        setRecipient,
        setIsValidRecipient,
        setScannedRecipient,
    } = useWithdrawFlow()

    const { supportedChainsAndTokens, isLoadingChains, setSelectedChainID, setSelectedTokenAddress } =
        useContext(tokenSelectorContext)

    const [urlAmount, setUrlAmount] = useWithdrawAmount()
    const [isAmountTotal, setIsAmountTotal] = useWithdrawAmountIsTotal()
    // raw amount currently typed in the input; the URL is the commit point
    const [rawTokenAmount, setRawTokenAmount] = useState<string>(urlAmount)
    const [destinationAmount, setDestinationAmount] = useWithdrawDestinationAmount()

    const stepper = useFlowStepper({
        steps: WITHDRAW_ROOT_STEPS,
        guards: {
            // refresh/deep-link into the amount step with no method in flow
            // memory falls back to method selection instead of a dead screen
            amount: { ok: !!selectedMethod || isCryptoFromSend },
        },
        onExit: () => {
            // back on the method step leaves the flow
            if (isBankFromSend) {
                goBackToSend()
                return
            }
            leaveFlow()
        },
    })

    // A scanned address, old Send → Crypto links (/withdraw?method=crypto) and
    // old crypto amount-step links arrive here but belong to /withdraw/crypto. Decided from the URL on the first render, so the page
    // renders nothing while the effect below forwards: the Withdraw method list
    // must never show on the way (TASK-23054).
    const forwardsToCrypto = isCryptoFromSend || (stepper.step === 'amount' && selectedMethod?.type === 'crypto')
    useEffect(() => {
        if (!forwardsToCrypto) return
        // a scan's token comes from the chain list, so the scan waits for it
        if (scanIdParam && isLoadingChains) return
        const scanned = takeScannedDestination(scanIdParam)
        if (scanned) {
            // An EVM address that names no network starts on USDC on the wallet
            // chain, set here: the pay screen keeps the selection it finds, so a
            // Solana or Tron chain left in the app-wide selector would otherwise
            // be offered to an EVM address.
            const chainId = scanned.chainId ?? PEANUT_WALLET_CHAIN.id.toString()
            const tokenAddress = scanned.chainId
                ? withdrawTokenForChain(supportedChainsAndTokens[scanned.chainId]?.tokens, {
                      symbol: scanned.tokenSymbol,
                      address: scanned.tokenAddress,
                  })?.address
                : PEANUT_WALLET_TOKEN
            if (tokenAddress) {
                setSelectedChainID(chainId)
                setSelectedTokenAddress(tokenAddress)
                setRecipient({ name: scanned.name, address: scanned.address })
                setIsValidRecipient(true)
                // The network and asset the scan named travel with it: the pay
                // screen sends on that pair or not at all.
                setScannedRecipient({
                    addressFamily: addressFamilyForChainId(scanned.chainId),
                    ...(scanned.chainId ? { chainId: scanned.chainId } : {}),
                    ...(scanned.tokenSymbol || scanned.tokenAddress ? { tokenAddress } : {}),
                })
            }
        }
        if (selectedMethod?.type !== 'crypto') {
            setSelectedMethod({ type: 'crypto', title: 'Crypto', countryPath: undefined })
        }
        setSelectedBankAccount(null)
        const params = new URLSearchParams()
        if (methodParam) params.set('method', methodParam)
        if (urlAmount) params.set('amount', urlAmount)
        // toString, not `params.size`: Safari before 17 has no `size`, which
        // dropped the send marker and the amount from the forward
        const query = params.toString()
        router.replace(`/withdraw/crypto${query ? `?${query}` : ''}`)
    }, [
        forwardsToCrypto,
        selectedMethod,
        scanIdParam,
        isLoadingChains,
        supportedChainsAndTokens,
        methodParam,
        urlAmount,
        setSelectedChainID,
        setSelectedTokenAddress,
        setRecipient,
        setIsValidRecipient,
        setScannedRecipient,
        setSelectedBankAccount,
        setSelectedMethod,
        router,
    ])

    // flag to know if the user has manually entered something
    const userTypedRef = useRef<boolean>(false)

    const {
        spendableBalance: balance,
        formattedSpendableBalance,
        availableSpendableBalance,
        isSpendableBalanceReady,
        isSpendableBalanceSettled,
    } = useWallet()

    // Spend ceiling = the displayed total spendable. We gate on display (not an
    // available-now subset) so we never block funds the live withdraw could route;
    // an in-transit shortfall fails late with a settling message. See useWallet.
    const maxDecimalAmount = useMemo(() => {
        return balance !== undefined ? Number(formatUnits(balance, PEANUT_WALLET_TOKEN_DECIMALS)) : 0
    }, [balance])

    // Displayed total spendable (smart + collateral), single-sourced + formatted
    // by the hook. Empty while loading so we don't flash "$0.00".
    const walletBalance = balance === undefined ? '' : formattedSpendableBalance

    // crypto withdrawals are plain on-chain transfers — fiat-rail minimums don't
    // apply. selectedMethod is the routing source of truth; the URL param only
    // covers the first render before the mount effect commits the crypto method.
    const isCryptoWithdraw = selectedMethod ? selectedMethod.type === 'crypto' : isCryptoFromSend

    // A bank account paid in EUR, GBP, MXN or COP takes the amount in that
    // currency (TASK-23054): the user types the bank amount, and the USD
    // under it converts at the quote rate, fees included — so the min,
    // balance and limit checks below run on what will actually leave.
    const bankCurrency = selectedMethod?.type === 'bridge' ? bankAmountCurrency(selectedBankAccount) : null
    const bankRate = useBridgeOfframpQuote({ currency: bankCurrency, enabled: stepper.step === 'amount' })
    // The URL holds a converted withdrawal as one of two sums, as the review reads it: `amount`, a total in
    // dollars that the fee comes out of (dollars typed, the whole balance), or `destinationAmount`, what the
    // bank gets. `amountCurrency` is only the currency the field shows: a toggle never changes the sum.
    const [amountCurrencyParam, setAmountCurrencyParam] = useQueryState('amountCurrency', parseAsString)
    const isBankFieldInUsd = !!bankCurrency && amountCurrencyParam === 'usd'

    // A dollar account gets exactly the dollars typed and the fee comes on top (TASK-26382), so the balance
    // must cover the total. Only "Withdraw $<balance>" is a total: the fee comes out of it. The price is
    // standard ACH's, which the review opens on; the backend counts it.
    const isUsdBank = selectedMethod?.type === 'bridge' && isUsdBankAccount(selectedBankAccount)
    const isUsdTotal = isUsdBank && isAmountTotal
    const usdCents = isUsdBank ? usdAmountInCents(rawTokenAmount) : null
    const pricedCents = useDebounce(usdCents, 300)
    const usdPrice = useUsdPayoutSpeeds({
        enabled: isUsdBank && stepper.step === 'amount' && !!pricedCents,
        customerId: null,
        externalAccountId: null,
        sum: !pricedCents ? null : isUsdTotal ? { amountUsd: pricedCents } : { bankReceives: pricedCents },
    })
    const usdOption = usdPrice.options.find(({ speed }) => speed === DEFAULT_USD_PAYOUT_SPEED)
    const usdQuote = (pricedCents === usdCents && usdOption?.quote) || null
    // A small payout in another currency pays a flat fee on top of its price: the quote for the amount has it.
    const convertedTotal = bankCurrency ? usdAmountInCents(urlAmount) : null
    const isConvertedTotal = convertedTotal !== null
    const convertedSum = !bankCurrency
        ? null
        : isConvertedTotal
          ? { sourceAmount: convertedTotal }
          : { destinationAmount: destinationAmount || undefined }
    const convertedKey = JSON.stringify(convertedSum)
    const pricedKey = useDebounce(convertedKey, 300)
    const isConvertedPriced = pricedKey === convertedKey && !!Object.values(convertedSum ?? {})[0]
    const { quote: convertedQuote, isError: isConvertedQuoteFailed } = useBridgeOfframpQuote({
        currency: isConvertedPriced ? bankCurrency : null,
        ...convertedSum,
        enabled: stepper.step === 'amount',
    })
    // What the bank gets out of a total is known only from its quote, so Continue waits for it. A quote that
    // fails does not hold Continue: the review prices it again and holds Confirm.
    const isPricePending =
        isConvertedTotal && !(isConvertedPriced && (convertedQuote?.destinationAmount || isConvertedQuoteFailed))
    /** What the typed amount costs; null until priced, and the review checks it again. */
    const bankCost: BankCost | null = usdQuote
        ? {
              currency: 'USD',
              bankReceives: usdQuote.bankReceivesUsd,
              feeUsd: usdQuote.feeUsd,
              totalUsd: usdQuote.totalUsd,
          }
        : isConvertedPriced &&
            bankCurrency &&
            convertedQuote?.destinationAmount &&
            convertedQuote.sourceAmount &&
            Number(convertedQuote.feeUsd) > 0
          ? {
                currency: bankCurrency.toUpperCase(),
                bankReceives: convertedQuote.destinationAmount,
                feeUsd: convertedQuote.feeUsd!,
                totalUsd: convertedQuote.sourceAmount,
            }
          : null
    const usdCost = bankCost ? Number(bankCost.totalUsd) : null

    // The USD floor under every bank payout. No amount-step minimum for crypto:
    // same-chain (Arbitrum) withdrawals are direct transfers with no floor,
    // matching send-via-link. Rhino's per-network bridge minimums are enforced
    // chain-aware at review time (see withdraw/crypto), once the destination is
    // known.
    const minUsdAmount = isCryptoWithdraw ? 0 : BRIDGE_OFFRAMP_MIN_USD

    // A bank amount typed in its currency meets the payout minimum in that
    // currency: exactly 50 MXN passes (TASK-23054). The USD floor above still
    // applies to what it converts to. Shared with the submit-side re-check in
    // useBridgeOfframpFlow.
    const bankPayout = isConvertedTotal ? isConvertedPriced && convertedQuote?.destinationAmount : destinationAmount
    const belowBankMinimum = !!bankCurrency && !!bankPayout && !meetsBankPayoutMinimum(Number(bankPayout), bankCurrency)

    // validate against user's limits for bank withdrawals
    // note: crypto withdrawals don't have fiat limits
    const limitsValidation = useLimitsValidation({
        flowType: 'offramp',
        // the total, once priced: the fee counts toward the limit
        amount: usdCost ?? rawTokenAmount,
        currency: 'USD',
    })

    const validateAmount = useCallback(
        (amountStr: string): boolean => {
            if (!amountStr) {
                setError({ showError: false, errorMessage: '' })
                return true
            }

            const amount = Number(amountStr)
            if (!Number.isFinite(amount) || amount <= 0) {
                setError({ showError: true, errorMessage: t('errors.invalidNumber') })
                return false
            }

            // AmountInput is USD-pinned on this page (price: 1), so the typed
            // value IS the USD value.
            const usdEquivalent = amount
            const leavesBalance = usdCost ?? amount

            // While the balance is still loading, maxDecimalAmount is 0 — skip the
            // balance check so a pre-filled amount isn't false-blocked; the effect
            // re-validates once it lands (validateAmount is in its deps).
            const balanceLoaded = balance !== undefined
            if (
                !belowBankMinimum &&
                usdEquivalent >= minUsdAmount &&
                (!balanceLoaded || leavesBalance <= maxDecimalAmount)
            ) {
                setError({ showError: false, errorMessage: '' })
                return true
            }

            // determine message
            let message = ''
            if (belowBankMinimum || usdEquivalent < minUsdAmount) {
                // the minimum in the currency the user typed
                const minDisplay =
                    belowBankMinimum && bankCurrency
                        ? formatBankAmount(bankPayoutMinimum(bankCurrency), bankCurrency)
                        : formatBankAmount(minUsdAmount, 'USD')
                message = isFromSendFlow
                    ? t('errors.minimumSend', { amount: minDisplay })
                    : t('errors.minimumWithdrawal', { amount: minDisplay })
            } else if (balanceLoaded && amount > maxDecimalAmount) {
                message = tErrors('notEnoughBalanceAddFunds')
            } else if (balanceLoaded && leavesBalance > maxDecimalAmount) {
                message = t('errors.totalAboveBalance', { total: formatBankAmount(leavesBalance, 'USD') })
            } else {
                message = t('errors.invalidAmount')
            }
            setError({ showError: true, errorMessage: message })
            return false
        },
        [
            balance,
            maxDecimalAmount,
            setError,
            isFromSendFlow,
            minUsdAmount,
            belowBankMinimum,
            bankCurrency,
            usdCost,
            t,
            tErrors,
        ]
    )

    // The exact string the balance tap last filled. Any other value reaching
    // handleAmountChange is the user typing, which retires the max intent.
    // Back from the review mounts this again with the amount and the intent kept.
    const filledFromBalanceRef = useRef<string | null>(isMaxWithdrawal || isAmountTotal ? urlAmount : null)

    // A URL write that lands after Continue's push discards that navigation in
    // Next.js, so Continue waits for a write from the field still in flight.
    const pendingUrlWriteRef = useRef<Promise<unknown> | null>(null)
    const trackUrlWrite = useCallback((write: Promise<unknown>) => {
        pendingUrlWriteRef.current = write
        const settle = () => {
            if (pendingUrlWriteRef.current === write) pendingUrlWriteRef.current = null
        }
        write.then(settle, settle)
    }, [])
    // A Continue still waiting on that write is dropped once the user moves on:
    // Back, another step, another Continue, or leaving the page.
    const continueTicketRef = useRef(0)
    useEffect(() => {
        continueTicketRef.current += 1
    }, [stepper.step])
    useEffect(
        () => () => {
            continueTicketRef.current += 1
        },
        []
    )

    const handleBalanceFilled = useCallback(
        (value: string) => {
            filledFromBalanceRef.current = value
            setIsMaxWithdrawal(true)
            if (isUsdBank) trackUrlWrite(setIsAmountTotal(true))
        },
        [setIsMaxWithdrawal, isUsdBank, setIsAmountTotal, trackUrlWrite]
    )

    const handleAmountChange = useCallback(
        (value: string | undefined) => {
            let newValue = value || ''
            // treat leading "0" from initial AmountInput mount as empty
            if (newValue === '0') {
                newValue = ''
            }
            setRawTokenAmount(newValue)

            if (newValue !== filledFromBalanceRef.current) {
                filledFromBalanceRef.current = null
                setIsMaxWithdrawal(false)
                if (isAmountTotal) trackUrlWrite(setIsAmountTotal(null))
            }

            // ignore programmatically injected tiny residual amounts (<1) before user interaction
            const numericVal = parseFloat(newValue)
            if (!userTypedRef.current && numericVal > 0 && numericVal < 1) {
                return // do not update state at all
            }

            // mark that the user has interacted once they type anything >= 1 or delete everything
            if (newValue === '' || numericVal >= 1) {
                userTypedRef.current = true
            }

            // the URL is the durable copy of the typed amount (survives refresh,
            // shareable mid-flow) — nuqs throttles the actual history writes.
            // A bank-currency field stores its sum in handleBankAmountEntered.
            if (!bankCurrency) trackUrlWrite(setUrlAmount(newValue === '' ? null : newValue))

            // clear any existing errors when user starts typing
            if (error.showError) {
                setError({ showError: false, errorMessage: '' })
            }
        },
        [
            setUrlAmount,
            error.showError,
            setError,
            setIsMaxWithdrawal,
            isAmountTotal,
            setIsAmountTotal,
            bankCurrency,
            trackUrlWrite,
        ]
    )

    /** Keeps the sum as it was entered: dollars, the whole balance included, are the total; the rest is for the bank. */
    const handleBankAmountEntered = useCallback(
        (value: string, denomination: string) => {
            const isTotal = denomination === 'USD'
            const total = isTotal && usdAmountInCents(value) ? value : ''
            // "90." or ".5" mid-typing is stored the way the quote API accepts it
            const bankSum = isTotal ? '' : (normalizeBankAmount(value) ?? '')
            // Writing an unchanged amount replaces the URL, and in Next.js that discards
            // a navigation in flight, such as Continue's push to the review.
            if (total ? total === urlAmount : !urlAmount && bankSum === destinationAmount) return
            trackUrlWrite(Promise.all([setUrlAmount(total || null), setDestinationAmount(bankSum || null)]))
        },
        [setUrlAmount, setDestinationAmount, urlAmount, destinationAmount, trackUrlWrite]
    )

    // only validate when rawTokenAmount changes and we're on the amount step
    useEffect(() => {
        if (stepper.step !== 'amount') return undefined
        if (rawTokenAmount === '') {
            setError({ showError: false, errorMessage: '' })
            return undefined
        }
        // a small delay to avoid validating while the user is still typing
        const timeoutId = setTimeout(() => {
            validateAmount(rawTokenAmount)
        }, 300)
        return () => clearTimeout(timeoutId)
    }, [rawTokenAmount, validateAmount, setError, stepper.step])

    /** Build the query string for a downstream route: amount + preserved send marker. */
    const downstreamQuery = useCallback(
        (extra?: Record<string, string>) => {
            const params = new URLSearchParams()
            for (const [key, value] of Object.entries(extra ?? {})) params.set(key, value)
            if (isFromSendFlow && methodParam && !params.has('method')) params.set('method', methodParam)
            // a bank-currency withdrawal is handed on as it was entered: the total, or the sum for the bank
            if (isConvertedTotal) {
                params.set('amount', urlAmount)
            } else if (bankCurrency) {
                if (destinationAmount) params.set('destinationAmount', destinationAmount)
            } else if (isUsdBank && !isUsdTotal) {
                if (usdCents) params.set('destinationAmount', usdCents)
            } else if (rawTokenAmount) {
                params.set('amount', rawTokenAmount)
            }
            const qs = params.toString()
            return qs ? `?${qs}` : ''
        },
        [
            isFromSendFlow,
            methodParam,
            rawTokenAmount,
            bankCurrency,
            destinationAmount,
            isConvertedTotal,
            urlAmount,
            isUsdBank,
            isUsdTotal,
            usdCents,
        ]
    )

    const handleAmountContinue = useCallback(() => {
        if (!validateAmount(rawTokenAmount) || !selectedMethod) return

        const usdVal = parseFloat(rawTokenAmount)
        posthog.capture(ANALYTICS_EVENTS.WITHDRAW_AMOUNT_ENTERED, {
            amount_usd: usdVal,
            method_type: selectedMethod.type,
            country: selectedMethod.countryPath,
            from_send_flow: isFromSendFlow,
        })

        const ticket = ++continueTicketRef.current
        const push = (url: string) => {
            const pending = pendingUrlWriteRef.current
            const go = () => {
                if (continueTicketRef.current === ticket) router.push(url)
            }
            if (pending) void pending.then(go, go)
            else go()
        }

        // Route based on selected method type (check method type first to avoid
        // a stale bank account taking priority)
        if (selectedMethod.type === 'crypto') {
            push(`/withdraw/crypto${downstreamQuery()}`)
        } else if (selectedMethod.type === 'manteca') {
            // Manteca (AR/BR) accounts route to the Manteca flow. Checked BEFORE
            // the generic saved-bank-account branch below — that branch targets
            // the Bridge bank page via getCountryFromAccount and would both
            // mis-route a Manteca account and throw when its country can't be
            // resolved. The manteca flow honors ?amount= and skips its own
            // amount entry (TASK-21664).
            const mantecaMethod = selectedMethod.title?.toLowerCase().replace(/\s+/g, '-') || 'bank-transfer'
            push(
                `/withdraw/manteca${downstreamQuery({ method: mantecaMethod, country: selectedMethod.countryPath ?? '' })}`
            )
        } else if (selectedBankAccount) {
            const country = getCountryFromAccount(selectedBankAccount)
            if (country) {
                // the account rides by id, so a reload of the bank page still knows it (`SAVED_ACCOUNT_PARAM`)
                push(withdrawBankUrl(country.path, downstreamQuery({ [SAVED_ACCOUNT_PARAM]: selectedBankAccount.id })))
            } else {
                // Never throw inside the click handler: a synchronous throw aborts
                // the router transition with no UI feedback, so the button silently
                // dies ("press Continue, nothing happens"). Surface a recoverable
                // error and log for observability instead.
                console.error('[withdraw] could not resolve country from saved bank account', {
                    type: selectedBankAccount.type,
                    countryName: selectedBankAccount.details?.countryName,
                    countryCode: selectedBankAccount.details?.countryCode,
                })
                setError({ showError: true, errorMessage: t('errors.countryUnresolved') })
            }
        } else if (selectedMethod.countryPath) {
            // A bridge method with no account yet — an old `?step=amount` link,
            // or flow memory lost to a refresh. The form comes first now, so
            // send them there with the amount they typed still in the URL.
            push(withdrawCountryUrl(selectedMethod.countryPath, downstreamQuery({ step: 'form' })))
        } else {
            // No branch matched the selected method — surface an error rather
            // than leaving the user with a silently-dead Continue button.
            console.error('[withdraw] no route matched for selected method', {
                type: selectedMethod.type,
                countryPath: selectedMethod.countryPath,
                hasBankAccount: !!selectedBankAccount,
            })
            setError({ showError: true, errorMessage: t('errors.setupFailed') })
        }
    }, [
        validateAmount,
        rawTokenAmount,
        selectedMethod,
        selectedBankAccount,
        isFromSendFlow,
        router,
        downstreamQuery,
        setError,
        t,
    ])

    const handleAmountBack = useCallback(() => {
        continueTicketRef.current += 1
        if (isCryptoFromSend) {
            // crypto from send: back leaves for /send (the method was implied)
            setSelectedMethod(null)
            goBackToSend()
            return
        }
        // back to method selection — clear the amount so it doesn't carry over
        // to a different method
        setRawTokenAmount('')
        void setUrlAmount(null)
        void setDestinationAmount(null)
        void setAmountCurrencyParam(null)
        void setIsAmountTotal(null)
        filledFromBalanceRef.current = null
        setIsMaxWithdrawal(false)
        if (selectedMethod?.type === 'bridge' && !selectedBankAccount) {
            void setShowAll(true)
        }
        setSelectedMethod(null)
        setSelectedBankAccount(null)
        void stepper.back()
    }, [
        selectedMethod,
        selectedBankAccount,
        setShowAll,
        isCryptoFromSend,
        goBackToSend,
        setSelectedMethod,
        setSelectedBankAccount,
        setUrlAmount,
        setDestinationAmount,
        setAmountCurrencyParam,
        setIsAmountTotal,
        setIsMaxWithdrawal,
        stepper,
    ])

    // check if continue button should be disabled
    const continueDisabled = useMemo(() => {
        if (!rawTokenAmount) return true
        if (bankCurrency && !isConvertedTotal && !destinationAmount) return true

        const numericAmount = parseFloat(rawTokenAmount)
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) return true

        if (numericAmount < minUsdAmount || belowBankMinimum) return true // below a payout minimum

        // only apply the balance ceiling once it has loaded (maxDecimalAmount is 0
        // while spendableBalance is undefined) — else Continue is disabled during load
        if ((balance !== undefined && (usdCost ?? numericAmount) > maxDecimalAmount) || error.showError) return true

        // fiat limits gate — crypto has no fiat limits
        return !isCryptoWithdraw && (limitsValidation.isLoading || limitsValidation.isBlocking)
    }, [
        rawTokenAmount,
        bankCurrency,
        isConvertedTotal,
        destinationAmount,
        balance,
        maxDecimalAmount,
        usdCost,
        error.showError,
        minUsdAmount,
        belowBankMinimum,
        isCryptoWithdraw,
        limitsValidation.isLoading,
        limitsValidation.isBlocking,
    ])

    // A short balance adds the gap in place (TASK-25467), as on Send. `isShort` is validateAmount's
    // balance check without its typing delay; the gate and its error stay on the displayed balance. The
    // gap reads the live one, which never reads higher, so "funded" also clears the error. A bank amount
    // in its own currency asks 1% more for the rate to move (Kush, 2026-11-27). An amount over the user's
    // limit offers no money to add: the limit message says why it cannot go.
    const amountUsd = usdCost ?? (Number(rawTokenAmount) || 0)
    const isShort =
        balance !== undefined &&
        amountUsd > maxDecimalAmount &&
        amountUsd >= minUsdAmount &&
        !belowBankMinimum &&
        (isCryptoWithdraw || !limitsValidation.isBlocking)
    const liveSpendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const addMoney = useAddMoneyAction({
        place: 'withdraw',
        targetUsd: bankCurrency && !isConvertedTotal ? amountUsd * 1.01 : amountUsd,
        spendableUsd: liveSpendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: `amount:${selectedMethod?.type ?? ''}:${rawTokenAmount}`,
        urlState: {
            step: 'amount',
            // a bank amount in its currency rides in destinationAmount
            amount: bankCurrency && !isConvertedTotal ? undefined : rawTokenAmount,
            destinationAmount: destinationAmount || undefined,
            [ADD_MONEY_RETURN_PARAM]: '1',
        },
    })
    const [fillBalanceRequest, setFillBalanceRequest] = useState(0)
    // "Withdraw $<balance>" only when that amount can go: at or above the USD floor, and priced at or above
    // the bank's own payout minimum (Chip on ui#4340). The field fills it in the currency it shows, so a
    // bank field toggled to USD offers nothing.
    // The cents the field fills: a plain floor makes 8.19 of $8.20.
    const balanceOfferUsd = isBankFieldInUsd ? 0 : (spendableBalanceOffer(maxDecimalAmount, minUsdAmount) ?? 0)
    const balanceOffer = useBalanceOffer({
        currency: isUsdBank ? 'usd' : bankCurrency,
        balanceUsd: isShort ? balanceOfferUsd : undefined,
    })
    const shortfall: WithdrawShortfall | undefined = isShort
        ? {
              gapUsd: addMoney.gapUsd,
              onAdd: () => {
                  // a bank page or /verify leaves /withdraw: the method and account come back from here
                  keepWithdrawAddMoneyReturn({ method: selectedMethod, account: selectedBankAccount })
                  addMoney.openAddMoney()
              },
              balanceUsd: balanceOffer || !(isUsdBank || bankCurrency) ? balanceOfferUsd : 0,
              bankGets: balanceOffer?.bankGets,
              // a priced total is over the balance while the typed amount alone is not
              feeOnly: usdCost !== null && Number(rawTokenAmount) <= maxDecimalAmount,
              onWithdrawBalance: () => {
                  // the field can hold this number already, then no change clears the error that blocks Continue
                  setError({ showError: false, errorMessage: '' })
                  setFillBalanceRequest((n) => n + 1)
              },
              bankSent: addMoney.bankSent,
              isFromSendFlow,
              drawer: addMoney.drawer,
          }
        : undefined

    return {
        forwardsToCrypto,
        shortfall,
        fillBalanceRequest,
        stepper,
        rawTokenAmount,
        walletBalance,
        maxDecimalAmount,
        handleBalanceFilled,
        error,
        isCryptoWithdraw,
        limitsValidation,
        continueDisabled,
        isPricePending,
        isFromSendFlow,
        isCryptoFromSend,
        isBankFromSend,
        selectedMethod,
        // a dollar bank account takes whole cents (TASK-26382)
        isUsdBank,
        // what the typed amount costs, for a bank account of any currency
        bankCost,
        // bank amount typed in its currency (TASK-23054): null outside EUR, GBP, MXN and COP accounts
        bankAmount: bankCurrency
            ? {
                  currency: bankCurrency,
                  rate: bankRate.quote?.rate ?? null,
                  rateFailed: bankRate.isError,
                  refetchRate: bankRate.refetch,
                  /** The sum as it was entered: the total in dollars, or what the bank gets in its currency. */
                  entered: isConvertedTotal
                      ? { amount: urlAmount, denomination: 'USD' }
                      : { amount: destinationAmount, denomination: bankCurrency.toUpperCase() },
                  onAmountEntered: handleBankAmountEntered,
                  isInUsd: isBankFieldInUsd,
                  onDenominationChange: (symbol: string) => {
                      const next = symbol.toUpperCase() === 'USD' ? 'usd' : null
                      if (next !== amountCurrencyParam) trackUrlWrite(setAmountCurrencyParam(next))
                  },
              }
            : null,
        handleAmountChange,
        handleAmountContinue,
        handleAmountBack,
    }
}
