/**
 * Chip on ui#4778: "Increase limits" stays disabled while the request starts, so a second tap sends nothing.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import OverLimitButton from '../OverLimitButton'

const mockOpenSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }),
    useModalsContextOptional: () => undefined,
}))

it('two taps while the request starts send one request', () => {
    const onIncrease = jest.fn()
    const { rerender } = renderWithIntl(<OverLimitButton action="increase" onIncreaseLimits={onIncrease} />)
    fireEvent.click(screen.getByTestId('over-limit-action'))
    rerender(<OverLimitButton action="increase" onIncreaseLimits={onIncrease} loading />)
    fireEvent.click(screen.getByTestId('over-limit-action'))
    expect(onIncrease).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('over-limit-action')).toBeDisabled()
})

it('support opens the in-app support drawer', () => {
    renderWithIntl(<OverLimitButton action="support" />)
    fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
    expect(mockOpenSupport).toHaveBeenCalledTimes(1)
})

it.each([
    ['a refused request', { failed: true }, 'Could not start document verification. Please try again.'],
    ['a request that went in', { submitted: true }, 'Limit increase under review'],
])('says what happened after %s', (_, state, text) => {
    renderWithIntl(<OverLimitButton action="increase" onIncreaseLimits={jest.fn()} {...state} />)
    expect(screen.getByText(text)).toBeInTheDocument()
})
