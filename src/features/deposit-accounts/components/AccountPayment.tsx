'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useRef, type ReactNode } from 'react'
import { useBalanceChargePayment } from '@/features/payments/shared/hooks/useBalanceChargePayment'
import type { AccountOrderPayment } from '../accountOrder'
import { trackAccountPaymentSubmitted } from '../analytics'
import type { DepositCorridor } from '../types'
import { ACCOUNT_READ_POLL_MS } from '../useAccountOrder'
import { AccountPayButton } from './AccountPayButton'

/**
 * Pays the one charge of an account. Money that left, or that may have left, is never asked for again: `checking`
 * takes the whole screen until the API knows the payment.
 */
export function AccountPayment({
    corridor,
    target,
    chargeId,
    amountUsd,
    status,
    payNow,
    onPaid,
    onAskAgain,
    checking,
    review,
    children,
}: {
    corridor: DepositCorridor
    target: string
    chargeId: string
    amountUsd: number
    /** absent while resuming this device's send before the order has answered */
    status?: AccountOrderPayment['status']
    /** the user already tapped Pay, and this charge is the answer to that tap */
    payNow: boolean
    /** the payment moved: read where it stands */
    onPaid: () => void
    /** this charge cannot be paid any more: ask the API which one can */
    onAskAgain: () => void
    checking: ReactNode
    review: ReactNode
    /** the screen around the button */
    children: (button: ReactNode) => ReactNode
}) {
    const t = useTranslations('setupRedesign.kycGate.checkout')
    const charge = useBalanceChargePayment({
        scope: 'bank-account',
        chargeId,
        requiredUsd: amountUsd,
        apiStatus: status === 'confirming' ? 'PROCESSING' : undefined,
        accountTarget: target,
        pollMs: ACCOUNT_READ_POLL_MS,
        errors: { loadFailed: t('loadFailed'), payFailed: t('payFailed') },
        onPaid,
        onSubmitted: () => trackAccountPaymentSubmitted(corridor),
    })

    // The tap pays once, as soon as the charge is read. One that cannot be paid then waits for another tap.
    const tapUsed = useRef(!payNow)
    const { hasFreshCharge, isChargeFetching, isChargeError, isPayable, hasRecipient, pay } = charge
    useEffect(() => {
        if (isChargeError || !payNow) tapUsed.current = true
        if (tapUsed.current || !hasFreshCharge || isChargeFetching) return
        tapUsed.current = true
        if (isPayable && hasRecipient) void pay()
    }, [payNow, isChargeError, hasFreshCharge, isChargeFetching, isPayable, hasRecipient, pay])

    // A closed charge cannot decide whether this payment was returned or a fresh order is available.
    const reconciled = useRef(false)
    useEffect(() => {
        if (reconciled.current || charge.isPaying || !hasFreshCharge) return
        if (!charge.isTerminalUnpayable && (status || charge.isSettling)) return
        reconciled.current = true
        onAskAgain()
    }, [charge.isTerminalUnpayable, charge.isPaying, charge.isSettling, hasFreshCharge, status, onAskAgain])

    if (charge.unresolved) return review
    if (!status && !isChargeError) return checking
    // while the tap is being signed nothing has left yet, so the price stays on the screen
    if (charge.isSettling && (!charge.isPaying || charge.hold)) return checking

    const closed = charge.isTerminalUnpayable || charge.isChargeError
    return children(
        <AccountPayButton
            corridor={corridor}
            amountUsd={amountUsd}
            busy={charge.isPaying || isChargeFetching}
            blocked={!closed && (!isPayable || !hasRecipient)}
            error={closed ? t('loadFailed') : charge.payError}
            onPay={() => {
                if (!closed) return void pay()
                void charge.refetchCharge()
                onAskAgain()
            }}
        />
    )
}
