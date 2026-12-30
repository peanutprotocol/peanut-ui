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

const tab = (name: string) => screen.getByRole('tab', { name })
const pick = (name: string) => {
    fireEvent.mouseDown(tab(name))
    fireEvent.click(tab(name))
}

describe('UsdPayoutSpeedChoice', () => {
    it('names the tabs ACH and Wire, never with an amount', () => {
        renderWithIntl(<Harness />)
        expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual(['ACH', 'Wire'])
        pick('Wire')
        expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual(['ACH', 'Wire'])
    })

    it('keeps the same-day choice while the wire is selected', () => {
        renderWithIntl(<Harness />)
        pick('Wire')
        expect(tab('Wire')).toHaveAttribute('aria-selected', 'true')
        expect(screen.queryByRole('switch')).toBeNull()
        pick('ACH')
        expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    })

    it.each([
        ['the fee is off', '0.00', '0.00'],
        ['both cost the same', '0.30', '0.30'],
        ['a lost answer left same day the cheaper one', '0.25', '0.00'],
    ])('shows no price at the switch when %s', (_, achFee, sameDayFee) => {
        renderWithIntl(
            <Harness options={[{ ...OPTIONS[0], feeUsd: achFee }, { ...OPTIONS[1], feeUsd: sameDayFee }, OPTIONS[2]]} />
        )
        expect(screen.getByRole('switch', { name: 'Same day' })).toBeInTheDocument()
        expect(screen.queryByText(/\$/)).toBeNull()
    })

    describe('while same day costs more than standard ACH', () => {
        const priced = (block: UsdPayoutSpeedOption['block'] = null): UsdPayoutSpeedOption[] => [
            { speed: 'ach', feeUsd: '0.30', minimumUsd: '1.00', hasPayoutFee: true, block: null },
            { speed: 'ach_same_day', feeUsd: '5.30', minimumUsd: '6.02', hasPayoutFee: true, block },
            { speed: 'wire', feeUsd: '20.30', minimumUsd: '21.06', hasPayoutFee: true, block: null },
        ]

        it('shows what it adds, the same before and after the switch', () => {
            renderWithIntl(<Harness initial="ach" options={priced()} />)
            const toggle = screen.getByRole('switch', { name: 'Same day +$5' })
            expect(toggle).toHaveAttribute('aria-checked', 'false')
            expect(screen.getByText('+$5')).toBeInTheDocument()

            fireEvent.click(toggle)
            expect(toggle).toHaveAttribute('aria-checked', 'true')
            expect(screen.getByText('+$5')).toBeInTheDocument()
            expect(screen.getByText('Same or next business day')).toBeInTheDocument()
        })

        it('cannot be switched on for an amount that does not cover it, and says what does', () => {
            renderWithIntl(<Harness initial="ach" options={priced('belowMinimum')} />)
            expect(screen.getByRole('switch', { name: 'Same day +$5' })).toBeDisabled()
            expect(screen.getByText('Same day needs at least $6.02.')).toBeInTheDocument()
        })
    })

    it('disables a wire that the amount does not cover, and says what does', () => {
        renderWithIntl(<Harness options={[OPTIONS[0], OPTIONS[1], { ...OPTIONS[2], block: 'belowMinimum' }]} />)
        expect(tab('Wire')).toBeDisabled()
        expect(screen.getByText('Wire needs at least $21.')).toBeInTheDocument()
    })

    it('shows nothing, not an empty heading, when standard ACH is the only speed', () => {
        renderWithIntl(<Harness options={[{ ...OPTIONS[0], feeUsd: null }]} />)
        expect(screen.queryByRole('heading', { name: 'Send by' })).toBeNull()
    })

    it('shows no price for a fee that is unknown', () => {
        renderWithIntl(<Harness options={[{ ...OPTIONS[0], feeUsd: null }, OPTIONS[1], OPTIONS[2]]} />)
        expect(screen.getByRole('switch', { name: 'Same day' })).toBeInTheDocument()
    })
})
