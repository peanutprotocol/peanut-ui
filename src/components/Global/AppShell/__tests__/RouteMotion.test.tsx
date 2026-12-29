import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import { render } from '@testing-library/react'
import { TabSlide } from '../TabSlide'
import { entrance, selectMotion, timing } from '../motion'

let mockPath = '/home'
jest.mock('next/navigation', () => ({
    usePathname: () => mockPath,
}))

it('cancels a menu entrance on immediate Back and on another tap without duplicating content', () => {
    const original = HTMLElement.prototype.animate
    const media = window.matchMedia
    const cancel = jest.fn()
    const animate = jest.fn(() => ({ cancel }))
    Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true })
    Object.defineProperty(window, 'matchMedia', {
        value: () => ({
            matches: true,
            addEventListener: jest.fn(),
            removeEventListener: jest.fn(),
        }),
    })
    try {
        mockPath = '/home/'
        const view = render(<TabSlide>Home</TabSlide>, { wrapper: withNuqsTestingAdapter() })
        mockPath = '/settings/'
        view.rerender(<TabSlide>Menu</TabSlide>)
        mockPath = '/settings/language/'
        view.rerender(<TabSlide>Language</TabSlide>)
        mockPath = '/settings/'
        view.rerender(<TabSlide>Menu</TabSlide>)
        expect(animate).toHaveBeenLastCalledWith(
            expect.objectContaining({ transform: ['translateX(-12px)', 'none'] }),
            expect.anything()
        )
        mockPath = '/home/'
        view.rerender(<TabSlide>Home</TabSlide>)
        expect(view.container.textContent).toBe('Home')
        expect(cancel).toHaveBeenCalledTimes(3)
        mockPath = '/card'
        view.rerender(<TabSlide>Card</TabSlide>)
        expect(view.container.textContent).toBe('Card')
        expect(cancel).toHaveBeenCalledTimes(4)
        expect(animate).toHaveBeenCalledTimes(4)
    } finally {
        Object.defineProperty(HTMLElement.prototype, 'animate', { value: original, configurable: true })
        Object.defineProperty(window, 'matchMedia', { value: media })
    }
})

it('lets only a change of step fade the flow', () => {
    const flow = { path: '/send', step: 'amount' }
    expect(entrance(flow, flow)).toBeNull()
    expect(entrance(flow, { ...flow, step: 'confirm' })).toBe('fade')
    expect(entrance({ path: '/home', step: null }, { path: '/card', step: null })).toBeNull()
})

it('keeps a valid style for navigation and ignores unknown links', () => {
    history.replaceState(null, '', '/home?motion=quiet')
    expect(selectMotion()).toBe('quiet')
    history.replaceState(null, '', '/settings?motion=constructor')
    expect(selectMotion()).toBe('quiet')
    sessionStorage.clear()
    expect(selectMotion()).toBe('glide')
})

it('converts minified seconds and unminified milliseconds to the same duration', () => {
    const root = document.documentElement
    for (const time of ['.5s', '500ms']) {
        root.style.setProperty('--transition-duration-slow', time)
        expect(timing('slow', 'settle').duration).toBe(500)
    }
    root.style.removeProperty('--transition-duration-slow')
})
