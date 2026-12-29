import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { PaidAccountLine } from '../components/PaidAccountLine'

const until = '2027-06-30T00:00:00.000Z'

describe('PaidAccountLine', () => {
    it('says until when the account is paid', () => {
        renderWithIntl(<PaidAccountLine paid={{ until }} onRenew={jest.fn()} />)
        expect(screen.getByText('Paid until June 30, 2027')).toBeInTheDocument()
        expect(screen.queryByRole('button')).toBeNull()
    })

    it('offers to keep it for its price in the last two weeks', () => {
        const onRenew = jest.fn()
        renderWithIntl(<PaidAccountLine paid={{ until, renewal: { priceUsd: 10, months: 6 } }} onRenew={onRenew} />)
        expect(screen.getByTestId('deposit-account-paid')).toHaveTextContent('Paid until June 30, 2027·Renew for $10')
        fireEvent.click(screen.getByRole('button', { name: 'Renew for $10' }))
        expect(onRenew).toHaveBeenCalled()
    })

    it('asks for nothing when a free place is open by then', () => {
        renderWithIntl(<PaidAccountLine paid={{ until, staysFree: true }} onRenew={jest.fn()} />)
        expect(screen.getByText('Paid until June 30, 2027, then free')).toBeInTheDocument()
    })
})
