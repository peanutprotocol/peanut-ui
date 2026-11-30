'use client'

/**
 * context provider for semantic request flow state
 *
 * handles payments via semantic urls like:
 * - /username (peanut user)
 * - /0x1234... (address)
 * - /vitalik.eth (ens)
 * - /username/10/usdc/arbitrum (with amount/token/chain)
 *
 * supports cross-chain payments - user pays in usdc on arbitrum,
 * recipient can receive on different chain/token
 *
 * note: token/chain selection uses tokenSelectorContext
 */

import { createContext, useContext, useEffect, useState, useMemo, useCallback, type ReactNode } from 'react'
import { useQueryStates } from 'nuqs'
import { parseAsAmount } from '@/utils/amount-param'
import { type Address, type Hash } from 'viem'
import { type TRequestChargeResponse, type PaymentCreationResponse } from '@/services/services.types'
import { type ParsedURL, type RecipientPerson } from '@/lib/url-parser/types/payment'
import { areEvmAddressesEqual } from '@/utils/general.utils'

// view states for semantic request flow
export type SemanticRequestFlowView = 'INITIAL' | 'CONFIRM' | 'STATUS' | 'RECEIPT' | 'EXTERNAL_WALLET'

// recipient info from parsed url
export type SemanticRequestRecipient = RecipientPerson & {
    identifier: string
    resolvedAddress: Address
}

// attachment state
interface SemanticRequestAttachment {
    message?: string
    file?: File
    fileUrl?: string
}

// error state
interface SemanticRequestError {
    showError: boolean
    errorMessage: string
}

// context value type
interface SemanticRequestFlowContextValue {
    // view state
    currentView: SemanticRequestFlowView
    setCurrentView: (view: SemanticRequestFlowView) => void

    // parsed url data
    parsedUrl: ParsedURL | null
    setParsedUrl: (data: ParsedURL | null) => void

    // recipient (from parsed url)
    recipient: SemanticRequestRecipient | null

    // charge id from url (for direct confirm view access)
    chargeIdFromUrl: string | undefined

    // amount state (can be preset from url or entered)
    amount: string
    setAmount: (amount: string) => void
    usdAmount: string
    setUsdAmount: (amount: string) => void
    isAmountFromUrl: boolean
    isTokenFromUrl: boolean
    isChainFromUrl: boolean

    // attachment state
    attachment: SemanticRequestAttachment
    setAttachment: (attachment: SemanticRequestAttachment) => void

    // charge and payment results
    charge: TRequestChargeResponse | null
    setCharge: (charge: TRequestChargeResponse | null) => void
    payment: PaymentCreationResponse | null
    setPayment: (payment: PaymentCreationResponse | null) => void
    txHash: Hash | null
    setTxHash: (hash: Hash | null) => void

    // ui state
    error: SemanticRequestError
    setError: (error: SemanticRequestError) => void
    isLoading: boolean
    setIsLoading: (loading: boolean) => void
    isSuccess: boolean
    setIsSuccess: (success: boolean) => void
    isPaymentStatusUnknown: boolean
    setIsPaymentStatusUnknown: (unknown: boolean) => void
    isExternalWalletPayment: boolean
    setIsExternalWalletPayment: (isExternalWalletPayment: boolean) => void

    // actions
    resetSemanticRequestFlow: () => void
}

const SemanticRequestFlowContext = createContext<SemanticRequestFlowContextValue | null>(null)

interface SemanticRequestFlowProviderProps {
    children: ReactNode
    initialParsedUrl: ParsedURL
    initialChargeId?: string
}

