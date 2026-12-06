jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * Model A (TASK-25308): Rewards never lower a card or QR charge; after the payment Peanut pays part of it
 * back in USDC, and the owner's receipt says how much and whether it has landed. The api sends
 * `extraData.rewardsPaidBack` to the owner only, so the shared receipt shows no row.
 * Entries are shaped as `GET /history/:entryId` sends them to the owner; made-up data only.
 */
import React from 'react'
import { screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl } from '@/test-utils/intl'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { ReceiptDetailsCard } from '../ReceiptDetailsCard'
import { useReceiptViewModel } from '../useReceiptViewModel'
import { mapTransactionDataForDrawer, type TransactionDetails } from '../transactionTransformer'
import type { HistoryEntry, RewardsPaidBackView } from '@/utils/history.utils'

let mockIOS = false
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isIOSNative: () => mockIOS,
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useOptionalAuth: () => null }))
jest.mock('@/assets', () => ({}))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '', PIX: '' }))

function Card({ transaction }: { transaction: TransactionDetails }) {
    const vm = useReceiptViewModel(transaction, { isPublic: false, surface: 'page' })
    return (
        <QueryClientProvider client={new QueryClient()}>
            <ToastProvider>
                <ReceiptDetailsCard transaction={transaction} vm={vm} shouldShowQrShare={false} />
            </ToastProvider>
        </QueryClientProvider>
    )
}

const cardPayment = (rewardsPaidBack?: RewardsPaidBackView) =>
    ({
        uuid: 'card-payment-1',
        type: 'TRANSACTION_INTENT',
        timestamp: new Date('2026-12-12T20:10:00.000Z'),
        amount: '24.5',
        chainId: '42161',
        tokenSymbol: 'USDC',
        status: 'COMPLETED',
        userRole: 'SENDER',
        senderAccount: { identifier: 'demo', type: 'peanut-wallet', isUser: true, username: 'demo' },
        recipientAccount: { identifier: 'Corner Coffee', type: 'merchant', isUser: false },
        currency: { amount: '24.50', code: 'USD' },
        extraData: {
            kind: 'CARD_SPEND_AUTH',
            provider: 'RAIN',
            usdAmount: '24.5',
            merchantName: 'Corner Coffee',
            cardAuthAmount: '24.50',
            cardSettledAmount: '24.50',
            settlementAdjusted: false,
            ...(rewardsPaidBack ? { rewardsPaidBack } : {}),
        },
    }) as unknown as HistoryEntry

const qrPayment = (rewardsPaidBack?: RewardsPaidBackView) =>
    ({
        uuid: 'qr-payment-1',
        type: 'TRANSACTION_INTENT',
        timestamp: new Date('2026-12-14T21:00:00.000Z'),
        amount: '8.06',
        chainId: '42161',
        tokenSymbol: 'USDC',
        status: 'COMPLETED',
        userRole: 'SENDER',
        senderAccount: { identifier: 'demo', type: 'PEANUT_WALLET', isUser: true, username: 'demo' },
        recipientAccount: { identifier: 'PADARIA PAO DOURADO LTDA', type: 'BANK_CBU', isUser: false },
        currency: { amount: '42.50', code: 'BRL' },
        extraData: {
            kind: 'QR_PAY',
            provider: 'AVENIA',
            usdAmount: '8.06',
            paymentMethod: 'PIX',
            ...(rewardsPaidBack ? { rewardsPaidBack } : {}),
        },
    }) as unknown as HistoryEntry

const renderReceipt = (entry: HistoryEntry) =>
    renderWithIntl(<Card transaction={mapTransactionDataForDrawer(entry).transactionDetails} />)

/** the row's value cell, read through its label */
const paidBackValue = (label: string) => screen.getByText(label).closest('.ds-data-row')?.textContent

beforeEach(() => {
    mockIOS = false
})

describe('receipt "Paid back from Rewards" row', () => {
    it('shows what Rewards paid back on a card payment, with no badge once it is PAID (completed is the base state)', () => {
        renderReceipt(cardPayment({ amountUsd: 20, state: 'PAID' }))

        expect(paidBackValue('Paid back from Rewards')).toContain('$20')
        expect(screen.queryByText('Pending')).not.toBeInTheDocument()
    })

    it('marks the payback on a QR payment Pending while it is PENDING, and never says it was paid back', () => {
        renderReceipt(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))

        expect(paidBackValue('Paying back from Rewards')).toContain('$2.50')
        expect(paidBackValue('Paying back from Rewards')).toContain('Pending')
        expect(screen.queryByText(/paid back/i)).not.toBeInTheDocument()
    })

    it.each([
        ['card', cardPayment()],
        ['QR', qrPayment()],
    ])('shows no row on a %s payment without the field: not paid back, or the shared receipt', (_kind, entry) => {
        renderReceipt(entry)

        expect(screen.queryByText(/paid back|paying back/i)).not.toBeInTheDocument()
        expect(screen.queryByText('Pending')).not.toBeInTheDocument()
    })

    it('on iOS states the dollar payout without calling it a reward (App Store 3.1.5)', () => {
        mockIOS = true
        renderReceipt(cardPayment({ amountUsd: 20, state: 'PAID' }))

        expect(paidBackValue('Paid back by Peanut')).toContain('$20')
        expect(screen.queryByText(/rewards/i)).not.toBeInTheDocument()
    })

    it('on iOS says Peanut is still paying back a PENDING payback', () => {
        mockIOS = true
        renderReceipt(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))

        expect(paidBackValue('Paying back by Peanut')).toContain('Pending')
        expect(screen.queryByText(/paid back|rewards/i)).not.toBeInTheDocument()
    })
})
