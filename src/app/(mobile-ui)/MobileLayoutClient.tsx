'use client'

import LegacyValidatorUpgradeModal from '@/components/Global/LegacyValidatorUpgradeModal'
import { useLegacyValidatorUpgrade } from '@/hooks/wallet/useLegacyValidatorUpgrade'
import { AppShell } from '@/components/Global/AppShell'
import { BottomNav } from '@/components/Global/BottomNav'
import GuestLoginModal from '@/components/Global/GuestLoginModal'
import Loading from '@/components/Global/Loading'
import OfflineScreen from '@/components/Global/OfflineScreen'
import BackendErrorScreen from '@/components/Global/BackendErrorScreen'
import { useAuth } from '@/context/authContext'
import { usePathname } from 'next/navigation'
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { twMerge } from '@/utils/tw'
import QRScannerOverlay from '@/components/Global/QRScannerOverlay'
import SecurityVerificationOverlay from '@/components/Global/SecurityVerificationOverlay'
import SupportDeepLink from '@/components/Global/SupportDeepLink'
import SupportDrawer from '@/components/Global/SupportDrawer'
import { StuckBuddyHost } from '@/features/stuck-detector/components/StuckBuddyHost'
import { BrazilPausedDrawer } from '@/features/brazil-pause/components/BrazilPausedDrawer'
import SetupNotificationsModal from '@/components/Notifications/SetupNotificationsModal'
import { useRouter } from 'next/navigation'
import { NavHeaderPresenceProvider } from '@/components/Global/Banner/navHeaderPresence'
import { ShellBannerFallback } from '@/components/Global/Banner/ShellBannerFallback'
import { isPublicRoute, isSameRoute } from '@/constants/routes'
import { saveRedirectUrl } from '@/utils/general.utils'
import { consumeHeldSession, markSessionHeld } from '@/utils/session-presence'
import { IS_DEV } from '@/constants/general.consts'
import { HARNESS_ENABLED } from '@/constants/harness.consts'
import { HomeMotion } from '@/components/Global/AppShell/motion'
import { FixtureBanner } from '@/dev/fixtures/FixtureBanner'
import { usePullToRefresh, useShouldPullToRefresh } from '@/hooks/usePullToRefresh'
import { useLongPressGuard } from '@/hooks/useLongPressGuard'
import { useScrollTopOnNavigation } from '@/hooks/useScrollTopOnNavigation'
import { useNetworkStatus } from '@/hooks/useNetworkStatus'
import { useAccountSetupRedirect } from '@/hooks/useAccountSetupRedirect'
import { useDeferredSignupTestTransactionRetry } from '@/features/setup/useDeferredSignupTestTransactionRetry'
import { useNativePlugins } from '@/hooks/useNativePlugins'
import { useSkanConversion } from '@/hooks/useSkanConversion'
// Side-effect import: useSafeBack patches history.pushState at module load. Importing here
// guarantees the patch is installed before any child page's mount-time router.push.
import '@/hooks/useSafeBack'
import { isDemoMode, enableDemoMode } from '@/utils/demo'
import { useVerifyShell } from '@/utils/verify-shell'
import { AttentionProvider } from '@/features/attention/AttentionProvider'
import { AttentionInterrupt } from '@/features/attention/AttentionInterrupt'
import { BankWithdrawKycDraftProvider } from '@/features/withdraw/BankWithdrawKycDraft'
import { BankReadyToastHost } from '@/features/add-money/verified/BankReadyToastHost'
import { VerificationDrawerHost } from '@/features/verification/components/VerificationDrawerHost'
import { EmergencyGateModal } from '@/features/kill-switches/EmergencyGateModal'
import {
    getEmergencyGate,
    getServerEmergencyGate,
    subscribeKillSwitches,
} from '@/features/kill-switches/kill-switches-store'
import { isEmergencyGateForPlatform } from '@/features/kill-switches/kill-switches.utils'
import { isAndroidNative, isIOSNative } from '@/utils/capacitor'

/**
 * How long the protected auth gate may show the mascot before it gives up.
 *
 * Same ceiling, and for the same reason, as the `initialization_timeout` on
 * /setup (app/(setup)/setup/page.tsx): a screen that can wait forever will,
 * and the person is left with no way out of it.
 */
const AUTH_GATE_TIMEOUT_MS = 15000

