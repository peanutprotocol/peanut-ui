import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import AmountInput from '..'

describe('AmountInput balance display when balance is unknown', () => {
    it('does not render Balance: $0 when formattedSpendableBalance is empty (failed/loading read)', () => {
        // SendInputView, ContributePotInputView, and SemanticRequestInputView pass
        // `useWallet().formattedSpendableBalance` directly as `walletBalance`.
        // Before TASK-25687, `formattedSpendableBalance` returned `'0'` for an
        // undefined balance, which is truthy and painted a confident "Balance: $0".
        renderWithIntl(<AmountInput walletBalance="" setPrimaryAmount={jest.fn()} />)
        expect(screen.queryByText(/Balance:/i)).not.toBeInTheDocument()
        expect(screen.queryByText(/\$0/)).not.toBeInTheDocument()
    })

    it('still renders Balance: $0 when the live balance is confirmed zero', () => {
        renderWithIntl(<AmountInput walletBalance="0" setPrimaryAmount={jest.fn()} />)
        expect(screen.getByText('Balance: $0')).toBeInTheDocument()
    })
})
