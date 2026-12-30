/**
 * (mobile-ui) layout — what happens when there is no user.
 *
 * Two different states end with `user === null`: the backend is down, and the
 * person is not signed in. Only the second one may reach /setup. The user query
 * throws for a 5xx and returns null for a 401, so `userFetchError` is the signal
 * that tells them apart.
 */
import React from 'react'
import { render, screen, act } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import type { EmergencyGate } from '@/features/kill-switches/kill-switches.types'

const mockRouterReplace = jest.fn()
let mockPathname = '/home'

jest.mock('next/navigation', () => ({
    useRouter: () => ({ replace: mockRouterReplace, push: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => mockPathname,
}))

const mockUpgrade = jest.fn(() => ({ status: 'safe' }))
jest.mock('@/hooks/wallet/useLegacyValidatorUpgrade', () => ({ useLegacyValidatorUpgrade: () => mockUpgrade() }))
jest.mock('@/components/Global/LegacyValidatorUpgradeModal', () => ({
    __esModule: true,
    default: () => <div data-testid="security-update" />,
}))
let mockEmergencyGate: EmergencyGate | null = null
jest.mock('@/features/kill-switches/kill-switches-store', () => ({
    ...jest.requireActual('@/features/kill-switches/kill-switches-store'),
    getEmergencyGate: () => mockEmergencyGate,
}))
const mockUseAuth = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => mockUseAuth(),
}))

let mockNetworkStatus = { isOnline: true, isInitialized: true }
jest.mock('@/hooks/useNetworkStatus', () => ({
    useNetworkStatus: () => mockNetworkStatus,
}))
jest.mock('@/hooks/useAccountSetupRedirect', () => ({
    useAccountSetupRedirect: () => ({ needsRedirect: false, isCheckingAccount: false }),
}))
jest.mock('@/hooks/usePullToRefresh', () => ({
    usePullToRefresh: jest.fn(),
    useShouldPullToRefresh: () => () => true,
}))
jest.mock('@/hooks/useNativePlugins', () => ({ useNativePlugins: jest.fn() }))
jest.mock('@/hooks/useSkanConversion', () => ({ useSkanConversion: jest.fn() }))
jest.mock('@/hooks/useSafeBack', () => ({}))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false, enableDemoMode: jest.fn() }))

// Child screens are stubbed: this spec is about which one the layout picks.
jest.mock('@/components/Global/BackendErrorScreen', () => ({
    __esModule: true,
    default: ({ reason }: { reason: string }) => <div data-testid="backend-error-screen" data-reason={reason} />,
}))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => <div /> }))
jest.mock('@/components/Global/OfflineScreen', () => ({
    __esModule: true,
    default: () => <div data-testid="offline-screen" />,
}))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div data-testid="loading" /> }))
jest.mock('@/components/Global/AppShell', () => ({
    AppShell: ({ children }: { children: React.ReactNode }) => <div data-testid="app-shell">{children}</div>,
}))
jest.mock('@/components/Global/BottomNav', () => ({ BottomNav: () => <div /> }))
jest.mock('@/components/Global/Banner', () => ({ Banner: () => <div /> }))
jest.mock('@/components/Global/GuestLoginModal', () => ({ __esModule: true, default: () => <div /> }))
jest.mock('@/components/Global/SupportDrawer', () => ({ __esModule: true, default: () => <div /> }))
// the emergency gate opens support through ModalsContext; AppFlowProviders supplies it in the app
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/components/Global/SupportDeepLink', () => ({ __esModule: true, default: () => <div /> }))
jest.mock('@/components/Global/QRScannerOverlay', () => ({ __esModule: true, default: () => <div /> }))
jest.mock('@/components/Global/SecurityVerificationOverlay', () => ({ __esModule: true, default: () => <div /> }))

import Layout from '../MobileLayoutClient'
import {
    beginIntentionalLogout,
    clearRedirectUrl,
    endIntentionalLogout,
    getRedirectOrigin,
    getRedirectUrl,
} from '@/utils/general.utils'
import { clearSessionHeld, hasHeldSession, markSessionHeld } from '@/utils/session-presence'

const CACHED_USER = {
    user: { userId: 'u1', username: 'probe', hasAppAccess: true },
    accounts: [],
} as any

