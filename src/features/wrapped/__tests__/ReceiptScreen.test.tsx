import '@testing-library/jest-dom'
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { ReceiptScreen } from '../ReceiptScreen'
import { quiet } from '../testFixtures'

jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))

const originalMatchMedia = window.matchMedia
const show = (total: number, printed: boolean) => {
    const onPrinted = jest.fn()
    const page = renderWithIntl(
        <section>
            <div data-scene="banana">
                <ReceiptScreen
                    facts={{ ...quiet, total, activeDays: 12 }}
                    printed={printed}
                    onPrinted={onPrinted}
                    synth={jest.fn()}
                />
            </div>
            <div />
        </section>
    )
    return { ...page, onPrinted }
}
const reduceMotion = (matches: boolean) => {
    window.matchMedia = jest.fn().mockReturnValue({
        matches,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
    })
}
afterEach(() => {
    window.matchMedia = originalMatchMedia
})

it('shows the exact number of moves and bananas, however long the receipt is', () => {
    reduceMotion(true)
    const { container } = show(1_000_000, true)
    expect(screen.getByText('1,000,000')).toBeInTheDocument()
    expect(screen.getByText('55,555.6 bananas long')).toBeInTheDocument()
    expect(screen.getByText('Even my receipt needs a receipt.')).toBeInTheDocument()
    expect(container.querySelectorAll('img')).toHaveLength(150)
})

it('skips the print when motion is reduced', () => {
    reduceMotion(true)
    expect(show(46, false).onPrinted).toHaveBeenCalledTimes(1)
})

it('prints first and keeps the running number from screen readers', () => {
    reduceMotion(false)
    const { container, onPrinted } = show(46, false)
    expect(onPrinted).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Your receipt' })).toBeInTheDocument()
    expect(screen.queryByText('Even my receipt needs a receipt.')).not.toBeInTheDocument()
    expect(container.querySelector('strong')?.closest('[aria-hidden]')).toBeInTheDocument()
})
