/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import type { FxFeeSchedule } from '@/utils/fx.utils'
import { FeesScheduleView } from '../FeesScheduleView'
import { FALLBACK_FEE_SCHEDULE } from '../rates-fees.utils'

jest.mock('@/components/Global/DocsLink', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

const withRows = (patch: (row: FxFeeSchedule['bankTransfers'][number]) => object): FxFeeSchedule => ({
    ...FALLBACK_FEE_SCHEDULE,
    bankTransfers: FALLBACK_FEE_SCHEDULE.bankTransfers.map((row) => ({ ...row, ...patch(row) })),
})

const SAME_DAY_FEE_SCHEDULE: FxFeeSchedule = {
    ...FALLBACK_FEE_SCHEDULE,
    bankTransfers: [
        ...FALLBACK_FEE_SCHEDULE.bankTransfers,
        {
            id: 'usd-ach-same-day-out',
            currency: 'USD',
            rails: ['ach_same_day'],
            direction: 'withdraw',
            flatFee: '5.00',
            minAmount: '6.00',
            payer: 'peanut',
        },
    ],
}

const renderFees = (schedule: FxFeeSchedule, source: 'api' | 'loading' | 'unavailable' = 'api') =>
    render(<FeesScheduleView schedule={schedule} source={source} />, { wrapper: IntlWrapper })

describe('FeesScheduleView', () => {
    it('groups the free local rails on one $0 row while none is paused', () => {
        renderFees(FALLBACK_FEE_SCHEDULE)
        expect(screen.getByText('GBP · MXN · COP · ARS')).toBeInTheDocument()
        expect(screen.queryByText('Paused')).not.toBeInTheDocument()
    })

    it('leaves a paused rail out (COP, Nov 2026)', () => {
        renderFees(withRows((row) => (row.id === 'cop-local' ? { paused: true } : {})))
        expect(screen.getByText('GBP · MXN · ARS')).toBeInTheDocument()
        expect(screen.queryByText(/COP/)).toBeNull()
    })

    it('names what a small withdrawal pays on top, only while the table has it', () => {
        const label = 'Withdrawals below $100 in USD, EUR, GBP, MXN, COP'
        const { unmount } = renderFees(FALLBACK_FEE_SCHEDULE)
        expect(screen.queryByText(label)).toBeNull()
        unmount()
        renderFees(
            withRows((row) =>
                row.direction === 'deposit' ? {} : { withdrawSmallPayout: { feeUsd: '1.00', belowUsd: '100.00' } }
            )
        )
        expect(screen.getByText(label).closest('.ds-data-row')).toHaveTextContent('+$1')
    })

    const usdRows = () =>
        Array.from(
            screen.getByText('To a US bank').closest('.ds-data-row-group')!.querySelectorAll('.ds-data-row'),
            (row) => row.textContent
        )

    it('reads as free while no fee is set, with the wire on top', () => {
        renderFees(FALLBACK_FEE_SCHEDULE)
        expect(usdRows()).toEqual(['To a US bank$0', 'Wire+$20'])
    })

    it('groups same day and wire under the percentage they come on top of', () => {
        renderFees({
            ...SAME_DAY_FEE_SCHEDULE,
            bankTransfers: SAME_DAY_FEE_SCHEDULE.bankTransfers.map((row) =>
                row.currency === 'USD' && row.direction === 'withdraw' ? { ...row, withdrawPctFee: '0.003' } : row
            ),
        })
        expect(usdRows()).toEqual(['To a US bank0.3%', 'Same day+$5', 'Wire+$20'])
    })

    it('reads the USD wire fee from the schedule, not a fixed $20', () => {
        renderFees(withRows((row) => (row.id === 'usd-wire-out' ? { flatFee: '25.00' } : {})))
        expect(usdRows()).toContain('Wire+$25')
    })

    it.each([
        ['Bank transfers and Pix', /the cost is already in the rate\.$/],
        ['Peanut Card (Visa)', /Visa may apply its own exchange rate/],
        ['Crypto withdrawals', /Other tokens convert at market rate/],
    ])('%s: the small print is one tap away, not under the table', (title, note) => {
        renderFees(FALLBACK_FEE_SCHEDULE)
        expect(screen.queryByText(note)).toBeNull()
        const header = screen.getByRole('heading', { name: title }).parentElement!
        fireEvent.click(within(header).getByRole('button', { name: 'More info' }))
        expect(screen.getByRole('tooltip')).toHaveTextContent(note)
    })

    it('says in the same tooltip what is free each month', () => {
        renderFees(
            withRows((row) =>
                row.id === 'usd-ach-out' ? { withdrawPctFee: '0.005', withdrawFreeMonthlyUsd: '1000.00' } : {}
            )
        )
        fireEvent.click(screen.getAllByRole('button', { name: 'More info' })[0])
        expect(screen.getByRole('tooltip')).toHaveTextContent('no 0.5% fee on the first $1,000 a month')
    })

    describe('the card fees (TASK-26402)', () => {
        const cardRows = () =>
            Array.from(
                screen
                    .getByRole('heading', { name: 'Peanut Card (Visa)' })
                    .parentElement!.parentElement!.querySelectorAll('.ds-data-row'),
                (row) => row.textContent
            )
        const withCard = (card: Partial<FxFeeSchedule['card']>): FxFeeSchedule => ({
            ...FALLBACK_FEE_SCHEDULE,
            card: { ...FALLBACK_FEE_SCHEDULE.card, ...card },
        })
        const CURRENCY_FEE = { currencyFeePct: '0.013', currencyFeePeanutPct: '0.003' }

        it('reads as today while they are off', () => {
            renderFees(FALLBACK_FEE_SCHEDULE)
            expect(cardRows()).toEqual(['Issuance, monthly fee and adding money$0', 'Card payments0%'])
        })

        it('states both, and who gets what in the tooltip', () => {
            renderFees(withCard({ ...CURRENCY_FEE, paymentFeeUsd: '0.10' }))
            expect(cardRows()).toEqual([
                'Issuance, monthly fee and adding money$0',
                'Card payments$0.10',
                'Payments in another currency+1.3%',
            ])
            const header = screen.getByRole('heading', { name: 'Peanut Card (Visa)' }).parentElement!
            fireEvent.click(within(header).getByRole('button', { name: 'More info' }))
            expect(screen.getByRole('tooltip')).toHaveTextContent('1% for Visa, 0.3% for Peanut.')
        })

        it('states the currency fee alone', () => {
            renderFees(withCard(CURRENCY_FEE))
            expect(cardRows()).toContain('Card payments$0')
            expect(cardRows()).toContain('Payments in another currency+1.3%')
        })

        it('states no price for payments when the schedule could not be read', () => {
            renderFees(withCard({ ...CURRENCY_FEE, paymentFeeUsd: '0.10' }), 'unavailable')
            expect(cardRows()).toEqual(['Issuance, monthly fee and adding money$0'])
        })

        it('states no price for payments before the schedule is read', () => {
            renderFees(FALLBACK_FEE_SCHEDULE, 'loading')
            expect(screen.queryByText('0%')).toBeNull()
        })
    })
})
