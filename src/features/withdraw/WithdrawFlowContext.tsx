'use client'

import { type Account } from '@/interfaces/interfaces'
import { type TRequestChargeResponse, type PaymentCreationResponse } from '@/services/services.types'
import type { RecipientState } from '@/components/Global/GeneralRecipientInput/types'
import { useQueryState } from 'nuqs'
import React, { createContext, type ReactNode, useContext, useEffect, useMemo, useState, useCallback } from 'react'
import { clearRepeatDraft, peekRepeatDraft } from '@/features/payments/shared/repeat-draft'
import type { WithdrawData, WithdrawMethod } from './types'
import type { FlowErrorState } from '@/interfaces/interfaces'
import type { WithdrawAddressFamily } from '@/lib/validation/addressFamily'
import {
    ADD_MONEY_RETURN_PARAM,
    forgetWithdrawAddMoneyReturn,
    readWithdrawAddMoneyReturn,
    type WithdrawAddMoneyReturn,
} from './add-money-return'

/**
 * The recipient came from a scanned QR code, so the crypto flow opens on the
 * pay screen (address shown, amount and pickers on one screen) instead of the
 * destination form. The family is the scanned address's, which the pickers
 * keep to: an EVM address is never offered Solana.
 */
export interface ScannedRecipient {
    addressFamily: WithdrawAddressFamily
    /**
     * The network the scan named (a payment request's chain, or the chain a
     * Solana or Tron address belongs to). The withdrawal goes there or not at
     * all. Absent for an EVM address that names no network.
     */
    chainId?: string
    /** The exact contract a payment request asks to be paid in. Absent when it named no asset. */
    tokenAddress?: string
}

/**
 * Withdraw flow memory that cannot live in the URL: the selected method and
 * account objects, provider responses (charge, payment), and transient
 * submission state. Mounted at the /withdraw layout — NOT app-global — so it
 * dies when the user leaves the flow. URL state (step, amount, showAll) lives
 * in nuqs params next to it; see TASK-21816.
 *
 * The old app-global mount was the root cause of the stale-method hijack class
 * (TASK-21203 / TASK-20806): abandoned withdraw state survived into the next
 * send/withdraw entry and every consumer compensated with hand-written resets.
 * Scoped here, a fresh entry IS the reset, and those compensations are gone.
 */
interface WithdrawFlowContextType {
    /**
     * The user filled the amount by tapping their balance and has not edited it
     * since, so they asked for "everything" rather than for the rounded number
     * on screen. The URL amount stays at the 2 decimals they saw; the crypto
     * path reads this to settle the sub-cent remainder too (TASK-21899).
     */
    isMaxWithdrawal: boolean
    setIsMaxWithdrawal: (isMax: boolean) => void
    withdrawData: WithdrawData | null
    setWithdrawData: (data: WithdrawData | null) => void
    showCompatibilityModal: boolean
    setShowCompatibilityModal: (show: boolean) => void
    isPreparingReview: boolean
    setIsPreparingReview: (isPreparing: boolean) => void
    paymentError: string | null
    setPaymentError: (error: string | null) => void
    isValidRecipient: boolean
    setIsValidRecipient: (isValid: boolean) => void
    inputChanging: boolean
    setInputChanging: (isChanging: boolean) => void
    recipient: RecipientState
    setRecipient: (recipient: RecipientState) => void
    /**
     * The destination arrived without a network the user chose: a scanned EVM
     * address names none, and an auto-corrected one was moved. The recipient
     * step asks for a network pick before it continues. Flow state, not view
     * state, because a scan is consumed before that step mounts.
     */
    networkUnconfirmed: boolean
    setNetworkUnconfirmed: (unconfirmed: boolean) => void
    /** Set by the flow when it consumes a scan; null for a typed or address-book recipient. */
    scannedRecipient: ScannedRecipient | null
    setScannedRecipient: (scanned: ScannedRecipient | null) => void
    error: FlowErrorState
    setError: (error: FlowErrorState) => void
    selectedBankAccount: Account | null
    setSelectedBankAccount: (account: Account | null) => void
    /**
     * The saved account a payout was refused for. Typing it again must reach
     * the API, which can repair it, and not pick the same saved account
     * (TASK-22271). Its currency is the one the amount was typed in.
     */
    refusedBankAccount: Account | null
    setRefusedBankAccount: (account: Account | null) => void
    selectedMethod: WithdrawMethod | null
    setSelectedMethod: (method: WithdrawMethod | null) => void
    chargeDetails: TRequestChargeResponse | null
    setChargeDetails: (charge: TRequestChargeResponse | null) => void
    transactionHash: string | null
    setTransactionHash: (hash: string | null) => void
    paymentDetails: PaymentCreationResponse | null
    setPaymentDetails: (payment: PaymentCreationResponse | null) => void
    resetWithdrawFlow: () => void
    /** What "Add $X" kept when it left /withdraw, read once on the way back (TASK-25467); null otherwise. */
    addMoneyReturn: WithdrawAddMoneyReturn | null
}

const WithdrawFlowContext = createContext<WithdrawFlowContextType | undefined>(undefined)

