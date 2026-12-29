import '@testing-library/jest-dom'
import { act, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { Journey } from '../journey'
import { ReceiptScreen } from '../ReceiptScreen'
import { quiet } from '../testFixtures'

jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))

const originalMatchMedia = window.matchMedia
const show = (total: number, print: Journey['print']) => {
    const onPrinted = jest.fn()
    const synth = jest.fn()
    const page = (print: Journey['print']) => (
        <section>
            <div data-scene="banana">
                <ReceiptScreen
                    facts={{ ...quiet, total, activeDays: 12 }}
                    print={print}
                    onPrinted={onPrinted}
                    synth={synth}
                />
            </div>
            <div />
        </section>
    )
    const { container, rerender } = renderWithIntl(page(print))
    return { container, onPrinted, change: (print: Journey['print']) => rerender(page(print)) }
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
    jest.restoreAllMocks()
})

it('shows the exact number of moves and bananas, however long the receipt is', () => {
    reduceMotion(true)
    const { container } = show(1_000_000, 'done')
    expect(screen.getByText('1,000,000')).toBeInTheDocument()
    expect(screen.getByText('55,555.6 bananas long')).toBeInTheDocument()
    expect(screen.getByText('Even my receipt needs a receipt.')).toBeInTheDocument()
    expect(container.querySelectorAll('img')).toHaveLength(150)
})

it.each([
    { room: 400, scale: 1 },
    { room: 206, scale: 0.76 },
])('fits a card of 250 px into $room px', ({ room, scale }) => {
    reduceMotion(true)
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(room)
    jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(250)
    show(128, 'done')
    expect(screen.getByText('128').parentElement!.style.scale).toBe(String(scale))
})

it('skips the print when motion is reduced', () => {
    reduceMotion(true)
    expect(show(46, 'running').onPrinted).toHaveBeenCalledTimes(1)
})

it('prints first and keeps the running number from screen readers', () => {
    reduceMotion(false)
    const { container, onPrinted } = show(46, 'running')
    expect(onPrinted).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Your receipt' })).toBeInTheDocument()
    expect(screen.queryByText('Even my receipt needs a receipt.')).not.toBeInTheDocument()
    expect(container.querySelector('strong')?.closest('[aria-hidden]')).toBeInTheDocument()
})

it('holds the paper during a pause and loses none of it in the background', () => {
    reduceMotion(false)
    const frames: FrameRequestCallback[] = []
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame))
    let now = performance.now()
    const play = (time: number, frame = 16) =>
        act(() => {
            for (let left = time; left > 0; left -= frame) frames.pop()?.((now += frame))
        })
    const { container, onPrinted, change } = show(216, 'running')
    const number = () => Number(container.querySelector('strong')!.textContent)
    play(3000)
    const before = number()
    expect(before).toBeGreaterThan(0)
    change('held')
    play(20_000)
    expect(number()).toBe(before)
    change('running')
    play(60_000, 60_000)
    expect(number()).toBeLessThan(before + 20)
    expect(onPrinted).not.toHaveBeenCalled()
    play(10_000)
    expect(onPrinted).toHaveBeenCalledTimes(1)
})
