'use client'

import { AppShell } from '@/components/Global/AppShell'
import { BottomNav } from '@/components/Global/BottomNav'
import GuestLoginModal from '@/components/Global/GuestLoginModal'
import QRScannerOverlay from '@/components/Global/QRScannerOverlay'
import SupportDrawer from '@/components/Global/SupportDrawer'
import { NavHeaderPresenceProvider } from '@/components/Global/Banner/navHeaderPresence'
import { ShellBannerFallback } from '@/components/Global/Banner/ShellBannerFallback'
import { useAuth } from '@/context/authContext'
import { useHydrated } from '@/hooks/useHydrated'
import { VerificationDrawerHost } from '@/features/verification/components/VerificationDrawerHost'
import { twMerge } from '@/utils/tw'
import { Suspense } from 'react'
import { FixtureBanner } from '@/dev/fixtures/FixtureBanner'

export default function PaymentLayoutWrapper({ children }: { children: React.ReactNode }) {
    const { user } = useAuth()
    // the server renders logged out, but the client can start from the profile saved
    // on the device (queryPersistence): read it only after hydration so both match
    const hydrated = useHydrated()
    const isUserLoggedIn = hydrated && !!user?.user.userId

    return (
        <NavHeaderPresenceProvider>
            <AppShell
                variant="app"
                banner={
                    <>
                        <ShellBannerFallback />
                        <Suspense fallback={null}>
                            <FixtureBanner />
                        </Suspense>
                    </>
                }
                nav={isUserLoggedIn && <BottomNav />}
                contentClassName={
                    isUserLoggedIn ? 'pb-[calc(6rem_+_var(--safe-bottom))]' : 'pb-[calc(1rem_+_var(--safe-bottom))]'
                }
                innerClassName={twMerge(
                    isUserLoggedIn
                        ? 'min-h-[calc(100dvh_-_160px_-_var(--safe-top)_-_var(--safe-bottom))]'
                        : 'min-h-[calc(100dvh_-_64px_-_var(--safe-top)_-_var(--safe-bottom))]'
                )}
                modals={
                    <>
                        <GuestLoginModal />
                        <SupportDrawer />
                        <QRScannerOverlay />
                        {/* the drawers of the own profile's Activity rows; the app layout mounts its own host (TASK-25133).
                            The host reads ?verification= through nuqs, which needs a Suspense boundary to render. */}
                        {isUserLoggedIn && (
                            <Suspense fallback={null}>
                                <VerificationDrawerHost />
                            </Suspense>
                        )}
                    </>
                }
            >
                {children}
            </AppShell>
        </NavHeaderPresenceProvider>
    )
}