const authState = (over: Record<string, unknown> = {}) => ({
    user: null,
    isFetchingUser: false,
    userFetchError: null,
    logoutUser: jest.fn(),
    isLoggingOut: false,
    ...over,
})

const renderLayout = () =>
    render(
        <NuqsTestingAdapter>
            <Layout>
                <div data-testid="page" />
            </Layout>
        </NuqsTestingAdapter>
    )

const rerenderLayout = (rerender: (ui: React.ReactElement) => void) =>
    rerender(
        <NuqsTestingAdapter>
            <Layout>
                <div data-testid="page" />
            </Layout>
        </NuqsTestingAdapter>
    )

it.each(['needs_uninstall', 'needs_migration', 'updating', 'error'])(
    'withholds the entire app shell during %s',
    (status) => {
        mockUseAuth.mockReturnValue(authState({ user: CACHED_USER }))
        mockUpgrade.mockReturnValue({ status })
        const { rerender } = renderLayout()
        expect(screen.getByTestId('security-update')).toBeInTheDocument()
        expect(screen.queryByTestId('app-shell')).toBeNull()
        expect(screen.queryByTestId('page')).toBeNull()
        mockUpgrade.mockReturnValue({ status: 'safe' })
        rerenderLayout(rerender)
        expect(screen.getByTestId('page')).toBeInTheDocument()
    }
)

describe('(mobile-ui) layout — emergency gate', () => {
    afterEach(() => {
        mockEmergencyGate = null
        mockUpgrade.mockReturnValue({ status: 'safe' })
    })

    it.each(['checking', 'needs_migration'])('comes before the legacy upgrade gate (%s)', (status) => {
        mockUseAuth.mockReturnValue(authState({ user: CACHED_USER }))
        mockUpgrade.mockReturnValue({ status })
        mockEmergencyGate = { active: true, mode: 'freeze', title: 'Temporarily paused', body: 'Check back shortly.' }

        renderLayout()

        expect(screen.getByRole('alertdialog', { name: 'Temporarily paused' })).toBeInTheDocument()
        expect(screen.queryByTestId('security-update')).toBeNull()
        expect(screen.queryByTestId('page')).toBeNull()
    })

    it('hands over to the legacy upgrade gate when no emergency gate is active', () => {
        mockUseAuth.mockReturnValue(authState({ user: CACHED_USER }))
        mockUpgrade.mockReturnValue({ status: 'needs_migration' })

        renderLayout()

        expect(screen.queryByRole('alertdialog')).toBeNull()
        expect(screen.getByTestId('security-update')).toBeInTheDocument()
    })
})

