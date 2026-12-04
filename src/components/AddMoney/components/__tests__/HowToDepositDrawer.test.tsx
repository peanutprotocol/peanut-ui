/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import HowToDepositDrawer from '../HowToDepositDrawer'

// The sheet has no Close button (Aleks, 30 Nov 2026): a tap outside, a swipe, Escape or back closes it.
it('shows the steps without a Close button and closes on Escape', () => {
    const onClose = jest.fn()
    renderWithIntl(<HowToDepositDrawer visible onClose={onClose} />)

    expect(screen.getByRole('dialog', { name: en.addMoney.howToDeposit.title })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
})
