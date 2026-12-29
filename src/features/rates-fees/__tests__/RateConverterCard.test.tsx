/** @jest-environment jsdom */
import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { SupportedExchangeCurrency } from '@/constants/exchange-currencies.consts'
import { IntlWrapper } from '@/test-utils/intl'
import type { FxFeeSchedule } from '@/utils/fx.utils'
import { RateConverterCard } from '../RateConverterCard'
import { FALLBACK_FEE_SCHEDULE, type RatesDirection } from '../rates-fees.utils'

jest.mock('next/image', () => ({ __esModule: true, default: () => null }))

beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn()
})

// Holds the currency like the screen's URL state does, so a pick re-renders the card.
function Harness({
    initial,
    direction,
    onSelect,
    feeSchedule = FALLBACK_FEE_SCHEDULE,
    amount = '100',
}: {
    initial: SupportedExchangeCurrency
    direction: RatesDirection
    onSelect: (currency: SupportedExchangeCurrency) => void
    feeSchedule?: FxFeeSchedule
    amount?: string
}) {
    const [currency, setCurrency] = useState(initial)
    return (
        <RateConverterCard
            currency={currency}
            direction={direction}
            amountInput={amount}
            onAmountChange={jest.fn()}
            onSwapDirection={jest.fn()}
            rateEntry={undefined}
            rateLoading={false}
            feeSchedule={feeSchedule}
            onSelectCurrency={(next) => {
                onSelect(next)
                setCurrency(next)
            }}
            ctaLabel="Try it"
            ctaDisabled={false}
            onCtaClick={jest.fn()}
        />
    )
}

const renderCard = (initial: SupportedExchangeCurrency, direction: RatesDirection) => {
    const onSelect = jest.fn()
    render(<Harness initial={initial} direction={direction} onSelect={onSelect} />, { wrapper: IntlWrapper })
    return onSelect
}

describe('RateConverterCard currency picker', () => {
    // Release 171 QA: tapping the EUR chip did nothing.
    it('opens the currency drawer from the chip and changes the currency on pick', async () => {
        const onSelect = renderCard('EUR', 'add')

        fireEvent.click(screen.getByRole('button', { name: 'Change currency, EUR' }))

        const dialog = screen.getByRole('dialog')
        expect(within(dialog).getByRole('heading', { name: 'Select currency' })).toBeInTheDocument()
        expect(within(dialog).getByRole('button', { name: /^EUR · / })).toHaveClass('bg-background-selection')
        expect(within(dialog).getByRole('button', { name: /^BRL · / })).not.toHaveClass('bg-background-selection')

        fireEvent.click(within(dialog).getByRole('button', { name: /^BRL · / }))

        expect(onSelect).toHaveBeenCalledWith('BRL')
        await waitFor(() => expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'closed'))
        // jsdom never ends the exit animation, so the page stays aria-hidden: read the chip by test id
        expect(screen.getByTestId('rates-currency-picker')).toHaveAccessibleName('Change currency, BRL')
    })

    // Withdrawing shows the local currency on the received side; the balance side stays USD.
    it('puts the picker on the received side when withdrawing, and only there', () => {
        renderCard('MXN', 'withdraw')

        expect(screen.getAllByTestId('rates-currency-picker')).toHaveLength(1)
        expect(screen.getByRole('button', { name: 'Change currency, MXN' })).toBeInTheDocument()
    })

    // With USD picked both sides read USD; the user must still be able to leave it.
    it('keeps the picker when USD is the chosen currency', () => {
        renderCard('USD', 'add')

        fireEvent.click(screen.getByRole('button', { name: 'Change currency, USD' }))

        expect(within(screen.getByRole('dialog')).getByRole('button', { name: /^EUR · / })).toBeInTheDocument()
    })
})

describe('RateConverterCard with the same-day ACH fee on (TASK-26216)', () => {
    const feeSchedule: FxFeeSchedule = {
        ...FALLBACK_FEE_SCHEDULE,
        bankTransfers: [
            {
                id: 'usd-ach-same-day-out',
                currency: 'USD',
                rails: ['ach_same_day'],
                direction: 'withdraw',
                flatFee: '5.00',
                payer: 'peanut',
            },
            ...FALLBACK_FEE_SCHEDULE.bankTransfers,
        ],
    }
    const renderUsd = (direction: 'add' | 'withdraw') =>
        render(
            <Harness initial="USD" direction={direction} onSelect={jest.fn()} feeSchedule={feeSchedule} amount="500" />,
            { wrapper: IntlWrapper }
        )

    it('does not name the withdrawal fee when dollars are added', () => {
        renderUsd('add')
        expect(screen.queryByText(/Same-day ACH/)).toBeNull()
    })

    it('names the price and never takes it off the estimate, whatever the order of the rows', () => {
        renderUsd('withdraw')
        expect(screen.getByText('ACH: $0 · Same-day ACH: $5 · Outgoing wire: $20')).toBeInTheDocument()
        expect(screen.getByTestId('rates-converted-output')).toHaveTextContent('500')
        expect(screen.queryByText('Flat fee')).toBeNull()
    })
})

