import { act, render, screen } from '@testing-library/react'
import { HomeMotion, type HomeMemory } from '@/components/Global/AppShell/motion'
import { useOverlayVisibility } from '@/utils/overlay-visibility'
import { HomeMotionProvider } from '@/components/Global/AppShell/HomeMotionProvider'
import { BalanceAmount } from '../BalanceAmount'

let mockUserId: string | undefined
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockUserId && { user: { userId: mockUserId } } }),
}))

const amount = (memory: HomeMemory, value: string, hidden = false, settled = true) => (
    <HomeMotion.Provider value={memory}>
        <BalanceAmount value={value} hidden={hidden} settled={settled} />
    </HomeMotion.Provider>
)

describe('Home balance', () => {
    const animate = jest.fn(() => ({ cancel: jest.fn() }))
    const original = HTMLElement.prototype.animate
    const media = window.matchMedia
    beforeEach(() => {
        animate.mockClear()
        Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true })
        Object.defineProperty(window, 'matchMedia', {
            value: () => ({
                matches: true,
                addEventListener: jest.fn(),
                removeEventListener: jest.fn(),
            }),
        })
    })
    afterEach(() => {
        Object.defineProperty(HTMLElement.prototype, 'animate', { value: original, configurable: true })
        Object.defineProperty(window, 'matchMedia', { value: media })
    })

    it('remembers only the last visible amount across a trip away and interrupts on a newer update', () => {
        const memory = {}
        const first = render(amount(memory, '100'))
        first.rerender(amount(memory, '100'))
        first.rerender(amount(memory, '100', false, false))
        expect(animate).not.toHaveBeenCalled()
        first.unmount()
        const home = render(amount(memory, '75'))
        expect(screen.getByText('100')).toHaveAttribute('aria-hidden', 'true')
        expect(screen.getByText('75')).toHaveAttribute('aria-live', 'polite')
        home.rerender(amount(memory, '81'))
        expect(screen.queryByText('100')).toBeNull()
        expect(screen.queryByText('75')).toBeNull()
        expect(screen.getByText('81')).toBeVisible()
        expect(animate).toHaveBeenCalledTimes(2)
        for (const call of animate.mock.results) expect(call.value.cancel).toHaveBeenCalled()
    })

    it('never brings back an older total after Home has shown a different provisional amount', () => {
        const memory: HomeMemory = {}
        const home = render(amount(memory, '100'))
        home.rerender(amount(memory, '80', false, false))
        expect(home.container.textContent).toBe('80')
        home.rerender(amount(memory, '75'))
        expect(home.container.textContent).toBe('75')
        expect(animate).not.toHaveBeenCalled()
        home.rerender(amount(memory, '84'))
        expect(screen.getByText('75')).toHaveAttribute('aria-hidden', 'true')
        expect(screen.getByText('84')).toHaveAttribute('aria-live', 'polite')
    })

    it('does not replay a debit already visible before leaving Home', () => {
        const memory = {}
        const first = render(amount(memory, '100'))
        first.rerender(amount(memory, '80', false, false))
        expect(first.container.textContent).toBe('80')
        first.unmount()
        const home = render(amount(memory, '80'))
        expect(home.container.textContent).toBe('80')
        expect(animate).not.toHaveBeenCalled()
    })

    it('snaps if another update starts a wallet refresh during the first animation', () => {
        const memory: HomeMemory = {}
        const home = render(amount(memory, '100'))
        home.rerender(amount(memory, '90'))
        home.rerender(amount(memory, '90', false, false))
        home.rerender(amount(memory, '75'))
        expect(home.container.textContent).toBe('75')
        expect(memory.balance).toBe('75')
        expect(animate).toHaveBeenCalledTimes(2)
    })

    it('keeps Home across a separate payment layout but forgets it on account change and sign-out', () => {
        const session = (value?: string) => (
            <HomeMotionProvider>
                {value ? <BalanceAmount value={value} hidden={false} settled /> : <div>Payment</div>}
            </HomeMotionProvider>
        )
        mockUserId = 'first'
        const view = render(session('55'))
        view.rerender(session())
        view.rerender(session('32'))
        expect(screen.getByText('55')).toHaveAttribute('aria-hidden', 'true')
        expect(animate).toHaveBeenCalledTimes(2)
        mockUserId = 'second'
        view.rerender(session('6'))
        expect(view.container.textContent).toBe('6')
        mockUserId = undefined
        view.rerender(session())
        mockUserId = 'second'
        view.rerender(session('15'))
        expect(view.container.textContent).toBe('15')
        expect(animate).toHaveBeenCalledTimes(2)
    })

    it('waits until the tab returns and remembers the newly visible value', () => {
        const memory: HomeMemory = {}
        const visibility = jest.spyOn(document, 'visibilityState', 'get')
        const home = render(amount(memory, '100'))
        try {
            visibility.mockReturnValue('hidden')
            act(() => {
                document.dispatchEvent(new Event('visibilitychange'))
            })
            home.rerender(amount(memory, '75'))
            expect(memory.balance).toBe('100')
            expect(animate).not.toHaveBeenCalled()
            visibility.mockReturnValue('visible')
            act(() => {
                document.dispatchEvent(new Event('visibilitychange'))
            })
            expect(memory.balance).toBe('75')
            expect(screen.getByText('100')).toHaveAttribute('aria-hidden', 'true')
        } finally {
            visibility.mockRestore()
        }
    })

    it('waits for a drawer to close before showing the latest change', () => {
        function Drawer() {
            useOverlayVisibility(true)
            return null
        }
        const memory: HomeMemory = {}
        const home = render(amount(memory, '100'))
        const cover = render(<Drawer />)
        home.rerender(amount(memory, '80', false, false))
        home.rerender(amount(memory, '70'))
        expect(memory.balance).toBe('100')
        expect(animate).not.toHaveBeenCalled()
        cover.unmount()
        expect(memory.balance).toBe('70')
        expect(screen.getByText('100')).toHaveAttribute('aria-hidden', 'true')
        expect(screen.queryByText('80')).toBeNull()
    })

    it('clears the previous value on hide and never reveals it to another account', () => {
        const memory = {}
        const home = render(amount(memory, '35'))
        home.rerender(amount(memory, '49', true))
        expect(home.container).toHaveTextContent('****')
        expect(home.container).not.toHaveTextContent('35')
        home.rerender(amount(memory, '49'))
        home.rerender(amount({}, '81'))
        expect(screen.getByText('81')).toBeVisible()
        expect(animate).not.toHaveBeenCalled()
    })

    it('shows the final value immediately without Web Animations or with reduced motion', () => {
        const memory = {}
        const home = render(amount(memory, '10'))
        Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false }) })
        home.rerender(amount(memory, '20'))
        expect(home.container.textContent).toBe('20')
        Object.defineProperty(HTMLElement.prototype, 'animate', { value: undefined })
        home.rerender(amount(memory, '30'))
        expect(home.container.textContent).toBe('30')
        expect(animate).not.toHaveBeenCalled()
    })
})
