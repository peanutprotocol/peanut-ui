import { act, render, screen } from '@testing-library/react'
import { HomeMotion, selectMotion, type HomeMemory } from '@/components/Global/AppShell/motion'
import { useOverlayVisibility } from '@/utils/overlay-visibility'
import { HomeMotionProvider } from '@/components/Global/AppShell/HomeMotionProvider'
import { BalanceAmount } from '../BalanceAmount'

let mockUserId: string | undefined
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockUserId && { user: { userId: mockUserId } } }),
}))

const amount = (memory: HomeMemory, value: string, hidden = false, settled = true) => (
    <HomeMotion.Provider value={memory}>
        <BalanceAmount
            value={value}
            units={hidden ? undefined : BigInt(value.replace(/[^0-9]/g, ''))}
            hidden={hidden}
            settled={settled}
        />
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

    it.each([
        ['186.75', '168.25', 18675n, 16825n, '-100%'],
        ['168,25', '168,30', 16825n, 16830n, '100%'],
        ['999.99', '1,000.00', 99999n, 100000n, '100%'],
    ] as const)(
        'rolls %s to %s in the direction of the real change in Pulse',
        (from, to, oldUnits, newUnits, direction) => {
            selectMotion('pulse')
            try {
                const memory = {}
                const frame = (value: string, units: bigint) => (
                    <HomeMotion.Provider value={memory}>
                        <BalanceAmount hidden={false} settled value={value} units={units} />
                    </HomeMotion.Provider>
                )
                const view = render(frame(from, oldUnits))
                view.rerender(frame(to, newUnits))
                const live = view.container.querySelector('[aria-live]')!
                expect(live).toHaveTextContent(to)
                expect(animate).toHaveBeenCalledTimes(2)
                expect(animate).toHaveBeenLastCalledWith(
                    expect.objectContaining({ transform: ['translateY(' + direction + ')', 'none'] }),
                    expect.anything()
                )
                if (from[0] === to[0]) {
                    const moving = animate.mock.contexts[1] as unknown as HTMLElement
                    expect(moving.textContent).toBe(to.slice(from.split('').findIndex((digit, i) => digit !== to[i])))
                }
                const finished = animate.mock.results[1].value
                act(() => finished.onfinish())
                expect(live).toBeVisible()
                expect(view.container.textContent).toBe(to)
                expect(view.container.querySelector('[aria-hidden]')).toBeEmptyDOMElement()
            } finally {
                selectMotion('glide')
            }
        }
    )

    it('discards the whole moving number when Pulse is interrupted or hidden', () => {
        selectMotion('pulse')
        try {
            const memory: HomeMemory = {}
            const view = render(amount(memory, '125.75'))
            view.rerender(amount(memory, '124.75'))
            view.rerender(amount(memory, '129.00'))
            expect(view.container.textContent).toBe('129.00')
            expect(view.container.querySelector('[aria-live]')).toBeVisible()
            expect(animate).toHaveBeenCalledTimes(2)
            view.rerender(amount(memory, '128.00'))
            view.rerender(amount(memory, '128.00', true))
            expect(view.container.textContent).toBe('****')
            expect(memory.balance).toBeUndefined()
            for (const call of animate.mock.results) expect(call.value.cancel).toHaveBeenCalled()
        } finally {
            selectMotion('glide')
        }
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
        expect(memory.balance?.text).toBe('75')
        expect(animate).toHaveBeenCalledTimes(2)
    })

    it('keeps Home across a separate payment layout but forgets it on account change and sign-out', () => {
        const session = (value?: string) => (
            <HomeMotionProvider>
                {value ? (
                    <BalanceAmount value={value} units={BigInt(value)} hidden={false} settled />
                ) : (
                    <div>Payment</div>
                )}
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
            expect(memory.balance?.text).toBe('100')
            expect(animate).not.toHaveBeenCalled()
            visibility.mockReturnValue('visible')
            act(() => {
                document.dispatchEvent(new Event('visibilitychange'))
            })
            expect(memory.balance?.text).toBe('75')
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
        expect(memory.balance?.text).toBe('100')
        expect(animate).not.toHaveBeenCalled()
        cover.unmount()
        expect(memory.balance?.text).toBe('70')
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
