/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { BackupFaqDrawers } from '../BackupFaqDrawers'

// The sheets have no Close button (Aleks, 30 Nov 2026): a tap outside, a swipe, Escape or back closes them.
describe('backup FAQ sheets', () => {
    it.each(['lose-phone', 'change-phone', 'export-keys'] as const)(
        '%s has no Close button and closes on Escape',
        (faq) => {
            const onClose = jest.fn()
            renderWithIntl(<BackupFaqDrawers active={faq} onClose={onClose} platform="ios" />)

            expect(screen.getByRole('dialog')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
            fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
            expect(onClose).toHaveBeenCalledTimes(1)
        }
    )
})