export function SemanticRequestFlowProvider({
    children,
    initialParsedUrl,
    initialChargeId,
}: SemanticRequestFlowProviderProps) {
    // view state - determine initial view based on chargeId and recipient type
    // for usernames with chargeId: start at INITIAL (direct request flow)
    // for address/ens with chargeId: start at CONFIRM (semantic request payment)
    const [currentView, setCurrentView] = useState<SemanticRequestFlowView>(() => {
        if (!initialChargeId) return 'INITIAL'
        const isUsernameRecipient = initialParsedUrl.recipient?.recipientType === 'USERNAME'
        return isUsernameRecipient ? 'INITIAL' : 'CONFIRM'
    })

    // store the initial charge id for fetching
    const [chargeIdFromUrl] = useState<string | undefined>(initialChargeId)

    // parsed url data
    const [parsedUrl, setParsedUrl] = useState<ParsedURL | null>(initialParsedUrl)

    // track what came from url
    const isAmountFromUrl = !!initialParsedUrl.amount
    const isTokenFromUrl = !!initialParsedUrl.token
    const isChainFromUrl = !!initialParsedUrl.chain

    // amount state — always USD: a request is paid in USDC or USDT only (TASK-23850). A typed amount
    // rides in ?amount=, so a bank page or /verify opened to add money comes back to it (TASK-25467);
    // an amount in the path is fixed and wins. `usdAmount` stays in memory for the receipt.
    const pathAmount = initialParsedUrl.amount || ''
    const [{ amount: urlAmount }, setQuery] = useQueryStates({ amount: parseAsAmount })
    const amount = isAmountFromUrl ? pathAmount : (urlAmount ?? '')
    const setAmount = useCallback((value: string) => void setQuery({ amount: value || null }), [setQuery])
    const [usdAmount, setUsdAmount] = useState<string>(amount)

    // attachment state
    const [attachment, setAttachment] = useState<SemanticRequestAttachment>({})

    // charge and payment results
    const [charge, setCharge] = useState<TRequestChargeResponse | null>(null)
    const [payment, setPayment] = useState<PaymentCreationResponse | null>(null)
    const [txHash, setTxHash] = useState<Hash | null>(null)

    // ui state
    const [error, setError] = useState<SemanticRequestError>({ showError: false, errorMessage: '' })
    const [isLoading, setIsLoading] = useState(false)
    const [isSuccess, setIsSuccess] = useState(false)
    const [isPaymentStatusUnknown, setIsPaymentStatusUnknown] = useState(false)
    const [isExternalWalletPayment, setIsExternalWalletPayment] = useState(false)

    // a refresh after a paid request must not open it filled in again
    useEffect(() => {
        if (isSuccess) setAmount('')
    }, [isSuccess, setAmount])

    // derive recipient from parsed url OR charge
    const recipient = useMemo<SemanticRequestRecipient | null>(() => {
        const urlRecipient = parsedUrl?.recipient
        const chargeAddress = charge?.requestLink?.recipientAddress
        // The charge is authoritative for the address; the URL is the only place the
        // name survives. Keep the name while it resolves to the charge's address.
        if (chargeAddress) {
            if (urlRecipient && areEvmAddressesEqual(urlRecipient.resolvedAddress, chargeAddress)) {
                return { ...urlRecipient, resolvedAddress: chargeAddress as Address }
            }
            return {
                identifier: chargeAddress,
                recipientType: 'ADDRESS',
                resolvedAddress: chargeAddress as Address,
                person: null,
            }
        }
        // Otherwise use parsed URL recipient
        if (!urlRecipient) return null
        return { ...urlRecipient, resolvedAddress: urlRecipient.resolvedAddress as Address }
    }, [parsedUrl, charge])

    // reset flow
    const resetSemanticRequestFlow = useCallback(() => {
        setCurrentView('INITIAL')
        setAmount('')
        setUsdAmount(pathAmount)
        setAttachment({})
        setCharge(null)
        setPayment(null)
        setTxHash(null)
        setError({ showError: false, errorMessage: '' })
        setIsLoading(false)
        setIsSuccess(false)
        setIsPaymentStatusUnknown(false)
        setIsExternalWalletPayment(false)
    }, [pathAmount, setAmount])

    const value = useMemo<SemanticRequestFlowContextValue>(
        () => ({
            currentView,
            setCurrentView,
            parsedUrl,
            setParsedUrl,
            recipient,
            chargeIdFromUrl,
            amount,
            setAmount,
            usdAmount,
            setUsdAmount,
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
        }),
        [
            currentView,
            parsedUrl,
            recipient,
            chargeIdFromUrl,
            amount,
            setAmount,
            usdAmount,
            isAmountFromUrl,
            isTokenFromUrl,
            isChainFromUrl,
            attachment,
            charge,
            payment,
            txHash,
            error,
            isLoading,
            isSuccess,
            resetSemanticRequestFlow,
            isPaymentStatusUnknown,
            isExternalWalletPayment,
        ]
    )

    return <SemanticRequestFlowContext.Provider value={value}>{children}</SemanticRequestFlowContext.Provider>
}

export function useSemanticRequestFlowContext() {
    const context = useContext(SemanticRequestFlowContext)
    if (!context) {
        throw new Error('useSemanticRequestFlowContext must be used within SemanticRequestFlowProvider')
    }
    return context
}