const Layout = ({ children }: { children: React.ReactNode }) => {
    const upgrade = useLegacyValidatorUpgrade()
    useNativePlugins()
    useSkanConversion()
    useDeferredSignupTestTransactionRetry()
    const pathName = usePathname()

    // Allow access to public paths without authentication.
    // Dev tooling (/dev/*) is public only in local IS_DEV builds. Do NOT widen this to
    // staging/previews via BASE_URL: DEV_ONLY_PUBLIC_ROUTES_REGEX covers ALL of /dev,
    // including /dev/debug, whose cheats drive the API dev endpoints — an unauthenticated
    // staging visitor must never reach them. On deployed builds /dev requires login.
    const isPublicPath = isPublicRoute(pathName, IS_DEV)

    const { isFetchingUser, user, userFetchError } = useAuth()
    const homeMemory = useMemo(() => ({}), [user?.user.userId])
    const [isReady, setIsReady] = useState(false)
    const isUserLoggedIn = !!user?.user.userId || false
    const isHome = pathName === '/home' || pathName === '/home/'
    const isHistory = pathName === '/history'
    const isSupport = pathName === '/support'
    const isReceipt = pathName === '/receipt' || pathName === '/receipt/'
    // The settings root is a full-screen menu. Subpages keep the bottom nav.
    const isSettingsMenu = isSameRoute(pathName, '/settings') || isSameRoute(pathName, '/profile')
    const isWrapped = isSameRoute(pathName, '/home/wrapped')
    const hasBottomNav = isUserLoggedIn && !isSettingsMenu && !isWrapped
    const isDev = pathName?.startsWith('/dev') ?? false
    const isDevSurface = isSameRoute(pathName, '/dev/surfaces')
    // Smart Paperwork Verification is a full-screen setup-style flow: no bottom nav, its own insets.
    // Its screens on other routes (a feature's activation on /add-money, /withdraw, /card) hold the same shell.
    const verifyScreenOpen = useVerifyShell()
    // /verified, where a self-started check ends, is the same full-screen shell
    const isVerify =
        pathName === '/verify' ||
        pathName === '/verify/' ||
        pathName === '/verified' ||
        pathName === '/verified/' ||
        verifyScreenOpen
    const alignStart = isHome || isHistory || isSupport
    const router = useRouter()

    // detect online/offline status for full-page offline screen
    const { isOnline, isInitialized } = useNetworkStatus()
    const emergencyGate = useSyncExternalStore(subscribeKillSwitches, getEmergencyGate, getServerEmergencyGate)

    useEffect(() => {
        setIsReady(true)
    }, [])

    // enable pull-to-refresh for both ios and android
    usePullToRefresh({ enabled: !isWrapped, shouldPullToRefresh: useShouldPullToRefresh() })

    // no OS long-press link preview on app-shell CTAs and menu rows
    useLongPressGuard()

    // a page opens at its top, not at the scroll position of the page before it
    useScrollTopOnNavigation()

    const isRedirecting = useRef(false)
    /*
     * Whether this TAB has held a session separates the two reasons the gate
     * below fires — a logged-out arrival at a deep link, or a session
     * collapsing where it stood — and it is recorded per tab rather than per
     * document so a reload after the token was revoked still knows the
     * difference (see session-presence). In an effect, not during render:
     * React can discard or replay a render, and this outlives the one it was
     * observed in. Declared above the gate so the gate reads it settled.
     */
    useEffect(() => {
        if (user) markSessionHeld()
    }, [user])

    useEffect(() => {
        // Harness-only: if a reproduce session is in progress, ReproduceBootstrap
        // will set cookies + reload imminently — don't racing-redirect to /setup
        // before it completes.
        if (HARNESS_ENABLED && typeof window !== 'undefined') {
            const url = new URL(window.location.href)
            if (url.searchParams.get('__reproduce')) return
        }
        // An explicit demo session has no credentials and must stay in the app.
        if (isDemoMode()) enableDemoMode()
        // no user has two causes. the user query returns null for a 401, and throws
        // for a 5xx or a network failure. so an error here means the backend is
        // down, not that the person is logged out. leave them on the error screen
        // below — a bounce to signup reads as "you are logged out" during an outage.
        if (isPublicPath) {
            // A session can expire while this tab is sitting on a public route.
            // Retire that tab-local provenance here without storing the public
            // route, so its next protected deep link is fresh intent.
            if (isReady && !isFetchingUser && !user && !userFetchError) consumeHeldSession()
            return undefined
        }
        if (isReady && !isFetchingUser && !user && !userFetchError && !isRedirecting.current && !isDemoMode()) {
            isRedirecting.current = true
            // Keep the target: a logged-out tap on a protected deep link
            // (/pay-request, /card, /receipt, every push) used to be dropped
            // here and land on /home after login. useLogin/useAccountSetup
            // consume this via consumePostAuthRedirect — which is why the
            // origin rides along: a fresh signup must not inherit the page a
            // previous session was standing on.
            saveRedirectUrl(consumeHeldSession() ? 'session-end' : 'deep-link')
            router.replace('/setup')
            // Hard-nav fallback if the soft nav silently fails; re-check at fire time.
            const fallback = setTimeout(() => {
                if (!isDemoMode()) window.location.replace('/setup')
            }, 3000)
            return () => clearTimeout(fallback)
        }
        return undefined
    }, [user, isFetchingUser, isReady, isPublicPath, userFetchError, router])

    // redirect logged-in users without peanut wallet account to complete setup
    const { needsRedirect, isCheckingAccount } = useAccountSetupRedirect()

    /*
     * A floor under the protected gate.
     *
     * On native, `authReady()` can park before the user query ever fires (see
     * utils/auth-token.ts), so `isFetchingUser` stays true, the /setup bounce
     * above never arms, and the mascot runs forever. After 15s hand the person
     * the error screen's `timeout` state instead — it offers a reload and a
     * logout that skips the backend call, which is exactly what a parked
     * token needs.
     *
     * A settled `user === null` is deliberately NOT watched: that is a logged-
     * out visitor, and the bounce above already carries its own 3s hard-nav
     * fallback. This watches only the states that claim to still be working.
     */
    const isAuthGateWorking = !isPublicPath && (!isReady || isFetchingUser || isCheckingAccount || needsRedirect)
    const [authGateExpired, setAuthGateExpired] = useState(false)
    useEffect(() => {
        if (!isAuthGateWorking) {
            setAuthGateExpired(false)
            return undefined
        }
        // Harness-only: a reproduce session wipes client state and reloads on
        // its own schedule, so an error screen mid-flight is noise.
        if (HARNESS_ENABLED && typeof window !== 'undefined') {
            if (new URL(window.location.href).searchParams.get('__reproduce')) return undefined
        }
        const timeout = setTimeout(() => setAuthGateExpired(true), AUTH_GATE_TIMEOUT_MS)
        return () => clearTimeout(timeout)
    }, [isAuthGateWorking])

    // show full-page offline screen when user is offline
    // only show after initialization to prevent flash on initial load
    // when connection is restored, page auto-reloads (no "back online" screen)
    if (isInitialized && !isOnline) {
        return <OfflineScreen />
    }

    // show backend error screen only when user fetch fails AND there's no cached user data
    // previously, a transient background refetch failure (e.g. refetchOnWindowFocus hitting
    // a network blip) would replace the entire app with the error screen even though
    // valid user data was still in the cache
    if (userFetchError && !isFetchingUser && !isPublicPath && !user) {
        return <BackendErrorScreen reason="fetch_error" />
    }

    // For public paths, skip user loading and just show content when ready
    if (isPublicPath) {
        if (!isReady) {
            return (
                <div className="flex h-dvh w-full flex-col items-center justify-center">
                    <Loading variant="mascot" />
                </div>
            )
        }
    } else {
        // for protected paths, wait for auth to settle before rendering. A saved profile settles auth
        // at once, so an offline cold start would paint a tappable Home and then swap it for the
        // Offline screen; the mascot holds until the connectivity check answers (l5-f6).
        const isCheckingOffline = isReady && !isInitialized && !navigator.onLine
        if (!isReady || isFetchingUser || !user || isCheckingAccount || needsRedirect || isCheckingOffline) {
            if (authGateExpired) return <BackendErrorScreen reason="timeout" />
            return (
                <div className="flex h-dvh w-full flex-col items-center justify-center">
                    <Loading variant="mascot" />
                </div>
            )
        }
    }

    const currentPlatform = isIOSNative() ? 'ios' : isAndroidNative() ? 'android' : 'web'
    if (!isDemoMode() && emergencyGate && isEmergencyGateForPlatform(emergencyGate, currentPlatform)) {
        return <EmergencyGateModal gate={emergencyGate} />
    }

    // Keep navigation, page effects and dismissible prompts out of the tree during repair.
    if (upgrade.status === 'checking') {
        return (
            <div className="flex h-dvh items-center justify-center">
                <Loading variant="mascot" />
            </div>
        )
    }
    if (upgrade.status !== 'safe') return <LegacyValidatorUpgradeModal {...upgrade} />

    return (
        <AttentionProvider>
            <NavHeaderPresenceProvider>
                <AppShell
                    variant="app"
                    banner={
                        <>
                            {!isDev && <ShellBannerFallback />}
                            <Suspense fallback={null}>
                                <FixtureBanner />
                            </Suspense>
                        </>
                    }
                    nav={!isDev && !isVerify && hasBottomNav && <BottomNav />}
                    // Verification and setup surface previews share the real setup status-bar paint.
                    pageClassName={
                        isVerify || isDevSurface
                            ? 'bg-[color:var(--setup-hero-background,var(--color-background-page))]'
                            : undefined
                    }
                    bottomInsetClassName={isVerify ? 'bg-background-page' : undefined}
                    contentClassName={twMerge(
                        'pb-[calc(6rem_+_var(--safe-bottom))]',
                        isSupport && 'p-0 pb-[calc(5rem_+_var(--safe-bottom))]',
                        // Receipt owns its 16px page inset so the same shell also
                        // renders correctly on the public web receipt route.
                        isReceipt && 'p-0',
                        // the 6rem reservation exists to clear the bottom nav, so a
                        // screen without one takes the same inset as a logged-out one
                        hasBottomNav ? 'pb-[calc(6rem_+_var(--safe-bottom))]' : 'pb-[calc(1rem_+_var(--safe-bottom))]',
                        isDev && 'p-0 pb-0',
                        // The setup bar already includes the safe inset in its top offset.
                        // Use the viewport as its containing block, like the onboarding shell.
                        isDevSurface && 'has-[[data-setup-top-bar]]:static',
                        isVerify && 'p-0 pb-0'
                    )}
                    innerClassName={twMerge(
                        alignStart && 'items-start',
                        isSupport && 'h-full',
                        // the shell inset now lives on the capped column, so a page that
                        // owns its own inset opts out here instead of with p-0 above
                        (isSupport || isReceipt || isDev || isVerify) && 'px-0',
                        isUserLoggedIn
                            ? 'min-h-[calc(100dvh_-_160px_-_var(--safe-top)_-_var(--safe-bottom))]'
                            : 'min-h-[calc(100dvh_-_64px_-_var(--safe-top)_-_var(--safe-bottom))]',
                        // the shell above is min-h-dvh WITH pt-safe-top, so this scroll
                        // box is 100dvh - safe-top tall. a plain min-h-dvh here is taller
                        // than the box that holds it, so on edge-to-edge iOS/Android the
                        // scroller overflows by the inset and /dev/ds — which caps itself
                        // at the same height — drifts its header out of view.
                        isDev && 'max-w-full min-h-[calc(100dvh_-_var(--safe-top))] items-start justify-start',
                        isVerify && 'min-h-0 items-stretch'
                    )}
                    modals={
                        <>
                            <GuestLoginModal />
                            <AttentionInterrupt />
                            <SupportDrawer />
                            <StuckBuddyHost />
                            <BrazilPausedDrawer />
                            {/* Suspense is required: nuqs reads useSearchParams, which triggers
                        a client-side-rendering bailout without a boundary. */}
                            <Suspense fallback={null}>
                                <SupportDeepLink />
                            </Suspense>
                            {/* the verification drawers and their gate steps, opened by URL from any page */}
                            {isUserLoggedIn && !isVerify && <BankReadyToastHost />}
                            {isUserLoggedIn && (
                                <Suspense fallback={null}>
                                    <VerificationDrawerHost />
                                </Suspense>
                            )}
                            <QRScannerOverlay />
                            <SecurityVerificationOverlay />
                            {/* push pre-prompt for money moments off Home; on Home it
                        renders inside HomeModals' priority chain instead */}
                            {isUserLoggedIn && <SetupNotificationsModal />}
                        </>
                    }
                >
                    <HomeMotion.Provider value={homeMemory}>
                        <BankWithdrawKycDraftProvider userId={user?.user.userId}>
                            {children}
                        </BankWithdrawKycDraftProvider>
                    </HomeMotion.Provider>
                </AppShell>
            </NavHeaderPresenceProvider>
        </AttentionProvider>
    )
}

export default Layout
