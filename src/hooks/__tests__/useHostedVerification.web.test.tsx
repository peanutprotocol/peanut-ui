/** @jest-environment jsdom */
jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * Web launch leg: the tab is reserved inside the click and navigated once the
 * link lands. A tab Safari hands back already cross-origin cannot be detached,
 * so the launch must fall back to this tab rather than throw out of the click.
 */
import { act, renderHook } from '@testing-library/react'
import { refreshKycState, startHostedVerification } from '@/app/actions/sumsub'
import { useHostedVerification } from '../useHostedVerification'

const HOSTED_URL = 'https://bridge.withpersona.com/verify'

const mockFetchUser = jest.fn(() => Promise.resolve())
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ fetchUser: mockFetchUser }) }))
jest.mock('@/app/actions/sumsub', () => ({
    startHostedVerification: jest.fn(() => Promise.resolve({ url: 'https://bridge.withpersona.com/verify' })),
    refreshKycState: jest.fn(() => Promise.resolve({ expedited: true })),
}))
jest.mock('@/hooks/useSubmissionWindow', () => ({ markSubmitted: jest.fn() }))
jest.mock('@/utils/capacitor', () => ({
    isNativeBridge: () => false,
    openExternalUrl: jest.fn(),
    IN_APP_BROWSER_CLOSED_EVENT: 'peanut:in-app-browser-closed',
}))

