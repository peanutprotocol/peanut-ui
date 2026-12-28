'use client'
import { useAppOrigin } from '@/hooks/useAppOrigin'
import { useToast } from '@/components/0_Bruddle/Toast'
import { toSupportedExchangeCurrency } from '@/constants/exchange-currencies.consts'
import { harnessPasskeyBypass } from '@/constants/harness.consts'
import { PUSH_PROMPT_TRIGGERS } from '@/constants/push-prompt.consts'
import {
    PEANUT_WALLET_CHAIN,
    PEANUT_WALLET_TOKEN,
    PEANUT_WALLET_TOKEN_DECIMALS,
    PEANUT_WALLET_TOKEN_SYMBOL,
} from '@/constants/zerodev.consts'
import { TRANSACTIONS } from '@/constants/query.consts'
import { tokenSelectorContext } from '@/context/tokenSelector.context'
import { loadingStateContext } from '@/context/loadingStates.context'
import { useAuth } from '@/context/authContext'
import { useDebounce } from '@/hooks/useDebounce'
import { useSubmissionKey } from '@/hooks/useSubmissionKey'
import { useExchangeRate } from '@/hooks/useExchangeRate'
import { offerPushPrompt } from '@/hooks/useNotifications'
import { useWallet } from '@/hooks/wallet/useWallet'
import { useDepositAccounts } from '@/features/deposit-accounts/useDepositAccounts'
import { useDepositAccountsEnabled } from '@/features/deposit-accounts/useDepositAccountsEnabled'
import { firstPayableCorridor } from '@/features/deposit-accounts/rails'
import { canShare } from '@/features/deposit-accounts/resolveScreen'
import { minorUnitDigits } from '@/features/deposit-accounts/payerAmount'
import { type IAttachmentOptions } from '@/interfaces/attachment'
import { wireErrorCode, apiErrorStatus } from '@/services/api-error'
import { requestsApi } from '@/services/requests'
import { beginClipboardCopy } from '@/utils/clipboard.utils'
import { formatTokenAmount, getRequestLink } from '@/utils/general.utils'
import * as Sentry from '@sentry/nextjs'
import * as peanutInterfaces from '@/interfaces/peanut-sdk-types'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { parseAsString, useQueryStates } from 'nuqs'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { payLinkUrl, shareableUrl } from '@/utils/url.utils'
import { parseAsAmount } from '@/utils/amount-param'
import {
    amountToCents,
    centsToAmountText,
    splitShareCents,
    splitStops,
} from '@/components/TransactionDetails/splitBill.utils'
import { clearSplitPayee, peekSplitPayee } from '@/components/TransactionDetails/splitBillPayee'
import {
    requestAmountFromInput,
    toApiAmount,
    toMinorUnitAmount,
    usdEquivalent,
    type AmountInputSides,
} from '../requestCurrency'

/**
 * State and behaviour for the create-request-link screen: amount/attachment
 * state, request create/update against the API, the debounced attachment
 * autosave, and the QR/share link derivation. The view only renders.
 */
