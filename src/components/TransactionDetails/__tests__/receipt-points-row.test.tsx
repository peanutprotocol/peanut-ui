// The receipt's "Points earned" row opens Badges & Points, where points live since TASK-25403.
import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl } from '@/test-utils/intl'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { ReceiptDetailsCard } from '../ReceiptDetailsCard'
import { useReceiptViewModel } from '../useReceiptViewModel'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '../transactionTransformer'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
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

const depositWithPoints = {
    id: 'dep-1',
    direction: 'bank_deposit',
    userName: 'Bank account',
    fullName: '',
    initials: 'BA',
    amount: 24.32,
    tokenSymbol: 'USDC',
    status: 'completed',
    date: '2026-09-10T10:00:00Z',
    createdAt: '2026-09-10T09:00:00Z',
    completedAt: '2026-09-10T10:00:00Z',
    points: 43,
    extraDataForDrawer: {
        originalType: 'TRANSACTION_INTENT',
        originalUserRole: EHistoryUserRole.RECIPIENT,
        kind: 'ONRAMP',
        isDepositAccountDeposit: true,
    },
} as unknown as TransactionDetails

describe('receipt "Points earned" row', () => {
    it('opens Badges & Points, not Rewards', () => {
        renderWithIntl(<Card transaction={depositWithPoints} />)

        fireEvent.click(screen.getByText('Points earned'))

        expect(mockPush).toHaveBeenCalledWith('/badges')
        expect(mockPush).not.toHaveBeenCalledWith('/rewards')
    })
})
