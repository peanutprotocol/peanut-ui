/** @jest-environment jsdom */
import { render, screen } from '@testing-library/react'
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

const renderFees = (schedule: FxFeeSchedule) =>
    render(<FeesScheduleView schedule={schedule} />, { wrapper: IntlWrapper })

describe('FeesScheduleView', () => {
    it('groups the free local rails on one $0 row while none is paused', () => {
        renderFees(FALLBACK_FEE_SCHEDULE)
        expect(screen.getByText('GBP · MXN · COP · ARS')).toBeInTheDocument()
        expect(screen.queryByText('Paused')).not.toBeInTheDocument()
    })

    it('shows a paused rail as Paused, outside the $0 row (COP, Nov 2026)', () => {
        renderFees(withRows((row) => (row.id === 'cop-local' ? { paused: true } : {})))
        expect(screen.getByText('GBP · MXN · ARS')).toBeInTheDocument()
        expect(screen.getByText('COP')).toBeInTheDocument()
        expect(screen.getByText('Paused')).toBeInTheDocument()
    })

    it('gives same-day ACH its own row only while the schedule states one', () => {
        const { unmount } = renderFees(FALLBACK_FEE_SCHEDULE)
        expect(screen.queryByText('USD · Same-day ACH (out)')).not.toBeInTheDocument()
        unmount()

        renderFees(SAME_DAY_FEE_SCHEDULE)
        expect(screen.getByText('USD · ACH').closest('.ds-data-row')).toHaveTextContent('$0')
        expect(screen.getByText('USD · Same-day ACH (out)').closest('.ds-data-row')).toHaveTextContent('$5')
        expect(screen.getByText('USD · Wire (out)').closest('.ds-data-row')).toHaveTextContent('$20')
    })

    it('reads the USD wire fee from the schedule, not a fixed $20', () => {
        renderFees(withRows((row) => (row.id === 'usd-wire-out' ? { flatFee: '25.00' } : {})))
        expect(screen.getByText('$25')).toBeInTheDocument()
        expect(screen.queryByText('$20')).not.toBeInTheDocument()
        // ACH is a withdrawal rail here; FedNow only brings money in
        expect(screen.getByText('USD · ACH')).toBeInTheDocument()
    })
})