describe('useHostedVerification (web)', () => {
    const original = window.location
    let assign: jest.Mock

    beforeEach(() => {
        jest.clearAllMocks()
        assign = jest.fn()
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: {
                ...original,
                set href(url: string) {
                    assign(url)
                },
            },
        })
    })

    afterEach(() => {
        Object.defineProperty(window, 'location', { configurable: true, value: original })
        jest.restoreAllMocks()
    })

    it('navigates the reserved, detached tab once the link lands', async () => {
        const tab = { opener: {} as unknown, closed: false, close: jest.fn(), location: { href: '' } }
        jest.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
        const hook = renderHook(() => useHostedVerification('bridge-hosted'))

        await act(async () => {
            await hook.result.current.start()
        })

        expect(tab.opener).toBeNull()
        expect(tab.location.href).toBe(HOSTED_URL)
        expect(assign).not.toHaveBeenCalled()
    })

    it('falls back to this tab when the reserved tab cannot be detached', async () => {
        const tab = {
            closed: false,
            close: jest.fn(),
            location: { href: '' },
            set opener(_value: unknown) {
                throw new DOMException('Blocked a frame from accessing a cross-origin frame.', 'SecurityError')
            },
        }
        jest.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
        const hook = renderHook(() => useHostedVerification('bridge-hosted'))

        await act(async () => {
            await hook.result.current.start()
        })

        expect(tab.close).toHaveBeenCalled()
        expect(tab.location.href).toBe('')
        expect(assign).toHaveBeenCalledWith(HOSTED_URL)
        expect(hook.result.current.isStarting).toBe(false)
        expect(hook.result.current.error).toBeNull()
    })

    it('falls back to this tab when the browser refuses to navigate the reserved tab (TASK-22169)', async () => {
        const tab = {
            opener: {} as unknown,
            closed: false,
            close: jest.fn(),
            location: {
                set href(_url: string) {
                    throw new DOMException('Navigation is blocked.', 'SecurityError')
                },
            },
        }
        jest.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
        jest.spyOn(console, 'warn').mockImplementation(() => undefined)
        const hook = renderHook(() => useHostedVerification('bridge-hosted'))

        await act(async () => {
            await hook.result.current.start()
        })

        expect(tab.close).toHaveBeenCalled()
        expect(assign).toHaveBeenCalledWith(HOSTED_URL)
        expect(hook.result.current.error).toBeNull()
    })

    it('opens no page when Bridge owes nothing, and waits for the result as after a return', async () => {
        jest.useFakeTimers()
        const tab = { opener: {} as unknown, closed: false, close: jest.fn(), location: { href: '' } }
        jest.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
        jest.mocked(startHostedVerification).mockResolvedValueOnce({ nothingOwed: true })
        const hook = renderHook(() => useHostedVerification('bridge-hosted'))

        await act(async () => {
            await hook.result.current.start()
        })

        expect(tab.close).toHaveBeenCalled()
        expect(tab.location.href).toBe('')
        expect(assign).not.toHaveBeenCalled()
        expect(hook.result.current.error).toBeNull()
        expect(hook.result.current.isSettling).toBe(true)
        expect(refreshKycState).toHaveBeenCalled()
        expect(mockFetchUser).toHaveBeenCalled()
        jest.useRealTimers()
    })

    it('opens the settle window and calls onRefresh when rain-hosted answers nothingOwed', async () => {
        jest.useFakeTimers()
        const onRefresh = jest.fn()
        const tab = { opener: {} as unknown, closed: false, close: jest.fn(), location: { href: '' } }
        jest.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
        jest.mocked(startHostedVerification).mockResolvedValueOnce({ nothingOwed: true })
        const hook = renderHook(() => useHostedVerification('rain-hosted', { taskPending: true, onRefresh }))

        await act(async () => {
            await hook.result.current.start()
        })

        expect(tab.close).toHaveBeenCalled()
        expect(assign).not.toHaveBeenCalled()
        expect(hook.result.current.error).toBeNull()
        expect(hook.result.current.isSettling).toBe(true)
        expect(refreshKycState).toHaveBeenCalledTimes(1)
        expect(mockFetchUser).toHaveBeenCalledTimes(1)
        expect(onRefresh).toHaveBeenCalledTimes(1)
        jest.useRealTimers()
    })

    describe('?rain_return=1 web redirect return (TASK-26087)', () => {
        const setHref = (href: string) => {
            const parsed = new URL(href)
            Object.defineProperty(window, 'location', {
                configurable: true,
                value: {
                    ...original,
                    pathname: parsed.pathname,
                    search: parsed.search,
                    hash: parsed.hash,
                    get href() {
                        return href
                    },
                    set href(url: string) {
                        assign(url)
                    },
                },
            })
        }

        it('strips rain_return while preserving other query params/hash, opens settle window, and refreshes immediately', async () => {
            jest.useFakeTimers()
            try {
                setHref('http://localhost/card?__fixture=demo&rain_return=1#details')
                const replaceState = jest.spyOn(window.history, 'replaceState').mockImplementation(() => undefined)
                const onRefresh = jest.fn()

                const hook = renderHook(() =>
                    useHostedVerification('rain-hosted', { taskPending: false, isLoading: true, onRefresh })
                )
                await act(async () => {
                    await Promise.resolve()
                })

                expect(replaceState).toHaveBeenCalledWith(window.history.state, '', '/card?__fixture=demo#details')
                expect(hook.result.current.isSettling).toBe(true)
                expect(refreshKycState).toHaveBeenCalledTimes(1)
                expect(mockFetchUser).toHaveBeenCalledTimes(1)
                expect(onRefresh).toHaveBeenCalledTimes(1)
            } finally {
                jest.useRealTimers()
            }
        })

        it('closes the settle window cleanly when initial loading resolves with taskPending=false', async () => {
            jest.useFakeTimers()
            try {
                setHref('http://localhost/card?rain_return=1')
                jest.spyOn(window.history, 'replaceState').mockImplementation(() => undefined)
                const onRefresh = jest.fn()
                let isLoading = true
                let taskPending = false

                const hook = renderHook(() =>
                    useHostedVerification('rain-hosted', { taskPending, isLoading, onRefresh })
                )
                await act(async () => {
                    await Promise.resolve()
                })
                expect(hook.result.current.isSettling).toBe(true)
                expect(refreshKycState).toHaveBeenCalledTimes(1)

                isLoading = false
                taskPending = false
                hook.rerender()
                expect(hook.result.current.isSettling).toBe(false)
                expect(hook.result.current.stillPendingAfterReturn).toBe(false)

                await act(async () => {
                    jest.advanceTimersByTime(61_000)
                })
                expect(refreshKycState).toHaveBeenCalledTimes(1)
                expect(hook.result.current.stillPendingAfterReturn).toBe(false)
            } finally {
                jest.useRealTimers()
            }
        })

        it('runs 20s/40s nudges and reports stillPendingAfterReturn after 60s when taskPending stays true', async () => {
            jest.useFakeTimers()
            try {
                setHref('http://localhost/card?rain_return=1')
                jest.spyOn(window.history, 'replaceState').mockImplementation(() => undefined)
                const onRefresh = jest.fn()
                let isLoading = true
                let taskPending = false

                const hook = renderHook(() =>
                    useHostedVerification('rain-hosted', { taskPending, isLoading, onRefresh })
                )
                await act(async () => {
                    await Promise.resolve()
                })
                expect(hook.result.current.isSettling).toBe(true)

                isLoading = false
                taskPending = true
                hook.rerender()
                expect(hook.result.current.isSettling).toBe(true)

                await act(async () => {
                    jest.advanceTimersByTime(20_000)
                })
                expect(refreshKycState).toHaveBeenCalledTimes(2)
                expect(onRefresh).toHaveBeenCalledTimes(2)

                await act(async () => {
                    jest.advanceTimersByTime(20_000)
                })
                expect(refreshKycState).toHaveBeenCalledTimes(3)
                expect(onRefresh).toHaveBeenCalledTimes(3)

                await act(async () => {
                    jest.advanceTimersByTime(21_000)
                })
                expect(hook.result.current.isSettling).toBe(false)
                expect(hook.result.current.stillPendingAfterReturn).toBe(true)
            } finally {
                jest.useRealTimers()
            }
        })
    })
})
