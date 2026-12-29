import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { Gift } from '../Gift'

it('keeps the focus on mouse down: Safari on a Mac would drop it, and the blur ends the hold', () => {
    renderWithIntl(<Gift heading="Your 2026" range="" onOpen={jest.fn()} onPop={jest.fn()} />)
    for (const target of screen.getAllByRole('button', { name: 'Hold to shake' }))
        expect(fireEvent.mouseDown(target)).toBe(false)
})