describe('(mobile-ui) layout — no user', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        mockRouterReplace.mockClear()
        mockPathname = '/home'
    })

    afterEach(() => {
        // drop, never fire: the logged-out fallback calls window.location.replace,
        // which jsdom cannot do.
        jest.clearAllTimers()
        jest.useRealTimers()
    })

    it('backend down: shows the error screen and never sends the user to /setup', () => {
        mockUseAuth.mockReturnValue(authState({ userFetchError: new Error('backend error fetching user') }))

        renderLayout()

        expect(screen.getByTestId('backend-error-screen')).toHaveAttribute('data-reason', 'fetch_error')
        expect(mockRouterReplace).not.toHaveBeenCalled()

        // the redirect arms a 3s hard-nav fallback. it must never have been armed.
        expect(jest.getTimerCount()).toBe(0)
        act(() => {
            jest.advanceTimersByTime(5000)
        })
        expect(screen.getByTestId('backend-error-screen')).toBeInTheDocument()
        expect(mockRouterReplace).not.toHaveBeenCalled()
    })

    it('logged out: still reaches /setup', () => {
        mockUseAuth.mockReturnValue(authState())

        renderLayout()

        expect(screen.queryByTestId('backend-error-screen')).not.toBeInTheDocument()
        expect(mockRouterReplace).toHaveBeenCalledWith('/setup')
    })

    it('error after the redirect is armed: the 3s hard-nav fallback is dropped', () => {
        mockUseAuth.mockReturnValue(authState())
        const { rerender } = renderLayout()
        expect(jest.getTimerCount()).toBe(1)

        mockUseAuth.mockReturnValue(authState({ userFetchError: new Error('backend error fetching user') }))
        act(() => rerenderLayout(rerender))

        expect(screen.getByTestId('backend-error-screen')).toBeInTheDocument()
        expect(jest.getTimerCount()).toBe(0)
    })

    /*
     * The gate stores where the person was so login can return them there.
     * That is right for a deep link and wrong for an explicit logout: logout
     * empties the user cache before its hard nav to /setup, so this gate runs
     * with the profile URL still in the bar, and the stored path was then
     * consumed by the NEXT account created on this device — a fresh signup
     * landed on the previous session's profile instead of /home.
     */
    describe('what the bounce to /setup leaves behind', () => {
        beforeEach(() => {
            endIntentionalLogout()
            clearRedirectUrl()
            clearSessionHeld()
        })
        afterEach(() => {
            endIntentionalLogout()
            clearRedirectUrl()
            clearSessionHeld()
        })

        it('logged out on a protected deep link: keeps the target for after login', () => {
            window.history.replaceState({}, '', '/pay-request/abc')
            mockUseAuth.mockReturnValue(authState())

            renderLayout()

            expect(mockRouterReplace).toHaveBeenCalledWith('/setup')
            expect(getRedirectUrl()).toBe('/pay-request/abc')
            // never held a session: this is the visitor's own intent
            expect(getRedirectOrigin()).toBe('deep-link')
        })

        /*
         * The other tab in the two-tab logout: this document held a session
         * that then went away (logout elsewhere, revocation, expiry), so its
         * latch never ran. Marking the destination for what it is keeps a
         * fresh signup from inheriting it — see the consumer spec.
         */
        it('a session collapsing under a standing app is marked session-end', () => {
            window.history.replaceState({}, '', '/card')
            mockUseAuth.mockReturnValue(authState({ user: CACHED_USER }))
            const { rerender } = renderLayout()
            expect(getRedirectUrl()).toBeNull()

            mockUseAuth.mockReturnValue(authState())
            act(() => rerenderLayout(rerender))

            expect(mockRouterReplace).toHaveBeenCalledWith('/setup')
            expect(getRedirectUrl()).toBe('/card')
            expect(getRedirectOrigin()).toBe('session-end')
        })

        /*
         * The marker is per TAB, not per document: an authenticated tab that
         * reloads /card after its token was revoked never observes a user in
         * the new document, and reading that as a first-time visitor would
         * hand the previous session's page to the next account.
         */
        it('a tab that reloads after its session was revoked still knows it held one', () => {
            markSessionHeld() // the document this tab reloaded away from
            window.history.replaceState({}, '', '/card')
            mockUseAuth.mockReturnValue(authState())

            renderLayout()

            expect(getRedirectUrl()).toBe('/card')
            expect(getRedirectOrigin()).toBe('session-end')
        })

        it('consumes passive session residue so a later protected link is intent again', () => {
            markSessionHeld()
            window.history.replaceState({}, '', '/card')
            mockUseAuth.mockReturnValue(authState())

            const firstBounce = renderLayout()

            expect(mockRouterReplace).toHaveBeenCalledWith('/setup')
            expect(getRedirectOrigin()).toBe('session-end')
            expect(hasHeldSession()).toBe(false)

            firstBounce.unmount()
            clearRedirectUrl()
            mockRouterReplace.mockClear()
            window.history.replaceState({}, '', '/card')

            const laterDeepLink = renderLayout()

            expect(mockRouterReplace).toHaveBeenCalledWith('/setup')
            expect(getRedirectOrigin()).toBe('deep-link')
            laterDeepLink.unmount()
        })

        it('retires held-session residue when settled unauthenticated state is public', () => {
            markSessionHeld()
            mockPathname = '/support'
            mockUseAuth.mockReturnValue(authState())

            renderLayout()

            expect(mockRouterReplace).not.toHaveBeenCalled()
            expect(hasHeldSession()).toBe(false)
            expect(getRedirectUrl()).toBeNull()
        })

        it('but a logged-out tab opening a deep link later is intent again', () => {
            markSessionHeld()
            clearSessionHeld() // what an explicit logout does at its boundary
            window.history.replaceState({}, '', '/pay-request/abc')
            mockUseAuth.mockReturnValue(authState())

            renderLayout()

            expect(getRedirectOrigin()).toBe('deep-link')
        })

        it('logging out from /profile: reaches /setup with no destination stored', () => {
            window.history.replaceState({}, '', '/profile')
            beginIntentionalLogout()
            mockUseAuth.mockReturnValue(authState())

            renderLayout()

            expect(mockRouterReplace).toHaveBeenCalledWith('/setup')
            expect(getRedirectUrl()).toBeNull()
        })
    })

    /*
     * The gate had no floor under it. On native `authReady()` can park before
     * the user query ever fires, so `isFetchingUser` stays true, the /setup
     * bounce never arms, and the mascot runs forever with no way out.
     */
    describe('the protected gate cannot wait forever', () => {
        it('a gate still working after 15s hands over to the backend error screen', () => {
            mockUseAuth.mockReturnValue(authState({ isFetchingUser: true }))

            renderLayout()

            expect(screen.getByTestId('loading')).toBeInTheDocument()
            expect(screen.queryByTestId('backend-error-screen')).not.toBeInTheDocument()

            act(() => {
                jest.advanceTimersByTime(15000)
            })

            expect(screen.getByTestId('backend-error-screen')).toHaveAttribute('data-reason', 'timeout')
            expect(screen.queryByTestId('loading')).not.toBeInTheDocument()
        })

        it('auth settling after the screen is up opens the app', () => {
            mockUseAuth.mockReturnValue(authState({ isFetchingUser: true }))
            const { rerender } = renderLayout()
            act(() => {
                jest.advanceTimersByTime(15000)
            })

            mockUseAuth.mockReturnValue(authState({ user: CACHED_USER }))
            act(() => rerenderLayout(rerender))

            expect(screen.queryByTestId('backend-error-screen')).not.toBeInTheDocument()
            expect(screen.getByTestId('app-shell')).toBeInTheDocument()
        })

        it('auth settling before 15s disarms the watchdog', () => {
            mockUseAuth.mockReturnValue(authState({ isFetchingUser: true }))
            const { rerender } = renderLayout()

            act(() => {
                jest.advanceTimersByTime(14000)
            })
            mockUseAuth.mockReturnValue(authState({ user: CACHED_USER }))
            act(() => rerenderLayout(rerender))

            act(() => {
                jest.advanceTimersByTime(30000)
            })

            expect(screen.queryByTestId('backend-error-screen')).not.toBeInTheDocument()
            expect(screen.getByTestId('app-shell')).toBeInTheDocument()
        })
    })

    it('refetch blip over cached data: keeps the app, no error screen, no redirect', () => {
        mockUseAuth.mockReturnValue(authState({ user: CACHED_USER, userFetchError: new Error('blip') }))

        renderLayout()

        expect(screen.queryByTestId('backend-error-screen')).not.toBeInTheDocument()
        expect(screen.getByTestId('app-shell')).toBeInTheDocument()
        expect(mockRouterReplace).not.toHaveBeenCalled()
    })

    it('does not render the retired app waitlist for a legacy false access flag', () => {
        mockUseAuth.mockReturnValue(
            authState({
                user: { user: { ...CACHED_USER.user, hasAppAccess: false }, accounts: [] },
            })
        )

        renderLayout()

        expect(screen.getByTestId('app-shell')).toBeInTheDocument()
        expect(mockRouterReplace).not.toHaveBeenCalled()
    })
})

