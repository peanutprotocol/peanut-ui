'use client'

/**
 * context provider for request pot flow
 *
 * request pots are group payment requests where multiple people can contribute.
 * this context manages all state for the contribution flow:
 * - amount being contributed
 * - request details and recipient info
 * - charge/payment results after execution
 * - derived data like total collected and contributors list
 *
 * wraps ContributePotPage and provides state to all child views
 */

import { createContext, useContext, useState, useMemo, useCallback, useEffect, useRef, type ReactNode } from 'react'
import { useQueryStates } from 'nuqs'
import { type Address, type Hash } from 'viem'
import { parseAsAmount } from '@/utils/amount-param'
import {
    type TRequestResponse,
    type TRequestChargeResponse,
    type PaymentCreationResponse,
} from '@/services/services.types'
import { collectedTotal, usdRemainingOf } from './collected'
import { contributedAmount } from '@/utils/request-pot.utils'
import { personFrom } from '@/lib/person/person'
import { usePerson } from '@/lib/person/usePerson'
import type { Person } from '@/lib/person/person.types'
import { useRequestPot } from './useRequestPot'

// view states for contribute pot flow
export type ContributePotFlowView = 'INITIAL' | 'STATUS' | 'EXTERNAL_WALLET'

// recipient info derived from request
export interface PotRecipient {
    username: string
    address: Address
    userId?: string
    fullName?: string
    /** The requester's profile flag, the one the contacts list shows (TASK-21376). */
    isVerified: boolean
    /** The requester (TASK-23756); null when the request names no Peanut user. */
    person: Person | null
}

// contributor info from charges
export interface PotContributor {
    uuid: string
    username?: string
    address?: string
    /** The Peanut contributor (TASK-23756); null for a raw-address contributor. */
    person: Person | null
    /** What the contributor paid, which can be less than their charge asked. */
    amount: string
    createdAt: string
}

// attachment state
interface ContributePotAttachment {
    message?: string
    file?: File
    fileUrl?: string
}

// error state
interface ContributePotError {
    showError: boolean
    errorMessage: string
}

// context value type
interface ContributePotFlowContextValue {
    // view state
    currentView: ContributePotFlowView
    setCurrentView: (view: ContributePotFlowView) => void

    // request data (fetched from api)
    request: TRequestResponse | null
    /** Read the request and what it still needs again, together. */
    refetchRequestPot: () => Promise<void>

    // derived recipient
    recipient: PotRecipient | null

    // amount state
    amount: string
    setAmount: (amount: string) => void
    /** The suggestion the amount field last offered, as it shows it ("58.51"). */
    lastSuggestedAmount: string
    /** One friend's part of a split bill, from the link; '' on any other request. */
    shareAmount: string
    setLastSuggestedAmount: (amount: string) => void
    usdAmount: string
    setUsdAmount: (amount: string) => void

    // attachment state
    attachment: ContributePotAttachment
    setAttachment: (attachment: ContributePotAttachment) => void

    // charge and payment results
    charge: TRequestChargeResponse | null
    setCharge: (charge: TRequestChargeResponse | null) => void
    payment: PaymentCreationResponse | null
    setPayment: (payment: PaymentCreationResponse | null) => void
    txHash: Hash | null
    setTxHash: (hash: Hash | null) => void
    isPaymentStatusUnknown: boolean
    setIsPaymentStatusUnknown: (unknown: boolean) => void
    isExternalWalletPayment: boolean
    setIsExternalWalletPayment: (isExternalWalletPayment: boolean) => void

    // ui state
    error: ContributePotError
    setError: (error: ContributePotError) => void
    isLoading: boolean
    setIsLoading: (loading: boolean) => void
    isSuccess: boolean
    setIsSuccess: (success: boolean) => void

    // derived data
    totalAmount: number
    totalCollected: number
    contributors: PotContributor[]

    // actions
    resetContributePotFlow: () => void
}

const ContributePotFlowContext = createContext<ContributePotFlowContextValue | null>(null)

interface ContributePotFlowProviderProps {
    children: ReactNode
    initialRequest: TRequestResponse
}

