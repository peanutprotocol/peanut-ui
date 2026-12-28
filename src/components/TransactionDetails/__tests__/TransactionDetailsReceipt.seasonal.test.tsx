import React from 'react'
import { screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl } from '@/test-utils/intl'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '../transactionTransformer'
import { TransactionDetailsReceipt } from '../TransactionDetailsReceipt'

jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => React.createElement('img', props as Record<string, string>),
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => null,
    useAuth: () => ({ user: null, invitedUsernamesSet: new Set<string>() }),
}))
jest.mock('@/assets', () => ({}))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '', PIX: '' }))
jest.mock('@/hooks/usePrimaryNameServer', () => ({ usePrimaryNameServer: () => ({ primaryName: null }) }))
jest.mock('../ReceiptActions', () => ({ ReceiptActions: () => null }))

const sampleTransaction = {
    id: 'tx-1',
    direction: 'send',
    userName: 'alice',
    fullName: 'Alice',
    initials: 'AL',
    amount: 25,
    tokenSymbol: 'USDC',
    status: 'completed',
    date: '2026-12-21T10:00:00Z',
    createdAt: '2026-12-21T10:00:00Z',
    completedAt: '2026-12-21T10:00:00Z',
    extraDataForDrawer: {
        originalType: 'TRANSACTION_INTENT',
        originalUserRole: EHistoryUserRole.SENDER,
        kind: 'SEND',
    },
} as unknown as TransactionDetails

function renderReceipt(props: {
    isPublic?: boolean
    setIsModalOpen?: (open: boolean) => void
    transaction?: TransactionDetails
}) {
    return renderWithIntl(
        <QueryClientProvider client={new QueryClient()}>
            <ToastProvider>
                <TransactionDetailsReceipt transaction={sampleTransaction} {...props} />
            </ToastProvider>
        </QueryClientProvider>
    )
}

const CHRISTMAS = Date.parse('2026-12-25T12:00:00Z')

// the drawer passes setIsModalOpen; the native /receipt page and the claim page pass neither prop
const surfaces = [
    ['public receipt', { isPublic: true }],
    ['in-app drawer', { setIsModalOpen: jest.fn() }],
    ['in-app receipt page', {}],
] as const

describe.each(surfaces)('TransactionDetailsReceipt — christmas seated santa on the %s', (_name, props) => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    it('seats santa on the details card of a completed payment, and never in print', () => {
        jest.spyOn(Date, 'now').mockReturnValue(CHRISTMAS)
        renderReceipt(props)

        const santa = screen.getByTestId('seated-santa-edge')
        expect(santa).toHaveClass('print:hidden')
        // the card pads for santa's feet: less on a short screen, none in print
        expect(santa.previousElementSibling).toHaveClass(
            'pt-14',
            '[@media_screen_and_(max-height:740px)]:pt-10',
            'print:pt-0'
        )
    })

    it('omits santa outside the christmas window', () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-10T12:00:00Z'))
        renderReceipt(props)

        expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
    })

    it.each(['failed', 'refunded', 'pending', 'processing', 'cancelled'] as const)(
        'omits santa on a %s payment',
        (status) => {
            jest.spyOn(Date, 'now').mockReturnValue(CHRISTMAS)
            renderReceipt({ ...props, transaction: { ...sampleTransaction, status } })

            expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
        }
    )

    it('omits santa on a refund credit, which is completed money coming back', () => {
        jest.spyOn(Date, 'now').mockReturnValue(CHRISTMAS)
        renderReceipt({
            ...props,
            transaction: {
                ...sampleTransaction,
                direction: 'receive',
                extraDataForDrawer: { ...sampleTransaction.extraDataForDrawer!, transactionCardType: 'refund' },
            },
        })

        expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
    })
})
