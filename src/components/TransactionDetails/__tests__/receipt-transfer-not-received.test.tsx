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

// Release 171 journey (transfer-request-not-received): "Pending" for days read as a deposit stuck on our side, when
// the bank provider had received nothing. TASK-25708: the badge keeps the default word (design.md "a money
// movement"), and one line under it says what to do: send the transfer, or cancel the deposit.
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
        depositInstructions: {
            amount: '21.33',
            currency: 'eur',
            bank_name: 'Test Bank',
            payment_rail: 'sepa',
            deposit_message: 'BRGTEST1234567890',
        },
    },
})

const NEXT_STEP =
    'Send the bank transfer with the deposit message below. If you won’t send it, tap More actions, then Cancel deposit.'

// the drawer passes the handlers the cancel needs; the receipt page and a public receipt do not
const renderReceipt = (transaction: TransactionDetails, { inDrawer = true, isPublic = false } = {}) =>
    render(
        <ToastProvider>
            <TransactionDetailsReceipt
                transaction={transaction}
                isPublic={isPublic}
                {...(inDrawer ? { onClose: jest.fn(), setIsLoading: jest.fn() } : {})}
            />
        </ToastProvider>,
        { wrapper: IntlWrapper }
    )

it('says "Pending" and names the next step while the transfer has not arrived', () => {
    renderReceipt(topUp(true))
    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.getByText(NEXT_STEP)).toBeInTheDocument()
    expect(screen.queryByText('Not received yet')).not.toBeInTheDocument()
})

it('keeps the next step off any other pending row', () => {
    renderReceipt(topUp(false))
    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.queryByText(NEXT_STEP)).not.toBeInTheDocument()
})

it.each([
    ['the receipt page, which has no cancel', { inDrawer: false }],
    ['a public receipt', { isPublic: true }],
])('keeps the next step off %s', (_where, options) => {
    renderReceipt(topUp(true), options)
    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.queryByText(NEXT_STEP)).not.toBeInTheDocument()
})
