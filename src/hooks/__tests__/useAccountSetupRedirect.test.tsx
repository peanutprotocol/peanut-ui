import { renderHook } from '@testing-library/react'
import { useAccountSetupRedirect } from '../useAccountSetupRedirect'

const mockPush = jest.fn()
let mockPathname = '/home'
let mockDemo = false
type MockAuth = { user: unknown; isFetchingUser: boolean; isUserLive?: boolean; userFetchError?: Error | null }
let mockAuth: MockAuth = { user: null, isFetchingUser: false }

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: jest.fn() }),
    usePathname: () => mockPathname,
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => mockDemo }))
jest.mock('@/utils/native-platform', () => ({ useHydrationSnapshot: (get: () => unknown) => get() }))

const account = (
    user: { username: string | null; email: string; createdAt?: string },
    accounts: { type: string }[] = []
) => ({
    user: { createdAt: '2026-11-20T10:00:00.000Z', ...user },
    accounts,
})

beforeEach(() => {
    jest.useFakeTimers()
    mockPush.mockClear()
    mockPathname = '/home'
    mockDemo = false
    mockAuth = { user: null, isFetchingUser: false, isUserLive: true, userFetchError: null }
})
afterEach(() => {
    jest.useRealTimers()
})

describe('useAccountSetupRedirect', () => {
    it.each([
        ['before', ''],
        ['after', 'test044@example.com'],
    ])('sends a signup interrupted %s its email back through the steps', (_label, email) => {
        mockAuth.user = account({ username: 'test044', email })
        const { result } = renderHook(() => useAccountSetupRedirect())
        expect(result.current.needsRedirect).toBe(true)
        expect(mockPush).toHaveBeenCalledWith('/setup')
    })

    // TASK-25379: a wallet saved without an email goes back to the email step.
    it('sends a recent account with a wallet and no email back to /setup', () => {
        mockAuth.user = account({ username: 'alice', email: '' }, [{ type: 'peanut-wallet' }])
        const { result } = renderHook(() => useAccountSetupRedirect())
        expect(result.current.needsRedirect).toBe(true)
        expect(mockPush).toHaveBeenCalledWith('/setup')
    })

    it('sends an account /setup cannot resume, one without a username, to the wallet step', () => {
        mockAuth.user = account({ username: null, email: 'alice@example.com' })
        renderHook(() => useAccountSetupRedirect())
        expect(mockPush).toHaveBeenCalledWith('/setup/finish')
    })

    it.each([
        [
            'a finished account',
            () =>
                (mockAuth.user = account({ username: 'alice', email: 'alice@example.com' }, [
                    { type: 'peanut-wallet' },
                ])),
        ],
        [
            'an account older than the required email step',
            () =>
                (mockAuth.user = account({ username: 'alice', email: '', createdAt: '2026-09-01T00:00:00.000Z' }, [
                    { type: 'peanut-wallet' },
                ])),
        ],
        ['demo mode', () => ((mockAuth.user = account({ username: 'demo', email: '' })), (mockDemo = true))],
        [
            'a profile still loading',
            () => (mockAuth = { user: account({ username: 'a', email: '' }), isFetchingUser: true }),
        ],
        [
            'the finish page itself',
            () => ((mockAuth.user = account({ username: 'a', email: 'a@b.c' })), (mockPathname = '/setup/finish')),
        ],
    ])('leaves %s alone', (_label, arrange) => {
        arrange()
        const { result } = renderHook(() => useAccountSetupRedirect())
        expect(result.current.needsRedirect).toBe(false)
        expect(mockPush).not.toHaveBeenCalled()
    })

    // a profile saved on the device before signup was finished on another device
    it('waits for /users/me before routing a saved unfinished profile, then follows the live one', () => {
        mockAuth = { user: account({ username: 'alice', email: '' }), isFetchingUser: false, isUserLive: false }
        const { result, rerender } = renderHook(() => useAccountSetupRedirect())
        expect(result.current.needsRedirect).toBe(false)

        mockAuth = {
            user: account({ username: 'alice', email: 'alice@example.com' }, [{ type: 'peanut-wallet' }]),
            isFetchingUser: false,
            isUserLive: true,
        }
        rerender()
        expect(result.current.needsRedirect).toBe(false)
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('does not route on a saved profile when the first /users/me failed', () => {
        mockAuth = {
            user: account({ username: 'alice', email: '' }),
            isFetchingUser: false,
            isUserLive: false,
            userFetchError: new Error('503'),
        }
        renderHook(() => useAccountSetupRedirect())
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('still routes a live unfinished profile after a later background error', () => {
        mockAuth = {
            user: account({ username: 'alice', email: '' }),
            isFetchingUser: false,
            isUserLive: true,
            userFetchError: new Error('503'),
        }
        renderHook(() => useAccountSetupRedirect())
        expect(mockPush).toHaveBeenCalledWith('/setup')
    })
})
