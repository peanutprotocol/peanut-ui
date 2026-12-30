import { screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { renderWithIntl } from '@/test-utils/intl'
import type { DepositAccountView } from '@/features/deposit-accounts/types'
import { DrawerBankDetailsView } from '../DrawerBankDetailsView'

let account: DepositAccountView
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u', username: 'ana' } } }) }))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ address: undefined }) }))
jest.mock('@/hooks/useExchangeRate', () => ({ useExchangeRate: () => ({ exchangeRate: 1, isLoading: false }) }))
jest.mock('../readLiveSpendableUsd', () => ({ canReadLiveSpendable: () => false, readLiveSpendableUsd: jest.fn() }))
jest.mock('@/services/deposit-accounts', () => ({ keepDepositAccount: jest.fn() }))
jest.mock('@/features/deposit-accounts/components/DepositAccountDetailsBody', () => ({
    DepositAccountDetailsBody: () => <div data-testid="details" />,
}))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    DEPOSIT_ACCOUNTS_QUERY_KEY: ['deposit-accounts'],
    useDepositAccounts: () => ({ accounts: { ACH_US: account }, isLoading: false, claim: jest.fn() }),
}))

const show = (closing?: DepositAccountView['closing']) => {
    account = {
        id: 'acct-usd',
        railId: 'bridge.ach_us',
        country: 'US',
        currency: 'USD',
        status: 'active',
        isPrimary: true,
        matching: { nameOnAccount: 'user', sender: 'anyone' },
        instructions: { accountHolderName: 'Ana', paymentRails: ['ach_push'] },
        ...(closing ? { closing } : {}),
    }
    renderWithIntl(
        <QueryClientProvider client={new QueryClient()}>
            <ToastProvider>
                <DrawerBankDetailsView corridor="ACH_US" targetUsd={20} returnTo={() => '/card'} onSent={jest.fn()} />
            </ToastProvider>
        </QueryClientProvider>
    )
}

it('says when the account closes in its last line, after the details and the button, and offers to keep it', () => {
    show({ closesAt: '2027-01-28T00:00:00.000Z', canKeep: true, kept: false, reason: 'unused' })
    const line = screen.getByText('Closes January 28, 2027')
    expect(screen.getByRole('button', { name: 'Keep it 30 more days, free' })).toBeInTheDocument()
    for (const above of [screen.getByTestId('details'), screen.getByTestId('add-money-bank-sent')])
        expect(above.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('says nothing about an account that stays', () => {
    show()
    expect(screen.getByTestId('details')).toBeInTheDocument()
    expect(screen.queryByTestId('deposit-account-closing')).toBeNull()
})
