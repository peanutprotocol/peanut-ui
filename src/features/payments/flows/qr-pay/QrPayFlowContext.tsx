'use client'

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { useQueryStates } from 'nuqs'
import { parseAsAmount } from '@/utils/amount-param'
import type { QrPayment, QrPaymentLock } from '@/services/manteca'
import type { ReceivedLock } from '@/utils/price-lock.utils'
import { useQrPayFlowController, type QrPayFlowSurface } from './useQrPayFlow'
import type { QrPayCurrency, QrPayScanParams } from './qr-pay-flow.types'

const QrPayFlowContext = createContext<QrPayFlowSurface | null>(null)

interface QrPayFlowProviderProps extends QrPayScanParams {
    children: ReactNode
    /** Told whether a payment of this scan may exist (the page keeps the flow mounted while it does). */
    onPaymentPinned?: (pinned: boolean) => void
}

export function QrPayFlowProvider({
    qrCode,
    timestamp,
    qrType,
    pixKey,
    onPaymentPinned,
    children,
}: QrPayFlowProviderProps) {
    const [isSuccess, setIsSuccess] = useState(false)
    const [errorMessage, setErrorMessageRaw] = useState<string | null>(null)
    const [errorCode, setErrorCode] = useState<string | null>(null)
    const setErrorMessage = useCallback((message: string | null, code: string | null = null) => {
        setErrorMessageRaw(message)
        setErrorCode(code)
    }, [])
    const [paymentLock, setPaymentLock] = useState<ReceivedLock<QrPaymentLock> | null>(null)
    const [qrPayment, setQrPayment] = useState<QrPayment | null>(null)
    const [amount, setAmount] = useState<string | undefined>(undefined)
    // a typed amount comes back in the URL from a bank page or /verify opened to add money (TASK-25467).
    // Never `amount`: that key holds dollars on every other money screen, and this one is in the payee's currency
    const [{ localAmount: returnedAmount }] = useQueryStates({ localAmount: parseAsAmount })
    const [currencyAmount, setCurrencyAmount] = useState<string | undefined>(returnedAmount ?? undefined)
    const [currency, setCurrency] = useState<QrPayCurrency | undefined>(undefined)
    const [showOrderNotReadyModal, setShowOrderNotReadyModal] = useState(false)
    const [waitingForMerchantAmount, setWaitingForMerchantAmount] = useState(false)

    const surface = useQrPayFlowController(
        {
            isSuccess,
            setIsSuccess,
            errorMessage,
            errorCode,
            setErrorMessage,
            paymentLock,
            setPaymentLock,
            qrPayment,
            setQrPayment,
            amount,
            setAmount,
            currencyAmount,
            setCurrencyAmount,
            currency,
            setCurrency,
            showOrderNotReadyModal,
            setShowOrderNotReadyModal,
            waitingForMerchantAmount,
            setWaitingForMerchantAmount,
        },
        { qrCode, timestamp, qrType, pixKey },
        onPaymentPinned
    )

    return <QrPayFlowContext.Provider value={surface}>{children}</QrPayFlowContext.Provider>
}

/** The one hook views call. Effects run once (in the provider), so reading the
 * surface from any number of views is free. */
export function useQrPayFlow(): QrPayFlowSurface {
    const context = useContext(QrPayFlowContext)
    if (!context) {
        throw new Error('useQrPayFlow must be used within QrPayFlowProvider')
    }
    return context
}
