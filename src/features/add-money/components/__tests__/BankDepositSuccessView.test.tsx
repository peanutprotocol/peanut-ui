/** @jest-environment jsdom */
import { render } from '@testing-library/react'
import type { HistoryEntry } from '@/utils/history.utils'

// the success screen and the receipt mapping have their own tests; this one checks the buzz
jest.mock('@/features/payments/shared/components/PaymentSuccessView', () => ({
    __esModule: true,
    default: () => <div data-testid="payment-success" />,
}))
jest.mock('@/components/TransactionDetails/transactionTransformer', () => ({
    mapTransactionDataForDrawer: () => ({ transactionDetails: { amount: 50, currency: undefined } }),
}))

import { BankDepositSuccessView } from '../BankDepositSuccessView'

describe('BankDepositSuccessView', () => {
    const vibrate = jest.fn()
    beforeEach(() => {
        vibrate.mockClear()
        Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    })

    it('buzzes the success pattern once when the deposit is confirmed, not again as the entry updates', () => {
        const entry = { uuid: 'transfer-1' } as unknown as HistoryEntry
        const { rerender, getByTestId } = render(<BankDepositSuccessView entry={entry} redirectTo="/home" />)
        expect(getByTestId('payment-success')).toBeInTheDocument()

        // the caller keeps polling the entry, so the screen re-renders with a new object
        rerender(<BankDepositSuccessView entry={{ ...entry } as HistoryEntry} redirectTo="/home" />)

        expect(vibrate).toHaveBeenCalledTimes(1)
        expect(vibrate).toHaveBeenCalledWith([15, 60, 25])
    })
})
