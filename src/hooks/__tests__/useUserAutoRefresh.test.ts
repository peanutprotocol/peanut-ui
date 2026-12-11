import { act, renderHook } from '@testing-library/react'
import {
    hasPreparingCapability,
    USER_AUTO_REFRESH_FAST_WINDOW_MS,
    USER_AUTO_REFRESH_INTERVAL_MS,
    USER_AUTO_REFRESH_SLOW_INTERVAL_MS,
    useUserAutoRefresh,
} from '@/hooks/useUserAutoRefresh'
import { markSubmitted, __resetSubmissionWindowForTests } from '@/hooks/useSubmissionWindow'
import type { IUserProfile } from '@/interfaces/interfaces'

const userWithPendingRail = {
    capabilities: { rails: [{ status: 'pending' }], nextActions: [], restrictions: [] },
} as unknown as IUserProfile

const userAllSettled = {
    capabilities: { rails: [{ status: 'enabled' }], nextActions: [], restrictions: [] },
} as unknown as IUserProfile

describe('useUserAutoRefresh', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        __resetSubmissionWindowForTests()
    })
    afterEach(() => {
        jest.runOnlyPendingTimers()
        jest.useRealTimers()
        __resetSubmissionWindowForTests()
    })

    it('refetches the user every 2.5s while a rail is pending', async () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        renderHook(() => useUserAutoRefresh({ user: userWithPendingRail, fetchUser }))

        expect(fetchUser).not.toHaveBeenCalled()
        await act(async () => {
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS)
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)
        await act(async () => {
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS)
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(2)
    })

    it('polls fast for the first 5 minutes of preparing, then slows to 4s, and resets when preparing ends', async () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        const advance = async (ms: number) => {
            await act(async () => {
                jest.advanceTimersByTime(ms)
                await Promise.resolve()
                await Promise.resolve()
            })
        }
        const { rerender } = renderHook(({ user }) => useUserAutoRefresh({ user, fetchUser }), {
            initialProps: { user: userWithPendingRail },
        })

        await advance(USER_AUTO_REFRESH_INTERVAL_MS)
        expect(fetchUser).toHaveBeenCalledTimes(1)

        // past the fast window: a 2.5s gap no longer fetches, a 4s gap does
        await advance(USER_AUTO_REFRESH_FAST_WINDOW_MS - USER_AUTO_REFRESH_INTERVAL_MS)
        const callsAtFiveMinutes = fetchUser.mock.calls.length
        await advance(USER_AUTO_REFRESH_INTERVAL_MS)
        expect(fetchUser).toHaveBeenCalledTimes(callsAtFiveMinutes)
        await advance(USER_AUTO_REFRESH_SLOW_INTERVAL_MS - USER_AUTO_REFRESH_INTERVAL_MS)
        expect(fetchUser).toHaveBeenCalledTimes(callsAtFiveMinutes + 1)

        // preparing ends, then starts again: a fresh fast window
        rerender({ user: userAllSettled })
        rerender({ user: userWithPendingRail })
        await advance(USER_AUTO_REFRESH_INTERVAL_MS)
        expect(fetchUser).toHaveBeenCalledTimes(callsAtFiveMinutes + 2)
    })

    it('does not stack a second poll while the first is still in flight', async () => {
        let resolveFetch: () => void = () => undefined
        const fetchUser = jest.fn(
            () =>
                new Promise<null>((resolve) => {
                    resolveFetch = () => resolve(null)
                })
        )
        renderHook(() => useUserAutoRefresh({ user: userWithPendingRail, fetchUser }))

        await act(async () => {
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS)
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)

        // Tick 2 while the first is still pending → in-flight guard blocks it.
        await act(async () => {
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS)
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)

        // Resolve the held fetch → lock releases → next tick fires.
        await act(async () => {
            resolveFetch()
            await Promise.resolve()
            await Promise.resolve()
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS)
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(2)
    })

    it('does not poll when no rail is pending and no submission window is open', () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        renderHook(() => useUserAutoRefresh({ user: userAllSettled, fetchUser }))
        act(() => {
            jest.advanceTimersByTime(12000)
        })
        expect(fetchUser).not.toHaveBeenCalled()
    })

    it('clears the interval on unmount', () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        const { unmount } = renderHook(() => useUserAutoRefresh({ user: userWithPendingRail, fetchUser }))
        act(() => {
            jest.advanceTimersByTime(4000)
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)
        unmount()
        act(() => {
            jest.advanceTimersByTime(12000)
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)
    })

    it('polls during the submission window even when no rail is pending', async () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        const { rerender } = renderHook(({ user }) => useUserAutoRefresh({ user, fetchUser }), {
            initialProps: { user: userAllSettled },
        })

        // Baseline — no polling yet.
        act(() => {
            jest.advanceTimersByTime(8000)
        })
        expect(fetchUser).not.toHaveBeenCalled()

        // Arming the window flips the predicate; re-render to pick up the new
        // `isInWindow` subscription.
        act(() => {
            markSubmitted()
        })
        rerender({ user: userAllSettled })

        await act(async () => {
            jest.advanceTimersByTime(4000)
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)
    })

    it('stops polling after the submission window expires (no pending rail)', async () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        const { rerender } = renderHook(({ user }) => useUserAutoRefresh({ user, fetchUser }), {
            initialProps: { user: userAllSettled },
        })
        act(() => {
            markSubmitted()
        })
        rerender({ user: userAllSettled })

        // One tick inside the window fires.
        await act(async () => {
            jest.advanceTimersByTime(4000)
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)

        // Cross the 30s expiry. The interval's predicate-check should see the
        // window closed and self-terminate (the next render's effect cleanup
        // also clears it).
        await act(async () => {
            jest.advanceTimersByTime(30_000)
            await Promise.resolve()
            await Promise.resolve()
        })
        // Should NOT keep ticking after the window closes.
        const callsAfterExpiry = fetchUser.mock.calls.length
        await act(async () => {
            jest.advanceTimersByTime(12_000)
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser.mock.calls.length).toBe(callsAfterExpiry)
    })

    it('polls when a local feature is setting_up before any pending rail exists, and stops on refused or inReview', async () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        const settingUpUser = {
            capabilities: {
                rails: [],
                nextActions: [],
                restrictions: [],
                features: {
                    qr: { state: 'on' },
                    card: { state: 'ready' },
                    bank: { state: 'ready', accounts: {} },
                    local: { state: 'setting_up', accounts: { ARS: { state: 'setting_up' } } },
                },
            },
        } as unknown as IUserProfile

        const { rerender } = renderHook(({ user }) => useUserAutoRefresh({ user, fetchUser }), {
            initialProps: { user: settingUpUser },
        })

        await act(async () => {
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS)
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)

        // Manual review (`inReview: true`) or terminal refusal (`refused` + `blocked` rail) stops fast polling.
        const refusedUser = {
            capabilities: {
                rails: [{ status: 'blocked' }],
                nextActions: [],
                restrictions: [],
                features: {
                    qr: { state: 'on' },
                    card: { state: 'ready' },
                    bank: {
                        state: 'setting_up',
                        inReview: true,
                        accounts: { USD: { state: 'setting_up', inReview: true } },
                    },
                    local: { state: 'refused', accounts: { ARS: { state: 'refused' } } },
                },
            },
        } as unknown as IUserProfile
        expect(hasPreparingCapability(refusedUser)).toBe(false)

        rerender({ user: refusedUser })
        await act(async () => {
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS * 4)
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)
    })

    it('polls when a deposit route is pending', async () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        const pendingRouteUser = {
            capabilities: {
                rails: [],
                routes: [{ operation: 'deposit', method: 'PIX_BR', state: 'pending', provider: 'avenia' }],
                nextActions: [],
                restrictions: [],
            },
        } as unknown as IUserProfile

        renderHook(() => useUserAutoRefresh({ user: pendingRouteUser, fetchUser }))
        await act(async () => {
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS)
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)
    })

    it('refetches immediately on window focus and visibilitychange while preparing, and skips ticks while hidden', async () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        const hiddenSpy = jest.spyOn(document, 'hidden', 'get')
        const visibilitySpy = jest.spyOn(document, 'visibilityState', 'get')
        hiddenSpy.mockReturnValue(true)
        visibilitySpy.mockReturnValue('hidden')

        renderHook(() => useUserAutoRefresh({ user: userWithPendingRail, fetchUser }))

        // Backgrounded: interval ticks do not fire.
        await act(async () => {
            jest.advanceTimersByTime(USER_AUTO_REFRESH_INTERVAL_MS * 3)
            await Promise.resolve()
        })
        expect(fetchUser).not.toHaveBeenCalled()

        // Returning to the tab triggers an immediate catch-up fetch.
        hiddenSpy.mockReturnValue(false)
        visibilitySpy.mockReturnValue('visible')
        await act(async () => {
            document.dispatchEvent(new Event('visibilitychange'))
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)

        // Window focus while visible also refreshes immediately once the prior fetch finished.
        await act(async () => {
            window.dispatchEvent(new Event('focus'))
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(2)

        hiddenSpy.mockRestore()
        visibilitySpy.mockRestore()
    })

    it('does not interval-poll during inReview manual checks, but immediately refetches on foreground resume', async () => {
        const fetchUser = jest.fn().mockResolvedValue(null)
        const inReviewUser = {
            capabilities: {
                rails: [],
                nextActions: [],
                restrictions: [],
                features: {
                    qr: { state: 'on' },
                    card: { state: 'ready' },
                    bank: {
                        state: 'setting_up',
                        inReview: true,
                        accounts: { USD: { state: 'setting_up', inReview: true } },
                    },
                    local: { state: 'refused', accounts: {} },
                },
            },
        } as unknown as IUserProfile

        const visibilitySpy = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
        renderHook(() => useUserAutoRefresh({ user: inReviewUser, fetchUser }))

        // No interval ticks while waiting on manual review
        await act(async () => {
            jest.advanceTimersByTime(30_000)
            await Promise.resolve()
        })
        expect(fetchUser).not.toHaveBeenCalled()

        // Returning to the app after a push notification refetches immediately
        await act(async () => {
            document.dispatchEvent(new Event('visibilitychange'))
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(fetchUser).toHaveBeenCalledTimes(1)
        visibilitySpy.mockRestore()
    })
})
