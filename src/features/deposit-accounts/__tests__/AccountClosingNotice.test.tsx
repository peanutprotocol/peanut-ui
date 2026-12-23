import { fireEvent, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl } from '@/test-utils/intl'
import { keepDepositAccount } from '@/services/deposit-accounts'
import { AccountClosingNotice } from '../components/AccountClosingNotice'
import type { DepositAccountView } from '../types'

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/services/deposit-accounts', () => ({ keepDepositAccount: jest.fn() }))
jest.mock('../useDepositAccounts', () => ({ DEPOSIT_ACCOUNTS_QUERY_KEY: ['deposit-accounts'] }))
const mockKeep = jest.mocked(keepDepositAccount)

const account: DepositAccountView = {
    id: 'acct-eur',
    railId: 'bridge.sepa_eu',
    country: 'EU',
    currency: 'EUR',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: 'anyone' },
}
const show = (canKeep: boolean) => {
    const client = new QueryClient()
    const refetch = jest.spyOn(client, 'invalidateQueries')
    renderWithIntl(
        <QueryClientProvider client={client}>
            <AccountClosingNotice account={account} closing={{ closesAt: '2027-01-28T00:00:00.000Z', canKeep }} />
        </QueryClientProvider>
    )
    return refetch
}
const keepButton = () => screen.queryByRole('button', { name: 'Keep account' })

beforeEach(() => mockKeep.mockReset())

describe('AccountClosingNotice', () => {
    it('names the closing day in UTC and keeps the account on one tap', async () => {
        mockKeep.mockResolvedValue(undefined)
        const refetch = show(true)
        expect(screen.getByText('EUR account closes January 28, 2027')).toBeInTheDocument()
        fireEvent.click(keepButton()!)
        await waitFor(() => expect(refetch).toHaveBeenCalledWith({ queryKey: ['deposit-accounts'] }))
        expect(mockKeep).toHaveBeenCalledWith('acct-eur')
    })

    it('shows the date without the button once the account was kept', () => {
        show(false)
        expect(screen.getByTestId('deposit-account-closing')).toBeInTheDocument()
        expect(keepButton()).toBeNull()
    })

    it('says so when keeping failed, reads the account again and offers another try', async () => {
        mockKeep.mockRejectedValue(new Error('500'))
        const refetch = show(true)
        fireEvent.click(keepButton()!)
        expect(await screen.findByText('We couldn’t keep the account. Try again.')).toBeInTheDocument()
        expect(refetch).toHaveBeenCalled()
        expect(keepButton()).toBeInTheDocument()
    })
})
