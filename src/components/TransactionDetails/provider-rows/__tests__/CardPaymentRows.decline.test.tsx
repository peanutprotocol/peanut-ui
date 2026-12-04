/**
 * CardPaymentRows — the decline reason row of a declined card payment.
 * A merchant block on a money-transfer, cash or wallet top-up MCC names the
 * rule (TASK-25099); other merchant blocks keep "This merchant isn't supported".
 */
import React from 'react'
import { render as rtlRender, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

jest.mock('@/components/Payment/PaymentInfoRow', () => ({
    PaymentInfoRow: ({ label, value }: { label: React.ReactNode; value: React.ReactNode }) => (
        <div data-testid="row">
            <span>{label}</span>
            <span>{value}</span>
        </div>
    ),
}))
jest.mock('next/image', () => ({ __esModule: true, default: () => <span /> }))

// import must come after jest.mock
import { CardPaymentRows } from '../CardPaymentRows'
import type { TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'

const render = (ui: React.ReactElement, options?: Omit<Parameters<typeof rtlRender>[1], 'wrapper'>) =>
    rtlRender(ui, { wrapper: IntlWrapper, ...options })

const CARD_PAYMENT_BASE = {
    merchantName: 'Savannah Taphouse',
    merchantCategory: null,
    merchantCity: null,
    merchantCountry: null,
    merchantMcc: null,
    merchantLogo: null,
    merchantId: null,
    localAmount: null,
    localCurrency: null,
    declineReason: null,
    declineCategory: null,
    cancellationReason: null,
    parentRainTxId: null,
    rainTransactionId: 'rain-tx-1',
    isRefund: false,
    dispute: null,
}

function makeTransaction(cardPayment: Record<string, unknown>): TransactionDetails {
    return {
        status: 'failed',
        extraDataForDrawer: { cardPayment: { ...CARD_PAYMENT_BASE, ...cardPayment } },
    } as unknown as TransactionDetails
}

describe('CardPaymentRows — decline reason', () => {
    test('a blocked wallet top-up names the rule', () => {
        render(
            <CardPaymentRows
                group="trace"
                transaction={makeTransaction({
                    declineReason: 'blocked mcc',
                    declineCategory: 'other',
                    merchantMcc: '6540',
                })}
            />
        )
        expect(screen.getByText('Decline reason')).toBeInTheDocument()
        expect(
            screen.getByText("This card can't pay for money transfers, wallet top-ups or cash-like purchases.")
        ).toBeInTheDocument()
    })

    test('a blocked tobacco store keeps the merchant line', () => {
        render(
            <CardPaymentRows
                group="trace"
                transaction={makeTransaction({
                    declineReason: 'block transaction from high-risk merchant category codes [v3',
                    declineCategory: 'other',
                    merchantMcc: '5993',
                })}
            />
        )
        expect(screen.getByText("This merchant isn't supported")).toBeInTheDocument()
    })

    test('account credit limit exceeded shows "Not enough balance"', () => {
        render(
            <CardPaymentRows
                group="trace"
                transaction={makeTransaction({
                    declineReason: 'account credit limit exceeded',
                    declineCategory: 'insufficient_balance',
                })}
            />
        )
        expect(screen.getByText('Decline reason')).toBeInTheDocument()
        expect(screen.getByText('Not enough balance')).toBeInTheDocument()
        expect(screen.queryByText(/account credit limit exceeded/i)).not.toBeInTheDocument()
    })

    test('wallet allowance insufficient is never relabelled as low balance, even with legacy category', () => {
        render(
            <CardPaymentRows
                group="trace"
                transaction={makeTransaction({
                    declineReason: 'wallet allowance insufficient',
                    declineCategory: 'insufficient_balance',
                })}
            />
        )
        expect(screen.getByText('Transaction declined')).toBeInTheDocument()
        expect(screen.queryByText('Not enough balance')).not.toBeInTheDocument()
    })

    test.each([
        ['card spending limit exceeded', 'limit_too_low', 'Card limit reached. Increase the limit'],
        ['card locked', 'other', 'Card locked'],
        ['cvv2 match fail', 'other', 'Transaction declined'],
        ['card canceled', 'other', 'Transaction declined'],
    ] as const)('non-balance decline %s keeps its own copy', (declineReason, declineCategory, expectedCopy) => {
        render(
            <CardPaymentRows
                group="trace"
                transaction={makeTransaction({
                    declineReason,
                    declineCategory,
                })}
            />
        )
        expect(screen.getByText(expectedCopy)).toBeInTheDocument()
        expect(screen.queryByText('Not enough balance')).not.toBeInTheDocument()
    })
})