export const useCreateRequestLink = () => {
    const origin = useAppOrigin()
    const t = useTranslations('request')
    const toast = useToast()
    const { address, isConnected } = useWallet()
    const { user } = useAuth()
    const { setSelectedChainID, setSelectedTokenAddress } = useContext(tokenSelectorContext)
    const { setLoadingState } = useContext(loadingStateContext)
    const queryClient = useQueryClient()
    // url params — nuqs per the url-as-state rule. `amount` and `merchant` are
    // read once (a prefilled link); `currency` is the requester's live
    // choice, so a reload or a shared link keeps it. No `currency` means USD,
    // which is what every link made before the field existed means.
    // `bill` is the "Split this bill" deep link: the dollar bill the requester
    // paid (splitBill.utils). While it is there, `amount` follows the field, so
    // a reload keeps a split picked on the slider or an amount typed over it.
    // `payee` names the payee left in session storage for a split whose link
    // must not name them (splitBillPayee).
    const [{ amount: paramsAmount, merchant, currency: paramsCurrency, bill, payee }, setQuery] = useQueryStates({
        amount: parseAsString,
        merchant: parseAsString,
        currency: parseAsString,
        bill: parseAsAmount,
        payee: parseAsString,
    })
    const currency = toSupportedExchangeCurrency(paramsCurrency) ?? 'USD'
    // Sanitize amount and limit to 2 decimal places
    const sanitizedAmount = useMemo(() => {
        if (!paramsAmount || isNaN(parseFloat(paramsAmount))) return ''
        // whole units (COP) round up before the cut to 2 decimals: after it, 1500.001 pesos opened as 1500
        const amount = minorUnitDigits(currency) === 0 ? toMinorUnitAmount(paramsAmount, currency) : paramsAmount
        // without the thousands commas: the amount field reads "1,500" as nothing
        return formatTokenAmount(amount, 2)?.replace(/,/g, '') ?? ''
    }, [paramsAmount, currency])
    // read on the first render and used once: a reload or a later visit opens with an empty comment
    const userId = user?.user.userId
    const [splitPayee] = useState(() => peekSplitPayee(userId, payee))
    useEffect(() => clearSplitPayee(userId), [userId])
    const splitName = merchant ?? splitPayee
    const merchantComment = splitName ? t('billSplitFor', { merchant: splitName }) : null
    // The bill is in dollars, so only a dollar request has a split: in another
    // currency the same number would ask for a different amount.
    const billCents = useMemo(() => (currency === 'USD' ? amountToCents(bill) : null), [bill, currency])
    const stops = useMemo(() => (billCents ? splitStops(billCents) : []), [billCents])

    // Core state
    // What the requester typed, in `currency`. A split link opens at the first
    // stop, and `amount` beside a bill is dollars, never another currency.
    const [requestAmount, setRequestAmount] = useState<string>(() => {
        if (!bill) return sanitizedAmount
        if (!stops.length) return ''
        if (paramsAmount === null) return centsToAmountText(stops[0].requestCents)
        const cents = amountToCents(paramsAmount)
        return cents ? centsToAmountText(cents) : ''
    })
    // `exchangeRate` is units of `currency` per dollar.
    const { exchangeRate: liveRate } = useExchangeRate({
        sourceCurrency: 'USD',
        destinationCurrency: currency,
        enabled: currency !== 'USD',
    })
    // The last good rate for this currency outlives a failed refetch. The
    // amount field builds its two sides from the rate once; if the dollar side
    // vanished while the requester was typing in it, the field read a side that
    // no longer existed and threw on the next keystroke. The API prices the
    // request itself, so a rate a few minutes old only ages the estimate.
    const lastRate = useRef<{ currency: string; rate: number }>({ currency, rate: 0 })
    if (liveRate > 0) lastRate.current = { currency, rate: liveRate }
    const exchangeRate = liveRate > 0 ? liveRate : lastRate.current.currency === currency ? lastRate.current.rate : 0
    // The dollar side of the request. Peanut settles in dollars, so the pay
    // link, the wallet and the share label all read this one. For a non-USD
    // request it is an estimate until the API answers with its own figure.
    const tokenValue = useMemo(
        () => (currency === 'USD' ? requestAmount : usdEquivalent(requestAmount, exchangeRate)),
        [currency, requestAmount, exchangeRate]
    )
    const [attachmentOptions, setAttachmentOptions] = useState<IAttachmentOptions>({
        message: merchantComment || '',
        fileUrl: '',
        rawFile: undefined,
    })
    const [errorState, setErrorState] = useState<{
        showError: boolean
        errorMessage: string
    }>({ showError: false, errorMessage: '' })
    const [generatedLink, setGeneratedLink] = useState<string | null>(null)
    const [requestId, setRequestId] = useState<string | null>(null)
    const [isCreatingLink, setIsCreatingLink] = useState(false)
    const [isUpdatingRequest, setIsUpdatingRequest] = useState(false)
    // The opt-in starts on wherever the toggle is offered, whoever may pay the
    // account (hugo, QA 2026-09-24): a corridor that limits payers says so on
    // the toggle and on the payer's screen instead. With no payable account the
    // toggle is hidden and the default stays off. The user can still change
    // it; create is the only place it is read, so it stays local state rather
    // than url state — a shared link must not carry the requester's choice.
    const depositAccountsEnabled = useDepositAccountsEnabled()
    const { accounts: depositAccounts, gates: depositGates } = useDepositAccounts({ enabled: depositAccountsEnabled })
    // Only an account the payer could actually be given counts — the same
    // canShare test the toggle uses. Without the gate the default turned
    // bank-payment ON for a blocked or detail-less account whose toggle is
    // hidden, so the request shipped bankInstructionsShared with no way to unset it.
    const hasPayableAccount = useMemo(() => {
        if (!depositAccountsEnabled) return false
        const corridor = firstPayableCorridor(depositAccounts)
        const account = corridor ? depositAccounts[corridor] : undefined
        const gate = corridor ? depositGates[corridor] : undefined
        return !!account && !!gate && canShare(account, gate)
    }, [depositAccountsEnabled, depositAccounts, depositGates])
    const [bankInstructionsShared, setBankInstructionsShared] = useState(false)
    // Once the user sets the toggle, the derived default stops overriding it.
    const bankInstructionsTouchedRef = useRef(false)
    useEffect(() => {
        if (bankInstructionsTouchedRef.current || requestId) return
        setBankInstructionsShared(hasPayableAccount)
    }, [hasPayableAccount, requestId])
    const handleBankInstructionsSharedChange = useCallback((value: boolean) => {
        bankInstructionsTouchedRef.current = true
        setBankInstructionsShared(value)
    }, [])

    // Debounced attachment options to prevent rapid API calls during typing
    const debouncedAttachmentOptions = useDebounce(attachmentOptions, 500)

    // Track the last saved state to determine if updates are needed
    const lastSavedAttachmentRef = useRef<IAttachmentOptions>({
        message: '',
        fileUrl: '',
        rawFile: undefined,
    })

    // Refs for cleanup
    const createLinkAbortRef = useRef<AbortController | null>(null)
    const submissionKey = useSubmissionKey()

    // Harness-only: when the playwright session sets the passkey-bypass flag,
    // fall back to the user's peanut-wallet identifier (seeded by the harness)
    // so Create doesn't block on wagmi connection state. HARNESS_ENABLED is
    // inlined at build time, so in prod builds the bypass is always false.
    const harnessFallbackAddress = useMemo(() => {
        if (!harnessPasskeyBypass()) return ''
        const peanutAccount = user?.accounts?.find((a) => a.type === 'peanut-wallet')
        return peanutAccount?.identifier || ''
    }, [user?.accounts])

    const recipientAddress = useMemo(() => {
        if (isConnected && address) return address
        return harnessFallbackAddress
    }, [isConnected, address, harnessFallbackAddress])

    const _isValidRecipient = useMemo(() => {
        return (isConnected && !!address) || !!harnessFallbackAddress
    }, [isConnected, address, harnessFallbackAddress])

    const _hasAttachment = useMemo(() => {
        return !!(attachmentOptions.rawFile || attachmentOptions.message)
    }, [attachmentOptions.rawFile, attachmentOptions.message])

    const qrCodeLink = useMemo(() => {
        if (generatedLink) return generatedLink

        if (tokenValue) return payLinkUrl(`/${user?.user.username}/${tokenValue}USDC`, origin)
        return shareableUrl(`/send/${user?.user.username}`, origin)
    }, [user?.user.username, tokenValue, generatedLink, origin])

    // What a failed create says. A request asked in a fiat currency fails in
    // ways a dollar request cannot, and "failed to create link" tells the
    // requester nothing they can act on.
    const createErrorMessage = useCallback(
        (error: unknown) => {
            if (currency === 'USD') return t('errors.createFailed')
            const code = wireErrorCode(error)
            if (code === 'FX_UNAVAILABLE' || code === 'UNSUPPORTED_REQUEST_CURRENCY') {
                return t('errors.rateUnavailable', { currency })
            }
            if (code === 'INVALID_REQUESTED_AMOUNT') return t('errors.invalidRequestedAmount', { currency })
            if (apiErrorStatus(error) === 400 && !code) return t('errors.currencyNotAvailable', { currency })
            return t('errors.createFailed')
        },
        [currency, t]
    )

    const createRequestLink = useCallback(
        async (attachmentOptions: IAttachmentOptions) => {
            if (!recipientAddress) {
                setErrorState({
                    showError: true,
                    errorMessage: t('errors.enterRecipient'),
                })
                return null
            }
            // A request asked in a fiat currency always goes out with its dollar
            // estimate. With no rate yet there is none, and an API deployed
            // before `requestedAmount` would create an OPEN-amount request from
            // what is left of the body.
            const isDenominated = currency !== 'USD' && parseFloat(requestAmount) > 0
            if (isDenominated && !tokenValue) {
                setErrorState({ showError: true, errorMessage: t('errors.rateUnavailable', { currency }) })
                return null
            }
            // Cleanup previous request
            if (createLinkAbortRef.current) {
                createLinkAbortRef.current.abort()
            }
            createLinkAbortRef.current = new AbortController()

            setIsCreatingLink(true)
            setLoadingState('Creating link')
            setErrorState({ showError: false, errorMessage: '' })

            try {
                // A request is always for Peanut wallet USDC on Arbitrum, never the
                // token another screen left in the shared selector: requests are
                // paid in USDC or USDT only (TASK-23850).
                const requestData = {
                    chainId: PEANUT_WALLET_CHAIN.id.toString(),
                    // For a non-USD request this is the client's estimate. The
                    // API ignores it and prices `requestedAmount` itself.
                    // Zero (the slider's left end) is an open request, as the
                    // created screen says.
                    tokenAmount: Number(tokenValue) > 0 ? tokenValue : undefined,
                    recipientAddress,
                    tokenAddress: PEANUT_WALLET_TOKEN,
                    tokenDecimals: PEANUT_WALLET_TOKEN_DECIMALS.toString(),
                    tokenType: peanutInterfaces.EPeanutLinkType.erc20.valueOf().toString(),
                    tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
                    reference: attachmentOptions.message || undefined,
                    attachment: attachmentOptions.rawFile || undefined,
                    mimeType: attachmentOptions.rawFile?.type || undefined,
                    filename: attachmentOptions.rawFile?.name || undefined,
                    bankInstructionsShared,
                    // Sent for a non-USD amount alone, so a USD request is the
                    // same body an API without the field accepts.
                    ...(isDenominated ? { requestedAmount: { amount: toApiAmount(requestAmount), currency } } : {}),
                }

                // POST new request. A re-tap of the same unchanged form reuses
                // the key, so the API answers with the request it already made.
                // A non-USD request's dollar estimate moves with every rate
                // refresh and the API ignores it, so it is not part of the form.
                const { tokenAmount: _dollarEstimate, ...withoutEstimate } = requestData
                const requestDetails = await requestsApi.create({
                    ...requestData,
                    idempotencyKey: submissionKey(isDenominated ? withoutEstimate : requestData),
                })

                // An API deployed before `requestedAmount` does not refuse the
                // field: the body schema strips it, and the request is created
                // in dollars for the client's estimate. The answer then carries
                // no `requestedAmount`. Sharing it as "100 EUR" would be false,
                // so it is closed and the create reads as failed. The close is
                // best effort: a request nobody was handed is harmless.
                if (isDenominated && !requestDetails.requestedAmount) {
                    await requestsApi.close(requestDetails.uuid).catch((error) => Sentry.captureException(error))
                    const errorMessage = t('errors.currencyNotAvailable', { currency })
                    setErrorState({ showError: true, errorMessage })
                    toast.error(errorMessage)
                    return null
                }
                setRequestId(requestDetails.uuid)

                const link = getRequestLink({
                    ...requestDetails,
                })

                // Update the last saved state
                lastSavedAttachmentRef.current = { ...attachmentOptions }

                queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
                return link
            } catch (error) {
                if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
                    return null
                }
                const errorMessage = createErrorMessage(error)
                setErrorState({ showError: true, errorMessage })
                console.error('Failed to create link:', error)
                Sentry.captureException(error)
                toast.error(errorMessage)
                return null
            } finally {
                setLoadingState('Idle')
                setIsCreatingLink(false)
            }
        },
        [
            recipientAddress,
            tokenValue,
            requestAmount,
            currency,
            bankInstructionsShared,
            createErrorMessage,
            submissionKey,
            toast,
            queryClient,
            setLoadingState,
            t,
        ]
    )

    const updateRequestLink = useCallback(
        async (attachmentOptions: IAttachmentOptions) => {
            if (!requestId) return null

            setIsUpdatingRequest(true)
            setLoadingState('Requesting')
            setErrorState({ showError: false, errorMessage: '' })

            try {
                const requestData = {
                    // an empty comment is sent as one: leaving it out keeps the old comment on the request
                    reference: attachmentOptions.message ?? '',
                    attachment: attachmentOptions.rawFile || undefined,
                    mimeType: attachmentOptions.rawFile?.type || undefined,
                    filename: attachmentOptions.rawFile?.name || undefined,
                }

                // PATCH existing request
                await requestsApi.update(requestId, requestData)

                // Update the last saved state
                lastSavedAttachmentRef.current = { ...attachmentOptions }

                toast.success(t('requestUpdatedToast'))
                queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
                return generatedLink
            } catch (error) {
                setErrorState({
                    showError: true,
                    errorMessage: t('errors.updateFailed'),
                })
                console.error('Failed to update request:', error)
                Sentry.captureException(error)
                toast.error(t('errors.updateFailed'))
                return null
            } finally {
                setLoadingState('Idle')
                setIsUpdatingRequest(false)
            }
        },
        [requestId, generatedLink, toast, queryClient, setLoadingState, t]
    )

    const hasUnsavedChanges = useMemo(() => {
        if (!requestId) return false

        const lastSaved = lastSavedAttachmentRef.current
        return (
            lastSaved.message !== debouncedAttachmentOptions.message ||
            lastSaved.rawFile !== debouncedAttachmentOptions.rawFile
        )
    }, [requestId, debouncedAttachmentOptions.message, debouncedAttachmentOptions.rawFile])

    // Handle debounced attachment changes
    const handleDebouncedChange = useCallback(async () => {
        if (isCreatingLink || isUpdatingRequest) return
        // the field moved on: saving the older text would put back a comment the requester just deleted
        if (
            debouncedAttachmentOptions.message !== attachmentOptions.message ||
            debouncedAttachmentOptions.rawFile !== attachmentOptions.rawFile
        )
            return

        if (requestId) {
            // Check for unsaved changes inline to avoid dependency issues
            const lastSaved = lastSavedAttachmentRef.current
            const hasChanges =
                lastSaved.message !== debouncedAttachmentOptions.message ||
                lastSaved.rawFile !== debouncedAttachmentOptions.rawFile

            if (hasChanges) {
                await updateRequestLink(debouncedAttachmentOptions)
            }
        }
    }, [
        attachmentOptions.message,
        attachmentOptions.rawFile,
        debouncedAttachmentOptions,
        requestId,
        isCreatingLink,
        isUpdatingRequest,
        updateRequestLink,
    ])

    useEffect(() => {
        handleDebouncedChange()
    }, [handleDebouncedChange])

    const handleRequestAmountChange = useCallback(
        (value: string | undefined) => {
            // The amount is part of what the request was created with. Once it
            // exists the field is disabled, and every change that still arrives
            // is the input talking to itself: a currency swap, "100.50"
            // re-rendered as "100.5", a new FX rate. Treating those as edits
            // dropped the created request off the screen, and the Create button
            // that came back made a duplicate.
            // The same goes while the create is in flight: the screen that
            // follows shows this amount, not the one the API was sent.
            if (requestId || isCreatingLink) return
            const next = value || ''
            // only a change: the field reports its opening amount too
            if (stops.length && next !== requestAmount) void setQuery({ amount: next || null })
            setRequestAmount(next)
        },
        [requestId, isCreatingLink, stops, requestAmount, setQuery]
    )

    // Everything the split shows is read off the amount, so the count can
    // never name a split the amount is not.
    const split = useMemo(() => {
        if (!billCents || !stops.length) return null
        const amountCents = amountToCents(requestAmount) ?? 0
        const people = stops.find((stop) => stop.requestCents === amountCents)?.people ?? null
        return {
            billCents,
            stops,
            amountCents,
            people,
            shareCents: people && splitShareCents(billCents, people),
        }
    }, [billCents, stops, requestAmount])

    // Both sides of the amount field, for a requester who swapped it to type
    // dollars — see `requestAmountFromInput`.
    const handleAmountInputChange = useCallback(
        (sides: AmountInputSides) => handleRequestAmountChange(requestAmountFromInput(sides, currency, exchangeRate)),
        [handleRequestAmountChange, currency, exchangeRate]
    )

    const handleCurrencyChange = useCallback(
        (value: string) => {
            const next = toSupportedExchangeCurrency(value)
            // The currency is part of what the request is created with, like
            // the amount: it cannot change once the create is under way.
            if (!next || requestId || isCreatingLink) return
            setErrorState({ showError: false, errorMessage: '' })
            if (next === currency) return
            // The bill and every amount set against it are dollars, so they end
            // with them. Any other amount keeps its number, cut to the decimals
            // the new currency has.
            setRequestAmount((amount) => (bill ? '' : toMinorUnitAmount(amount, next)))
            void setQuery({ currency: next === 'USD' ? null : next, ...(bill && { bill: null, amount: null }) })
        },
        [requestId, isCreatingLink, currency, bill, setQuery]
    )

    // The requester's own account currencies lead the picker: a request in the
    // currency of an account they hold is the one a payer can pay exactly.
    const accountCurrencies = useMemo(
        () => [
            ...new Set(
                Object.values(depositAccounts)
                    .filter((account) => account?.status === 'active')
                    .map((account) => account!.currency.toUpperCase())
            ),
        ],
        [depositAccounts]
    )

    const handleAttachmentOptionsChange = useCallback((options: IAttachmentOptions) => {
        setAttachmentOptions(options)
        setErrorState({ showError: false, errorMessage: '' })
    }, [])

    const handleTokenAmountSubmit = useCallback(async () => {
        if (!tokenValue || parseFloat(tokenValue) <= 0) return
        if (isCreatingLink || isUpdatingRequest) return // Prevent duplicate calls

        if (hasUnsavedChanges) {
            // PATCH: Update existing request
            await updateRequestLink(debouncedAttachmentOptions)
        }
    }, [
        tokenValue,
        debouncedAttachmentOptions,
        hasUnsavedChanges,
        updateRequestLink,
        isCreatingLink,
        isUpdatingRequest,
    ])

    const generateLink = useCallback(async () => {
        if (generatedLink) return generatedLink
        if (isCreatingLink || isUpdatingRequest) return '' // Prevent duplicate operations

        // reserved before the await: WebKit rejects a clipboard write once the
        // click's user activation is spent, and creating the request spends it
        const pendingCopy = beginClipboardCopy()

        // Create new request when share button is clicked
        const createdLink = await createRequestLink(attachmentOptions)
        if (!createdLink) {
            pendingCopy.cancel()
            return ''
        }
        // One request asks for every friend's share, so the link tells each payer what one share is.
        // With a single friend the share is the whole request.
        const link =
            split?.people && split.people > 2 && split.shareCents
                ? `${createdLink}&share=${centsToAmountText(split.shareCents)}`
                : createdLink

        setGeneratedLink(link)
        const copied = await pendingCopy.resolve(link)
        toast.success(copied ? t('linkCreatedAndCopiedToast') : t('linkCreatedToast'))
        void offerPushPrompt(PUSH_PROMPT_TRIGGERS.REQUEST_CREATED)
        return link
    }, [generatedLink, attachmentOptions, createRequestLink, isCreatingLink, isUpdatingRequest, split, toast, t])

    // Set wallet defaults when connected
    useMemo(() => {
        if (isConnected && address) {
            setSelectedChainID(PEANUT_WALLET_CHAIN.id.toString())
            setSelectedTokenAddress(PEANUT_WALLET_TOKEN)
        }
    }, [isConnected, address, setSelectedChainID, setSelectedTokenAddress])

    return {
        tokenValue,
        requestAmount,
        currency,
        accountCurrencies,
        exchangeRate,
        attachmentOptions,
        errorState,
        generatedLink,
        requestId,
        isCreatingLink,
        isUpdatingRequest,
        qrCodeLink,
        bankInstructionsShared,
        split,
        setBankInstructionsShared: handleBankInstructionsSharedChange,
        handleRequestAmountChange,
        handleAmountInputChange,
        handleCurrencyChange,
        handleAttachmentOptionsChange,
        handleTokenAmountSubmit,
        generateLink,
    }
}