describe('(mobile-ui) layout — offline cold start', () => {
    const setNavigatorOnline = (online: boolean) =>
        jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online)

    afterEach(() => {
        mockNetworkStatus = { isOnline: true, isInitialized: true }
        jest.restoreAllMocks()
    })

    it('holds the mascot over a saved profile until the connectivity check answers', () => {
        setNavigatorOnline(false)
        mockUseAuth.mockReturnValue(authState({ user: CACHED_USER }))
        mockNetworkStatus = { isOnline: true, isInitialized: false }
        const { rerender } = renderLayout()
        expect(screen.getByTestId('loading')).toBeInTheDocument()
        expect(screen.queryByTestId('page')).toBeNull()

        mockNetworkStatus = { isOnline: false, isInitialized: true }
        rerenderLayout(rerender)
        expect(screen.getByTestId('offline-screen')).toBeInTheDocument()
        expect(screen.queryByTestId('page')).toBeNull()
    })

    it('paints the saved Home at once when the browser says it is online', () => {
        setNavigatorOnline(true)
        mockUseAuth.mockReturnValue(authState({ user: CACHED_USER }))
        mockNetworkStatus = { isOnline: true, isInitialized: false }
        renderLayout()
        expect(screen.getByTestId('page')).toBeInTheDocument()
    })
})
