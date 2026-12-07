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

const qrPayment = (rewardsPaidBack?: RewardsPaidBackView, usdAmount = '8.06') =>
    ({
        uuid: 'qr-payment-1',
        type: 'TRANSACTION_INTENT',
        timestamp: new Date('2026-12-14T21:00:00.000Z'),
        amount: usdAmount,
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
            usdAmount,
            paymentMethod: 'PIX',
            ...(rewardsPaidBack ? { rewardsPaidBack } : {}),
        },
    }) as unknown as HistoryEntry

const renderReceipt = (entry: HistoryEntry) =>
    renderWithIntl(<Card transaction={mapTransactionDataForDrawer(entry).transactionDetails} />)

/** a row's text, read through its label */
const row = (label: string) => screen.getByText(label).closest('.ds-data-row')?.textContent
/** the three rows of the Rewards group, in order */
const paybackRows = (labels: string[]) =>
    labels.map((label) => screen.getByText(label).closest('.ds-data-row')).map((el) => el?.textContent)

beforeEach(() => {
    mockIOS = false
})

describe('receipt Rewards rows: Total, Paid back from Rewards, Spent from balance', () => {
    it('splits a card payment Rewards PAID back into the Total and its two parts, with no badge (completed is the base state)', () => {
        renderReceipt(cardPayment({ amountUsd: 20, state: 'PAID' }))

        expect(paybackRows(['Total', 'Paid back from Rewards', 'Spent from balance'])).toEqual([
            'Total$24.50',
            'Paid back from Rewards$20',
            'Spent from balance$4.50',
        ])
        // the Total is its own group; the two parts share the next one (Konrad's review, TASK-25297)
        const group = (label: string) => screen.getByText(label).closest('.ds-data-row-group')
        expect(group('Total')).not.toBe(group('Paid back from Rewards'))
        expect(group('Paid back from Rewards')).toBe(group('Spent from balance'))
        expect(screen.queryByText('Pending')).not.toBeInTheDocument()
        expect(screen.queryByText(/-\$/)).not.toBeInTheDocument()
    })

    it('shows only the Total and the Pending Rewards part of a QR payment while the payback is PENDING', () => {
        renderReceipt(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))

        // the balance paid the whole charge and the payback may never land, so no balance row until it is PAID (Kush K5)
        expect(row('Total')).toBe('Total$8.06')
        expect(row('Paid back from Rewards')).toBe('Paid back from RewardsPending$2.50')
        expect(screen.queryByText('Spent from balance')).not.toBeInTheDocument()
        expect(screen.queryByText(/≈/)).not.toBeInTheDocument()
    })

    it('rounds the Total and the Rewards part to the cent first, so the two parts add up to the Total', () => {
        renderReceipt(qrPayment({ amountUsd: 1.005, state: 'PAID' }, '8.062211'))

        // half-up as every amount rounds, though 1.005 * 100 is 100.49999999999999 in floating point: $8.06 = $1.01 + $7.05
        expect(row('Total')).toBe('Total$8.06')
        expect(row('Paid back from Rewards')).toBe('Paid back from Rewards$1.01')
        expect(row('Spent from balance')).toBe('Spent from balance$7.05')
    })

    it.each([
        ['PAID', 'Paid back from Rewards$2.50'],
        ['PENDING', 'Paid back from RewardsPending$2.50'],
    ] as const)(
        'shows only the Rewards part of a %s payback when the payment has no USD amount to split',
        (state, text) => {
            renderReceipt(qrPayment({ amountUsd: 2.5, state }, ''))

            expect(row('Paid back from Rewards')).toBe(text)
            expect(screen.queryByText('Total')).not.toBeInTheDocument()
            expect(screen.queryByText('Spent from balance')).not.toBeInTheDocument()
        }
    )

    it.each(['FAILED', 'CANCELLED'])('shows no Rewards rows for a %s payback, as if there were none', (state) => {
        renderReceipt(qrPayment({ amountUsd: 2.5, state } as unknown as RewardsPaidBackView))

        expect(screen.queryByText(/spent from/i)).not.toBeInTheDocument()
        expect(screen.queryByText('Total')).not.toBeInTheDocument()
        expect(screen.queryByText('Pending')).not.toBeInTheDocument()
    })

    it.each([
        ['card', cardPayment()],
        ['QR', qrPayment()],
    ])(
        'shows no Rewards rows on a %s payment without the field: not paid back, or the shared receipt',
        (_kind, entry) => {
            renderReceipt(entry)

            expect(screen.queryByText(/spent from/i)).not.toBeInTheDocument()
            expect(screen.queryByText('Total')).not.toBeInTheDocument()
            expect(screen.queryByText('Pending')).not.toBeInTheDocument()
        }
    )

    it('on iOS states what Peanut spent without calling it a reward (App Store 3.1.5)', () => {
        mockIOS = true
        renderReceipt(cardPayment({ amountUsd: 20, state: 'PAID' }))

        expect(row('Spent from Peanut')).toBe('Spent from Peanut$20')
        expect(row('Spent from balance')).toBe('Spent from balance$4.50')
        expect(screen.queryByText(/rewards/i)).not.toBeInTheDocument()
    })

    it('on iOS marks a PENDING payback Pending too', () => {
        mockIOS = true
        renderReceipt(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))

        expect(row('Spent from Peanut')).toBe('Spent from PeanutPending$2.50')
        expect(screen.queryByText(/rewards/i)).not.toBeInTheDocument()
    })
})
