import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { UsdPayoutSpeedChoice } from '../UsdPayoutSpeedChoice'
import type { UsdPayoutSpeed, UsdPayoutSpeedOption } from '../../usd-payout-speed'

// after a lost answer the flow keeps the fee it sent for that speed, and the other speeds show the new read
const OPTIONS: UsdPayoutSpeedOption[] = [
    { speed: 'ach', feeUsd: '0.25', minimumUsd: '1.00', hasPayoutFee: true, block: null },
    { speed: 'ach_same_day', feeUsd: '0.00', minimumUsd: '1.00', hasPayoutFee: true, block: null },
    { speed: 'wire', feeUsd: '20.25', minimumUsd: '21.00', hasPayoutFee: true, block: null },
]

const Harness = ({
    options = OPTIONS,
    initial = 'ach_same_day',
}: {
    options?: UsdPayoutSpeedOption[]
    initial?: UsdPayoutSpeed
}) => {
    const [selected, setSelected] = React.useState<UsdPayoutSpeed>(initial)
    return <UsdPayoutSpeedChoice options={options} selected={selected} onSelect={setSelected} />
}

const achTab = () => screen.getByRole('tab', { name: /^ACH/ })

describe('UsdPayoutSpeedChoice — the ACH tab shows the fee of the ACH speed in use', () => {
    it('follows the same-day toggle, and keeps its choice while the wire is selected', () => {
        renderWithIntl(<Harness />)
        expect(achTab()).toHaveTextContent('ACH (free)')

        const wire = screen.getByRole('tab', { name: /^Wire/ })
        fireEvent.mouseDown(wire)
        fireEvent.click(wire)
        expect(wire).toHaveAttribute('aria-selected', 'true')
        expect(achTab()).toHaveTextContent('ACH (free)')

        fireEvent.mouseDown(achTab())
        fireEvent.click(achTab())
        fireEvent.click(screen.getByRole('switch', { name: 'Same day' }))
        expect(achTab()).toHaveTextContent('ACH ($0.25)')
    })

    describe('while same-day ACH has a fee', () => {
        const priced = (block: UsdPayoutSpeedOption['block'] = null): UsdPayoutSpeedOption[] => [
            { speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', hasPayoutFee: true, block: null },
            { speed: 'ach_same_day', feeUsd: '5.00', minimumUsd: '6.00', hasPayoutFee: true, block },
            { speed: 'wire', feeUsd: '20.00', minimumUsd: '21.00', hasPayoutFee: true, block: null },
        ]

        it('shows the price next to the toggle before it is switched on, and in the tab after', () => {
            renderWithIntl(<Harness initial="ach" options={priced()} />)
            const toggle = screen.getByRole('switch', { name: 'Same day ($5)' })
            expect(toggle).toHaveAttribute('aria-checked', 'false')
            expect(screen.getByText('Same day ($5)')).toBeInTheDocument()
            expect(achTab()).toHaveTextContent('ACH (free)')

            fireEvent.click(toggle)
            expect(achTab()).toHaveTextContent('ACH ($5)')
        })

        it('cannot be switched on for an amount that does not cover it, and says what does', () => {
            renderWithIntl(<Harness initial="ach" options={priced('belowMinimum')} />)
            expect(screen.getByRole('switch', { name: 'Same day ($5)' })).toBeDisabled()
            expect(screen.getByText('Same day needs at least $6.')).toBeInTheDocument()
            expect(achTab()).toHaveTextContent('ACH (free)')
        })
    })

    it('shows nothing, not an empty heading, when standard ACH is the only speed', () => {
        renderWithIntl(<Harness options={[{ ...OPTIONS[0], feeUsd: null }]} />)
        expect(screen.queryByRole('heading', { name: 'Send by' })).toBeNull()
    })

    it('shows no price for a fee that is unknown', () => {
        renderWithIntl(<Harness options={[{ ...OPTIONS[1], feeUsd: null }, OPTIONS[2]]} />)
        expect(achTab()).toHaveTextContent('ACH (-)')
    })
})
