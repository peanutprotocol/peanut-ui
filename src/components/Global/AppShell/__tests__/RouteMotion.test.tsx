import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import { render } from '@testing-library/react'
import { TabSlide } from '../TabSlide'
import { HomeMotion, entrance, motionStyles, selectMotion, timing } from '../motion'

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
        const memory = {}
        const app = (page: string) => (
            <HomeMotion.Provider value={memory}>
                <TabSlide>{page}</TabSlide>
            </HomeMotion.Provider>
        )
        mockPath = '/home/'
        const view = render(app('Home'), { wrapper: withNuqsTestingAdapter() })
        mockPath = '/settings/'
        view.rerender(app('Menu'))
        mockPath = '/settings/language/'
        view.rerender(app('Language'))
        mockPath = '/settings/'
        view.rerender(app('Menu'))
        expect(animate).toHaveBeenLastCalledWith(
            expect.objectContaining({ transform: ['translateX(-12px)', 'none'] }),
            expect.anything()
        )
        mockPath = '/home/'
        view.rerender(app('Home'))
        expect(view.container.textContent).toBe('Home')
        expect(cancel).toHaveBeenCalledTimes(3)
        mockPath = '/card'
        view.rerender(app('Card'))
        expect(view.container.textContent).toBe('Card')
        expect(cancel).toHaveBeenCalledTimes(4)
        expect(animate).toHaveBeenCalledTimes(4)
    } finally {
        Object.defineProperty(HTMLElement.prototype, 'animate', { value: original, configurable: true })
        Object.defineProperty(window, 'matchMedia', { value: media })
    }
})

it.each([
    ['/home', '/history'],
    ['/home', '/home/wrapped'],
    ['/history', '/profile/statements'],
    ['/home', '/profile/backup'],
    ['/home', '/settings/verification'],
    ['/home', '/settings/verification/request'],
    ['/home', '/profile/accounts/additional'],
    ['/card', '/card/pin'],
    ['/card', '/card/limit'],
    ['/card', '/card/add-to-wallet'],
    ['/settings', '/badges'],
    ['/settings', '/home/wrapped'],
    ['/settings', '/profile/exchange-rate'],
    ['/settings', '/rewards'],
    ['/rewards', '/rewards/friends'],
    ['/rewards/friends', '/rewards/friends/circle'],
    ['/settings/verification', '/settings/verification/request'],
    ['/settings/verification', '/profile/accounts/additional'],
    ['/profile/about', '/profile/partners'],
])('opens %s → %s and reverses the movement on Back', (parent, child) => {
    const from = { path: parent, step: null }
    const to = { path: child, step: null }
    expect(entrance(from, to)).toBe('forward')
    expect(entrance(to, from)).toBe('back')
})

it('distinguishes exchange rate subpages from tabs and public profiles', () => {
    const rates = { path: '/profile/exchange-rate', step: null }
    const compare = { ...rates, step: 'compare' }
    expect(entrance(rates, compare)).toBe('forward')
    expect(entrance(compare, rates)).toBe('back')
    expect(entrance({ path: '/settings', step: null }, { path: '/profile/view', step: null })).toBeNull()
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

it('keeps Glide navigation for Pulse and persists only the chosen style in the tab', () => {
    try {
        expect(selectMotion('pulse')).toBe('pulse')
        expect(selectMotion(null)).toBe('pulse')
        const { menu, duration, ease, mark } = motionStyles.glide
        expect(motionStyles.pulse).toMatchObject({ menu, duration, ease, mark })
        expect(motionStyles.pulse.row).toBeLessThan(0)
        expect(motionStyles.pulse.balance).toBeGreaterThan(motionStyles.glide.balance)
    } finally {
        selectMotion('glide')
    }
})
