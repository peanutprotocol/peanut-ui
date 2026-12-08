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
/** every row label of the receipt card, in order */
const labels = () =>
    Array.from(document.querySelectorAll('.ds-data-row')).map((el) => el.firstElementChild?.textContent ?? '')

beforeEach(() => {
    mockIOS = false
})

describe('receipt Rewards row', () => {
    it('shows a card payment Rewards PAID back as one Rewards row under Points earned, with no badge (Konrad, 8 Dec)', () => {
        renderReceipt(cardPayment({ amountUsd: 20, state: 'PAID' }))

        expect(row('Rewards')).toBe('Rewards+$20')
        const order = labels()
        expect(order.indexOf('Rewards')).toBeGreaterThan(order.indexOf('Card provider'))
        // no Total and no split by source: the Rewards row says it all
        expect(screen.queryByText('Total')).not.toBeInTheDocument()
        expect(screen.queryByText(/spent from/i)).not.toBeInTheDocument()
        expect(screen.queryByText('Pending')).not.toBeInTheDocument()
    })

    it('marks a QR payment payback Pending while it is PENDING', () => {
        renderReceipt(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))

        expect(row('Rewards')).toBe('RewardsPending+$2.50')
        expect(screen.queryByText('Total')).not.toBeInTheDocument()
    })

    it('rounds the amount half-up to the cent', () => {
        renderReceipt(qrPayment({ amountUsd: 1.005, state: 'PAID' }))

        // 1.005 * 100 is 100.49999999999999 in floating point
        expect(row('Rewards')).toBe('Rewards+$1.01')
    })

    it.each(['FAILED', 'CANCELLED'])('shows no Rewards row for a %s payback, as if there were none', (state) => {
        renderReceipt(qrPayment({ amountUsd: 2.5, state } as unknown as RewardsPaidBackView))

        expect(screen.queryByText('Rewards')).not.toBeInTheDocument()
        expect(screen.queryByText('Pending')).not.toBeInTheDocument()
    })

    it.each([
        ['card', cardPayment()],
        ['QR', qrPayment()],
    ])(
        'shows no Rewards row on a %s payment without the field: not paid back, or the shared receipt',
        (_kind, entry) => {
            renderReceipt(entry)

            expect(screen.queryByText('Rewards')).not.toBeInTheDocument()
            expect(screen.queryByText('Pending')).not.toBeInTheDocument()
        }
    )

    it('on iOS states what Peanut spent without calling it a reward or adding a sign (App Store 3.1.5)', () => {
        mockIOS = true
        renderReceipt(cardPayment({ amountUsd: 20, state: 'PAID' }))

        expect(row('Spent from Peanut')).toBe('Spent from Peanut$20')
        expect(screen.queryByText(/rewards/i)).not.toBeInTheDocument()
    })

    it('on iOS marks a PENDING payback Pending too', () => {
        mockIOS = true
        renderReceipt(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))

        expect(row('Spent from Peanut')).toBe('Spent from PeanutPending$2.50')
        expect(screen.queryByText(/rewards/i)).not.toBeInTheDocument()
    })
})
