/** CardPaymentRows: the two card fees on a receipt (TASK-26402). */
import { render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import type { TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { CardPaymentRows, hasCardPaymentRowsContent } from '../CardPaymentRows'

const payment = (card: Record<string, unknown>) =>
    ({
        status: 'completed',
        extraDataForDrawer: {
            cardPayment: { authAmount: '2450', settledAmount: '2450', isRefund: false, dispute: null, ...card },
        },
    }) as unknown as TransactionDetails

const rowsOf = (transaction: TransactionDetails) => {
    const { container } = render(<CardPaymentRows transaction={transaction} group="money" />, { wrapper: IntlWrapper })
    return Array.from(container.querySelectorAll('.ds-data-row'), (row) => row.textContent)
}

describe('CardPaymentRows: fees', () => {
    it('says nothing about fees when the payment had none', () => {
        const transaction = payment({})
        expect(rowsOf(transaction)).toEqual([])
        expect(hasCardPaymentRowsContent(transaction)).toBe(false)
    })

    it('states the currency fee as part of the amount, with no total', () => {
        const transaction = payment({ currencyFeePct: '0.013' })
        expect(rowsOf(transaction)).toEqual(['Currency fee1.3%, included'])
        expect(hasCardPaymentRowsContent(transaction)).toBe(true)
    })

    it('adds the flat fee to what was settled, not to the hold', () => {
        const rows = rowsOf(payment({ paymentFeeUsd: '0.10', authAmount: '2000', settledAmount: '2450' }))
        expect(rows).toEqual(['Card payment fee$0.10', 'Total$24.60'])
    })

    it('writes a whole-dollar total without cents', () => {
        expect(rowsOf(payment({ paymentFeeUsd: '0.10', settledAmount: '2490' }))).toContain('Total$25')
    })

    it('adds the flat fee to the hold while the payment is pending', () => {
        rowsOf(payment({ paymentFeeUsd: '0.10', authAmount: '2000', settledAmount: null }))
        expect(screen.getByText('$20.10')).toBeInTheDocument()
    })
})