it('names all three prices with a percentage and a same-day fee, and takes off the percentage alone', () => {
    const withdrawPctFee = '0.003'
    const feeSchedule: FxFeeSchedule = {
        ...FALLBACK_FEE_SCHEDULE,
        bankTransfers: [
            ...FALLBACK_FEE_SCHEDULE.bankTransfers.map((row) =>
                row.currency === 'USD' && row.direction === 'withdraw' ? { ...row, withdrawPctFee } : row
            ),
            {
                id: 'usd-ach-same-day-out',
                currency: 'USD',
                rails: ['ach_same_day'],
                direction: 'withdraw',
                flatFee: '5.00',
                withdrawPctFee,
                payer: 'peanut',
            },
        ],
    }
    render(
        <Harness initial="USD" direction="withdraw" onSelect={jest.fn()} feeSchedule={feeSchedule} amount="1000" />,
        {
            wrapper: IntlWrapper,
        }
    )
    expect(screen.getByText('ACH: 0.3% · Same-day ACH: $5 + 0.3% · Outgoing wire: $20 + 0.3%')).toBeInTheDocument()
    expect(screen.getByTestId('rates-converted-output')).toHaveTextContent('997')
    expect(screen.getByText('0.3% ($3)')).toBeInTheDocument()
})

describe('RateConverterCard with the USD payout fee on (TASK-26216)', () => {
    const feeSchedule: FxFeeSchedule = {
        ...FALLBACK_FEE_SCHEDULE,
        bankTransfers: FALLBACK_FEE_SCHEDULE.bankTransfers.map((row) =>
            row.id === 'usd-ach-out' ? { ...row, flatFee: '1', withdrawPctFee: '0.005' } : row
        ),
    }

    it('takes the flat part and the percentage off a USD withdrawal, and shows both', () => {
        render(<Harness initial="USD" direction="withdraw" onSelect={jest.fn()} feeSchedule={feeSchedule} />, {
            wrapper: IntlWrapper,
        })
        expect(screen.getByText('98.50')).toBeInTheDocument()
        expect(screen.getByText('0.5% ($0.50)')).toBeInTheDocument()
        expect(screen.getByText('$1')).toBeInTheDocument()
    })

    it.each([
        ['500', '500', '$0'],
        ['2000', '1,995', '$5'],
        // half a cent goes up before it comes off, as the API does
        ['1001', '1,000.99', '$0.01'],
    ])('charges only what is above the free month: %s', (amount, received, fee) => {
        const withFreeMonth: FxFeeSchedule = {
            ...feeSchedule,
            bankTransfers: feeSchedule.bankTransfers.map((row) =>
                row.id === 'usd-ach-out' ? { ...row, flatFee: '0', withdrawFreeMonthlyUsd: '1000.00' } : row
            ),
        }
        render(
            <Harness
                initial="USD"
                direction="withdraw"
                onSelect={jest.fn()}
                feeSchedule={withFreeMonth}
                amount={amount}
            />,
            { wrapper: IntlWrapper }
        )

        expect(screen.getByText(received)).toBeInTheDocument()
        expect(screen.getByText(fee)).toBeInTheDocument()
        // one line for the wire, so the button stays above the bottom bar
        expect(screen.getByText(/^Outgoing wire: \$\d+ more$/)).toBeInTheDocument()
        expect(screen.queryByText('Wire fee')).toBeNull()
    })

    it('names no withdrawal fee when dollars are added', () => {
        render(<Harness initial="USD" direction="add" onSelect={jest.fn()} feeSchedule={feeSchedule} amount="500" />, {
            wrapper: IntlWrapper,
        })
        expect(screen.queryByText(/0\.5%/)).toBeNull()
        expect(screen.queryByText(/Outgoing wire/)).toBeNull()
    })

    it.each([
        ['500', '500', false],
        ['1500', '1,496.50', true],
    ])('waives a fixed part inside the free month too: %s', (amount, received, charged) => {
        const withFreeMonth: FxFeeSchedule = {
            ...feeSchedule,
            bankTransfers: feeSchedule.bankTransfers.map((row) =>
                row.id === 'usd-ach-out' ? { ...row, withdrawFreeMonthlyUsd: '1000.00' } : row
            ),
        }
        render(
            <Harness
                initial="USD"
                direction="withdraw"
                onSelect={jest.fn()}
                feeSchedule={withFreeMonth}
                amount={amount}
            />,
            { wrapper: IntlWrapper }
        )

        expect(screen.getByText(received)).toBeInTheDocument()
        expect(screen.queryAllByText('$1')).toHaveLength(charged ? 1 : 0)
    })
})
