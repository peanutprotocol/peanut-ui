import { fireEvent, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { renderWithIntl } from '@/test-utils/intl'
import { keepDepositAccount } from '@/services/deposit-accounts'
import { AccountClosingLine } from '../components/AccountClosingLine'
import type { DepositAccountView } from '../types'

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ userId: 'user-1' }) }))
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
    closing: { closesAt: '2027-01-28T00:00:00.000Z', canKeep: true, kept: false, reason: 'unused' },
}
const read = jest.fn()
/** The line as a screen shows it: from the accounts that were read last. */
function Held() {
    const { data } = useQuery({ queryKey: ['deposit-accounts', 'user-1'], queryFn: read, retry: false })
    return (data?.accounts ?? []).map((row: DepositAccountView) => <AccountClosingLine key={row.id} account={row} />)
}
const show = () =>
    renderWithIntl(
        <QueryClientProvider client={new QueryClient()}>
            <ToastProvider>
                <Held />
            </ToastProvider>
        </QueryClientProvider>
    )
const resolves = (closing: DepositAccountView['closing']) =>
    read.mockResolvedValue({ accounts: [{ ...account, closing }], claimable: [], unavailable: [] })

beforeEach(() => {
    mockKeep.mockReset()
    read.mockReset()
    resolves(account.closing)
})

describe('AccountClosingLine', () => {
    it('names the closing day in UTC, and is gone after the tap, with a toast that says until when', async () => {
        mockKeep.mockResolvedValue('2027-02-27T00:00:00.000Z')
        show()
        expect(await screen.findByText('Closes January 28, 2027')).toBeInTheDocument()
        // the read after the tap fails: the answer to the tap is the proof
        read.mockRejectedValue(new Error('503'))
        fireEvent.click(screen.getByRole('button', { name: 'Keep it 30 more days, free' }))
        expect(await screen.findByText('Kept until February 27, 2027')).toBeInTheDocument()
        expect(screen.queryByTestId('deposit-account-closing')).toBeNull()
        expect(mockKeep).toHaveBeenCalledWith('acct-eur')
    })

    it('is what the link in the email and the push opens the screen at', async () => {
        const scrollIntoView = jest.fn()
        window.HTMLElement.prototype.scrollIntoView = scrollIntoView
        const { unmount } = show()
        await screen.findByText('Closes January 28, 2027')
        expect(scrollIntoView).not.toHaveBeenCalled()
        unmount()
        window.history.replaceState(null, '', '/add-money?method=bank&step=details&closing=1')
        show()
        await screen.findByText('Closes January 28, 2027')
        expect(scrollIntoView).toHaveBeenCalledTimes(1)
        window.history.replaceState(null, '', '/')
    })

    it('stays, and says so, when keeping failed', async () => {
        mockKeep.mockRejectedValue(new Error('500'))
        show()
        fireEvent.click(await screen.findByRole('button', { name: 'Keep it 30 more days, free' }))
        expect(await screen.findByText('We couldn’t keep the account. Try again.')).toBeInTheDocument()
        await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(1))
        expect(screen.getByRole('button', { name: 'Keep it 30 more days, free' })).toBeEnabled()
    })

    it('says that an account which was used before is paused, not closed', async () => {
        resolves({ ...account.closing!, reason: 'idle' })
        show()
        expect(await screen.findByText('Pauses January 28, 2027')).toBeInTheDocument()
    })

    it.each([
        ['it does not close', undefined],
        [
            'it was kept',
            { closesAt: '2027-02-27T00:00:00.000Z', canKeep: false, kept: true, reason: 'unused' as const },
        ],
    ])('is not there when %s', async (_name, closing) => {
        resolves(closing)
        show()
        await waitFor(() => expect(read).toHaveBeenCalled())
        expect(screen.queryByTestId('deposit-account-closing')).toBeNull()
    })
})