export function ContributePotFlowProvider({ children, initialRequest }: ContributePotFlowProviderProps) {
    // view state
    const [currentView, setCurrentView] = useState<ContributePotFlowView>('INITIAL')

    // request data: one source for the contributors and the remainder
    const { request, payAmounts, refetch: refetchRequestPot } = useRequestPot(initialRequest)

    // Back on the amount screen (from the deposit address or a finished
    // payment), the request may have changed meanwhile: read it again, with
    // the remainder, before the next suggestion is made.
    const previousView = useRef(currentView)
    useEffect(() => {
        if (currentView === 'INITIAL' && previousView.current !== 'INITIAL') void refetchRequestPot()
        previousView.current = currentView
    }, [currentView, refetchRequestPot])

    // the amount rides in the URL, so a bank page or /verify opened to add money comes back to this pot
    // with it (TASK-25467). Never the message: it is free text. `usdAmount` stays in memory, so the
    // receipt keeps it after a finished contribution clears the URL.
    // Add money carries the last suggestion out and back as `?suggested=` (the view's `urlState`): this
    // provider remounts on return, and an amount that was only the suggestion must still read as one, so
    // the field takes the fresh remainder instead of a stale figure. Read once, at mount; memory owns it after.
    // `share` is one friend's part of a split bill, put in the link by the requester's screen
    const [{ amount: urlAmount, suggested: urlSuggested, share: urlShare }, setQuery] = useQueryStates({
        amount: parseAsAmount,
        suggested: parseAsAmount,
        share: parseAsAmount,
    })
    const amount = urlAmount ?? ''
    // No write that changes nothing: the field reports the URL's own amount back, and a write while the router
    // leaves for an Add money page reaches that page's amount (Release 171 QA, useBridgeBankFlow).
    const setAmount = useCallback(
        (value: string) =>
            void setQuery((current) => {
                const next = value || null
                // a new amount also drops `suggested`, which only carried the last trip's provenance: a refresh
                // must not read a later amount as that old suggestion
                return current.amount === next ? {} : { amount: next, suggested: null }
            }),
        [setQuery]
    )
    const [lastSuggestedAmount, setLastSuggestedAmount] = useState<string>(() => urlSuggested ?? '')
    const [usdAmount, setUsdAmount] = useState<string>(amount)

    // attachment state
    const [attachment, setAttachment] = useState<ContributePotAttachment>({})

    // charge and payment results
    const [charge, setCharge] = useState<TRequestChargeResponse | null>(null)
    const [payment, setPayment] = useState<PaymentCreationResponse | null>(null)
    const [txHash, setTxHash] = useState<Hash | null>(null)
    const [isPaymentStatusUnknown, setIsPaymentStatusUnknown] = useState(false)
    const [isExternalWalletPayment, setIsExternalWalletPayment] = useState(false)

    // ui state
    const [error, setError] = useState<ContributePotError>({ showError: false, errorMessage: '' })
    const [isLoading, setIsLoading] = useState(false)
    const [isSuccess, setIsSuccess] = useState(false)

    // the request names the requester without their verified flag; their profile carries it
    const { profile: requesterProfile } = usePerson(request?.recipientAccount?.user?.username)

    // derive recipient from request
    const recipient = useMemo<PotRecipient | null>(() => {
        if (!request?.recipientAccount) return null
        return {
            username: request.recipientAccount.user?.username || request.recipientAccount.identifier,
            address: request.recipientAddress as Address,
            userId: request.recipientAccount.userId,
            isVerified: !!requesterProfile?.isVerified,
            person: personFrom(request.recipientAccount.user),
        }
    }, [request, requesterProfile])

    // derive total amount and collected
    const totalAmount = useMemo(() => {
        return request?.tokenAmount ? parseFloat(request.tokenAmount) : 0
    }, [request?.tokenAmount])

    /**
     * charges and bank deposits together — see `collectedTotal`.
     *
     * The payer's read of a request carries no `receivedAmount`, so what a bank
     * transfer paid is counted from what the request still needs. Without it
     * the payer read "$0 contributed" on a request somebody had already paid by
     * bank — the requester saw the right figure, and only the requester.
     */
    const totalCollected = useMemo(() => collectedTotal(request, usdRemainingOf(payAmounts)), [request, payAmounts])

    // derive contributors from charges
    const contributors = useMemo<PotContributor[]>(() => {
        if (!request?.charges) return []
        return request.charges
            .filter((c) => c.fulfillmentPayment?.status === 'SUCCESSFUL')
            .map((c) => ({
                uuid: c.uuid,
                username: c.fulfillmentPayment?.payerAccount?.user?.username,
                address: c.fulfillmentPayment?.payerAddress ?? undefined,
                person: personFrom(c.fulfillmentPayment?.payerAccount?.user),
                amount: contributedAmount(c),
                createdAt: c.createdAt,
            }))
    }, [request?.charges])

    // reset flow
    const resetContributePotFlow = useCallback(() => {
        setCurrentView('INITIAL')
        setAmount('')
        setLastSuggestedAmount('')
        setUsdAmount('')
        setAttachment({})
        setCharge(null)
        setPayment(null)
        setTxHash(null)
        setError({ showError: false, errorMessage: '' })
        setIsLoading(false)
        setIsSuccess(false)
        setIsPaymentStatusUnknown(false)
        setIsExternalWalletPayment(false)
    }, [setAmount])

    const value = useMemo<ContributePotFlowContextValue>(
        () => ({
            currentView,
            setCurrentView,
            request,
            refetchRequestPot,
            recipient,
            amount,
            setAmount,
            lastSuggestedAmount,
            shareAmount: urlShare ?? '',
            setLastSuggestedAmount,
            usdAmount,
            setUsdAmount,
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
        }),
        [
            currentView,
            request,
            refetchRequestPot,
            recipient,
            amount,
            setAmount,
            lastSuggestedAmount,
            urlShare,
            usdAmount,
            attachment,
            charge,
            payment,
            txHash,
            error,
            isLoading,
            isSuccess,
            totalAmount,
            totalCollected,
            contributors,
            resetContributePotFlow,
            isPaymentStatusUnknown,
            isExternalWalletPayment,
            setIsExternalWalletPayment,
        ]
    )

    return <ContributePotFlowContext.Provider value={value}>{children}</ContributePotFlowContext.Provider>
}

export function useContributePotFlowContext() {
    const context = useContext(ContributePotFlowContext)
    if (!context) {
        throw new Error('useContributePotFlowContext must be used within ContributePotFlowProvider')
    }
    return context
}

// re-export types for convenience
export type { ContributePotAttachment, ContributePotError }
