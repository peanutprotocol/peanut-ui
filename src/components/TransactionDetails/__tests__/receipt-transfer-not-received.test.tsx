import React from 'react'
import { render, screen } from '@testing-library/react'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { IntlWrapper } from '@/test-utils/intl'
import { TransactionDetailsReceipt } from '../TransactionDetailsReceipt'
import type { TransactionDetails } from '../transactionTransformer'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/hooks/usePrimaryNameServer', () => ({ usePrimaryNameServer: () => ({ primaryName: undefined }) }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ invitedUsernamesSet: new Set(), user: null }),
    useOptionalAuth: () => null,
}))
jest.mock('../ReceiptActions', () => ({ ReceiptActions: () => null }))
jest.mock('../ReceiptDetailsCard', () => ({ ReceiptDetailsCard: () => null }))
jest.mock('../provider-rows/LocalRailNudge', () => ({ LocalRailNudge: () => null }))

// Release 171 journey (transfer-request-not-received): "Pending" for days read as a deposit stuck on our
// side, when the bank provider had received nothing
const topUp = (awaitingTransfer: boolean): TransactionDetails => ({
    id: 'eur-top-up',
    direction: 'bank_deposit',
    userName: 'Bank transfer',
    amount: 24.32,
    initials: 'BT',
    fullName: '',
    totalAmountCollected: 0,
    status: 'pending',
    date: '2026-11-20T00:00:00Z',
    currency: { amount: '21.33', code: 'EUR' },
    extraDataForDrawer: {
        originalType: 'TRANSACTION_INTENT',
        originalUserRole: EHistoryUserRole.RECIPIENT,
        awaitingTransfer,
    },
})

const renderReceipt = (transaction: TransactionDetails) =>
    render(
        <ToastProvider>
            <TransactionDetailsReceipt transaction={transaction} isPublic={false} />
        </ToastProvider>,
        { wrapper: IntlWrapper }
    )

it('says the transfer is not received yet, not "Pending"', () => {
    renderReceipt(topUp(true))
    expect(screen.getByText('Not received yet')).toBeInTheDocument()
    expect(screen.queryByText('Pending')).not.toBeInTheDocument()
})

it('keeps "Pending" on any other pending row', () => {
    renderReceipt(topUp(false))
    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.queryByText('Not received yet')).not.toBeInTheDocument()
})
