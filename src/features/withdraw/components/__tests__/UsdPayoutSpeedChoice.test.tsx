import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { UsdPayoutSpeedChoice } from '../UsdPayoutSpeedChoice'
import type { UsdPayoutSpeed, UsdPayoutSpeedOption } from '../../usd-payout-speed'

// after a lost answer the flow keeps the fee it sent for that speed, and the other speeds show the new read
const OPTIONS: UsdPayoutSpeedOption[] = [
    { speed: 'ach', feeUsd: '0.25', minimumUsd: '1.00', block: null },
    { speed: 'ach_same_day', feeUsd: '0.00', minimumUsd: '1.00', block: null },
    { speed: 'wire', feeUsd: '20.25', minimumUsd: '21.00', block: null },
]

const Harness = ({ options = OPTIONS }: { options?: UsdPayoutSpeedOption[] }) => {
    const [selected, setSelected] = React.useState<UsdPayoutSpeed>('ach_same_day')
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

    it('shows nothing, not an empty heading, when standard ACH is the only speed', () => {
        renderWithIntl(<Harness options={[{ ...OPTIONS[0], feeUsd: null }]} />)
        expect(screen.queryByRole('heading', { name: 'Send by' })).toBeNull()
    })

    it('shows no price for a fee that is unknown', () => {
        renderWithIntl(<Harness options={[{ ...OPTIONS[1], feeUsd: null }, OPTIONS[2]]} />)
        expect(achTab()).toHaveTextContent('ACH (-)')
    })
})