export const WithdrawFlowProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [isMaxWithdrawal, setIsMaxWithdrawal] = useState<boolean>(false)
    const [withdrawData, setWithdrawData] = useState<WithdrawData | null>(null)
    const [showCompatibilityModal, setShowCompatibilityModal] = useState<boolean>(false)
    const [isPreparingReview, setIsPreparingReview] = useState<boolean>(false)
    const [paymentError, setPaymentError] = useState<string | null>(null)
    // back from a bank page or /verify opened by "Add $X": the step's memory, seeded before the first
    // render so the step guards keep the user on it
    // The router's query, not window.location: after a client push back here the first render runs
    // before the browser URL changes, so window.location still names the page the user came from.
    const [returnMarker] = useQueryState(ADD_MONEY_RETURN_PARAM)
    const [addMoneyReturn] = useState(() => (returnMarker ? readWithdrawAddMoneyReturn() : null))
    useEffect(() => {
        if (addMoneyReturn) forgetWithdrawAddMoneyReturn()
    }, [addMoneyReturn])
    const [isValidRecipient, setIsValidRecipient] = useState<boolean>(!!addMoneyReturn?.recipient?.address)
    const [inputChanging, setInputChanging] = useState<boolean>(false)
    const [recipient, setRecipient] = useState<RecipientState>(addMoneyReturn?.recipient ?? { address: '', name: '' })
    const [networkUnconfirmed, setNetworkUnconfirmed] = useState<boolean>(false)
    const [scannedRecipient, setScannedRecipient] = useState<ScannedRecipient | null>(
        addMoneyReturn?.scannedRecipient ?? null
    )
    const [error, setError] = useState<FlowErrorState>({ showError: false, errorMessage: '' })
    // "Withdraw again" on a receipt (TASK-25462) opens the amount step with its
    // account picked. Seeded in the initializers, not an effect: the amount
    // step's guard reads the method on the first render and would bounce.
    const [bankDraft] = useState(() => peekRepeatDraft('bank'))
    useEffect(() => {
        if (bankDraft) clearRepeatDraft()
    }, [bankDraft])
    const [selectedBankAccount, setSelectedBankAccount] = useState<Account | null>(
        bankDraft?.account ?? addMoneyReturn?.account ?? null
    )
    const [refusedBankAccount, setRefusedBankAccount] = useState<Account | null>(null)
    const [selectedMethod, setSelectedMethod] = useState<WithdrawMethod | null>(
        bankDraft?.method ?? addMoneyReturn?.method ?? null
    )
    const [chargeDetails, setChargeDetails] = useState<TRequestChargeResponse | null>(null)
    const [transactionHash, setTransactionHash] = useState<string | null>(null)
    const [paymentDetails, setPaymentDetails] = useState<PaymentCreationResponse | null>(null)

    const resetWithdrawFlow = useCallback(() => {
        // browser-back with the compatibility modal open leaves it armed for the
        // next /withdraw/crypto entry — reset must close it like everything else
        setShowCompatibilityModal(false)
        setWithdrawData(null)
        setSelectedBankAccount(null)
        setRefusedBankAccount(null)
        setRecipient({ address: '', name: '' })
        setNetworkUnconfirmed(false)
        setScannedRecipient(null)
        setError({ showError: false, errorMessage: '' })
        setPaymentError(null)
        setSelectedMethod(null)
        setChargeDetails(null)
        setTransactionHash(null)
        setPaymentDetails(null)
        setIsMaxWithdrawal(false)
    }, [])

    const value = useMemo(
        () => ({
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
            isValidRecipient,
            setIsValidRecipient,
            inputChanging,
            setInputChanging,
            recipient,
            setRecipient,
            networkUnconfirmed,
            setNetworkUnconfirmed,
            scannedRecipient,
            setScannedRecipient,
            error,
            setError,
            selectedBankAccount,
            setSelectedBankAccount,
            refusedBankAccount,
            setRefusedBankAccount,
            selectedMethod,
            setSelectedMethod,
            chargeDetails,
            setChargeDetails,
            transactionHash,
            setTransactionHash,
            paymentDetails,
            setPaymentDetails,
            resetWithdrawFlow,
            addMoneyReturn,
        }),
        [
            isMaxWithdrawal,
            withdrawData,
            showCompatibilityModal,
            isPreparingReview,
            paymentError,
            isValidRecipient,
            inputChanging,
            recipient,
            networkUnconfirmed,
            scannedRecipient,
            error,
            selectedBankAccount,
            refusedBankAccount,
            selectedMethod,
            chargeDetails,
            transactionHash,
            paymentDetails,
            resetWithdrawFlow,
            addMoneyReturn,
        ]
    )

    return <WithdrawFlowContext.Provider value={value}>{children}</WithdrawFlowContext.Provider>
}

export const useWithdrawFlow = (): WithdrawFlowContextType => {
    const context = useContext(WithdrawFlowContext)
    if (context === undefined) {
        throw new Error('useWithdrawFlow must be used within a WithdrawFlowProvider')
    }
    return context
}

/**
 * For components that serve the withdraw flow AND other flows (the dual-flow
 * AddWithdraw components render under /add-money too, where no provider is
 * mounted). Returns null outside the provider — callers must flow-guard their
 * writes.
 */
export const useOptionalWithdrawFlow = (): WithdrawFlowContextType | null => {
    return useContext(WithdrawFlowContext) ?? null
}
