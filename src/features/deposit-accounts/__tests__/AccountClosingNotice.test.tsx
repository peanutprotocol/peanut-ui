import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { renderWithIntl } from '@/test-utils/intl'
import { keepDepositAccount } from '@/services/deposit-accounts'
import { AccountClosingNotice } from '../components/AccountClosingNotice'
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
}
const notice = (canKeep: boolean, closesAt = '2027-01-28T00:00:00.000Z') => (
    <AccountClosingNotice account={account} closing={{ closesAt, canKeep, kept: !canKeep }} />
)
const show = (canKeep: boolean) => {
    const client = new QueryClient()
    const refetch = jest.spyOn(client, 'invalidateQueries')
    const wrap = (child: ReactNode) => <QueryClientProvider client={client}>{child}</QueryClientProvider>
    const { rerender } = renderWithIntl(wrap(notice(canKeep)))
    return { refetch, update: (closesAt: string) => rerender(wrap(notice(false, closesAt))) }
}
const keepButton = () => screen.queryByRole('button', { name: 'Keep account' })

beforeEach(() => mockKeep.mockReset())

describe('AccountClosingNotice', () => {
    it('names the closing day in UTC and keeps the account on one tap', async () => {
        mockKeep.mockResolvedValue('2027-02-27T00:00:00.000Z')
        const { refetch } = show(true)
        expect(screen.getByText('EUR account closes January 28, 2027')).toBeInTheDocument()
        expect(screen.getByText(/Any payment that arrives before that day keeps it open\./)).toBeInTheDocument()
        fireEvent.click(keepButton()!)
        await waitFor(() => expect(refetch).toHaveBeenCalledWith({ queryKey: ['deposit-accounts'] }))
        expect(mockKeep).toHaveBeenCalledWith('acct-eur')
    })

    it('says until when it was kept, and what keeps it for good', () => {
        show(false)
        expect(screen.getByText('EUR account kept until January 28, 2027')).toBeInTheDocument()
        expect(
            screen.getByText(/Any payment that arrives before that day keeps it open for good\./)
        ).toBeInTheDocument()
        expect(keepButton()).toBeNull()
    })

    it('shows the new day when the account was kept and the read after it fails', async () => {
        mockKeep.mockResolvedValue('2027-02-27T00:00:00.000Z')
        const other = { ...account, id: 'acct-usd', currency: 'USD' }
        const closing = { closesAt: '2027-01-28T00:00:00.000Z', canKeep: true, kept: false }
        const read = jest
            .fn()
            .mockResolvedValueOnce({ accounts: [other, { ...account, closing }], claimable: [], unavailable: [] })
            .mockRejectedValue(new Error('503'))
        const Held = () => {
            const { data, isError } = useQuery({
                queryKey: ['deposit-accounts', 'user-1'],
                queryFn: read,
                retry: false,
            })
            const held: DepositAccountView[] = data?.accounts ?? []
            return (
                <>
                    {isError && <p>read failed</p>}
                    {held.map((row) =>
                        row.closing ? (
                            <AccountClosingNotice key={row.id} account={row} closing={row.closing} />
                        ) : (
                            <p key={row.id}>{row.currency} stays</p>
                        )
                    )}
                </>
            )
        }
        renderWithIntl(
            <QueryClientProvider client={new QueryClient()}>
                <Held />
            </QueryClientProvider>
        )
        fireEvent.click(await screen.findByRole('button', { name: 'Keep account' }))
        expect(await screen.findByText('read failed')).toBeInTheDocument()
        expect(read).toHaveBeenCalledTimes(2)
        expect(screen.getByText('EUR account kept until February 27, 2027')).toBeInTheDocument()
        expect(keepButton()).toBeNull()
        expect(screen.getByText('USD stays')).toBeInTheDocument()
    })

    it('says so when keeping failed, reads the account again and offers another try', async () => {
        mockKeep.mockRejectedValue(new Error('500'))
        const { refetch, update } = show(true)
        fireEvent.click(keepButton()!)
        expect(await screen.findByText('We couldn’t keep the account. Try again.')).toBeInTheDocument()
        expect(refetch).toHaveBeenCalled()
        expect(keepButton()).toBeInTheDocument()
        // the API had kept it, and only its answer was lost
        update('2027-02-27T00:00:00.000Z')
        expect(screen.getByText('EUR account kept until February 27, 2027')).toBeInTheDocument()
        expect(screen.queryByText('We couldn’t keep the account. Try again.')).not.toBeInTheDocument()
    })
})
