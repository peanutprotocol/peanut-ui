import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import posthog from 'posthog-js'
import * as Sentry from '@sentry/nextjs'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import enMessages from '@/i18n/app/messages/en.json'
import { IGNORED_AUTO_HIDE_MS } from '../components/PeanutBuddy'
import { StuckBuddyHost } from '../components/StuckBuddyHost'
import { readStuckMemory } from '../memory'
import {
    evaluateIdleTick,
    getStuckRuntimeSnapshot,
    noteLocalVerifyFieldError,
    resetStuckRuntimeForTests,
    setDepositDetailsStepActive,
} from '../signalStore'
import { noteStuckAnalyticsEvent } from '../signalTap'

let mockPathname = '/verify'
let mockFlagEnabled = false
let mockOptedOut = false
let mockReducedMotion = true
let mockBalance = BigInt(0)
let mockIsActivated = false
const mockRouterPush = jest.fn()
const mockOpenSupportWithMessage = jest.fn()
const mockSendSupportReport = jest.fn()
const mockSetIsQRScannerOpen = jest.fn()

jest.mock('next/navigation', () => ({
    usePathname: () => mockPathname,
    useRouter: () => ({ push: mockRouterPush }),
}))

jest.mock('nuqs', () => ({
    parseAsString: 'string',
    useQueryStates: () => [{ country: null, view: null, stuck_demo: null }],
}))

jest.mock('framer-motion', () => {
    const stripMotionProps = ({
        initial: _initial,
        animate: _animate,
        exit: _exit,
        transition: _transition,
        whileTap: _whileTap,
        ...rest
    }: Record<string, unknown>) => rest
    return {
        AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
        useReducedMotion: () => mockReducedMotion,
        motion: {
            aside: ({ children, ...props }: Record<string, unknown>) => (
                <aside {...stripMotionProps(props)}>{children as React.ReactNode}</aside>
            ),
            div: ({ children, ...props }: Record<string, unknown>) => (
                <div {...stripMotionProps(props)}>{children as React.ReactNode}</div>
            ),
            button: ({ children, ...props }: Record<string, unknown>) => (
                <button {...stripMotionProps(props)}>{children as React.ReactNode}</button>
            ),
        },
    }
})

jest.mock('posthog-js', () => ({
    __esModule: true,
    default: {
        capture: jest.fn(),
        has_opted_out_capturing: jest.fn(() => mockOptedOut),
        get_session_replay_url: jest.fn(() => 'https://eu.posthog.com/replay/test'),
    },
}))

jest.mock('@sentry/nextjs', () => ({
    captureMessage: jest.fn(),
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'u-host-test', isActivated: mockIsActivated },
            residence: { verified: { country: 'AR' } },
        },
    }),
}))

jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({
        openSupportWithMessage: mockOpenSupportWithMessage,
        sendSupportReport: mockSendSupportReport,
        setIsQRScannerOpen: mockSetIsQRScannerOpen,
    }),
}))

jest.mock('@/hooks/useFeatureFlag', () => ({
    useFeatureFlags: () => (flag: string) => flag === 'stuck-buddy-interventions' && mockFlagEnabled,
}))

jest.mock('@/features/attention/AttentionProvider', () => ({
    useAttentionOptional: () => ({ state: { onboarding: { firstPaymentRoute: 'qr', cardHeld: false } } }),
}))

jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ balance: mockBalance }),
}))

jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    DrawerDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}))

jest.mock('../components/PeanutBuddyMascot', () => ({
    PeanutBuddyMascot: () => <div data-testid="mock-mascot" />,
}))

const renderHost = () =>
    render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
            <StuckBuddyHost />
        </NextIntlClientProvider>
    )

describe('StuckBuddyHost invariants', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        window.localStorage.clear()
        resetStuckRuntimeForTests()
        mockPathname = '/verify'
        mockFlagEnabled = false
        mockOptedOut = false
        mockReducedMotion = true
        mockBalance = BigInt(0)
        mockIsActivated = false
    })

    it('logs control-arm stuck_buddy_eligible and checkpoint without rendering UI or writing localStorage when flag is off', () => {
        mockFlagEnabled = false
        renderHost()

        act(() => {
            noteLocalVerifyFieldError(3)
        })

        expect(screen.queryByTestId('peanut-buddy')).toBeNull()
        expect(window.localStorage.length).toBe(0)
        expect(posthog.capture).toHaveBeenCalledWith(
            ANALYTICS_EVENTS.STUCK_BUDDY_ELIGIBLE,
            expect.objectContaining({
                surface: 'verify_loop',
                reason: 'verify_field_loop',
                arm: 'control',
            })
        )
        expect(posthog.capture).toHaveBeenCalledWith(
            ANALYTICS_EVENTS.STUCK_SIGNAL_CHECKPOINT,
            expect.objectContaining({ checkpoint_s: 0, surface: 'verify_loop' })
        )
        // Control arm enforces the same once-per-session virtual cap as treatment.
        expect(getStuckRuntimeSnapshot().sessionNudgeShown).toBe(true)
    })

    it('persists dismissal cooldown even when analytics are opted out (never re-nags opted-out users)', () => {
        mockFlagEnabled = true
        mockOptedOut = true
        renderHost()

        act(() => {
            noteLocalVerifyFieldError(3)
        })

        expect(screen.getByTestId('peanut-buddy')).toBeTruthy()
        fireEvent.click(screen.getByTestId('peanut-buddy-dismiss'))

        const mem = readStuckMemory('u-host-test')
        expect(mem.lifetimeDismissCount).toBe(1)
        expect(mem.dismissedUntil.verify_loop).toBeGreaterThan(Date.now())
    })

    it('an ignored prompt leaves after 30 s and silences only its own surface, with no dismissal counted', () => {
        jest.useFakeTimers()
        try {
            mockFlagEnabled = true
            renderHost()
            act(() => {
                noteLocalVerifyFieldError(3)
            })
            expect(screen.getByTestId('peanut-buddy')).toBeTruthy()

            act(() => {
                jest.advanceTimersByTime(IGNORED_AUTO_HIDE_MS - 1_000)
            })
            expect(screen.getByTestId('peanut-buddy')).toBeTruthy()

            act(() => {
                jest.advanceTimersByTime(1_000)
            })
            expect(screen.queryByTestId('peanut-buddy')).toBeNull()

            const mem = readStuckMemory('u-host-test')
            expect(mem.dismissedUntil.verify_loop).toBeGreaterThan(Date.now())
            expect(mem.lifetimeDismissCount).toBe(0)
            expect(mem.globalQuietUntil).toBe(0)
            expect(posthog.capture).toHaveBeenCalledWith(
                ANALYTICS_EVENTS.STUCK_BUDDY_IGNORED,
                expect.objectContaining({ surface: 'verify_loop', reason: 'verify_field_loop' })
            )
            expect(posthog.capture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.STUCK_BUDDY_DISMISSED, expect.anything())
        } finally {
            jest.useRealTimers()
        }
    })

    it('counts only visible time toward the 30 s: a prompt left behind for the bank app is not ignored', () => {
        jest.useFakeTimers()
        const setVisibility = (state: 'visible' | 'hidden') => {
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
            document.dispatchEvent(new Event('visibilitychange'))
        }
        try {
            mockFlagEnabled = true
            renderHost()
            act(() => {
                noteLocalVerifyFieldError(3)
            })
            act(() => {
                jest.advanceTimersByTime(10_000)
                setVisibility('hidden')
                jest.advanceTimersByTime(120_000)
            })
            act(() => {
                setVisibility('visible')
                jest.advanceTimersByTime(19_000)
            })
            expect(screen.getByTestId('peanut-buddy')).toBeTruthy()
            expect(readStuckMemory('u-host-test').dismissedUntil.verify_loop).toBeUndefined()

            act(() => {
                jest.advanceTimersByTime(1_000)
            })
            expect(screen.queryByTestId('peanut-buddy')).toBeNull()
        } finally {
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
            jest.useRealTimers()
        }
    })

    it('catches non-bubbling scroll inside #scrollable-content so scrolling resets idle (N2a)', () => {
        mockFlagEnabled = true
        mockPathname = '/home'
        const scroller = document.createElement('div')
        scroller.id = 'scrollable-content'
        document.body.appendChild(scroller)

        const { unmount } = renderHost()
        const t0 = getStuckRuntimeSnapshot().lastTickAt

        act(() => {
            evaluateIdleTick(t0 + 20_000)
        })
        expect(getStuckRuntimeSnapshot().activeIdleMs).toBe(20_000)

        // Dispatch a non-bubbling scroll event on an inner container (like AppShell's #scrollable-content).
        act(() => {
            scroller.dispatchEvent(new Event('scroll', { bubbles: false }))
        })
        expect(getStuckRuntimeSnapshot().activeIdleMs).toBe(0)

        unmount()
        scroller.remove()
    })

    it('records seenDepositDetailsUnfundedInSession only on leaving deposit details after >=10s dwell (N9, zero localStorage)', () => {
        mockFlagEnabled = false
        mockPathname = '/add-money/germany/bank'
        const { unmount } = renderHost()

        act(() => {
            setDepositDetailsStepActive(true)
            const t0 = getStuckRuntimeSnapshot().lastTickAt
            evaluateIdleTick(t0 + 12_000)
        })
        expect(getStuckRuntimeSnapshot().seenDepositDetailsUnfundedInSession).toBe(false)

        unmount()
        expect(getStuckRuntimeSnapshot().seenDepositDetailsUnfundedInSession).toBe(true)
        expect(window.localStorage.length).toBe(0)
    })

    it('records seenDepositDetailsUnfundedInSession when the user leaves bank details for another route (route change resets dwell in the same commit)', () => {
        mockFlagEnabled = false
        mockPathname = '/add-money/germany/bank'
        // The details screen sets the step from its own effect, so its unmount cleanup runs in the same commit as the host's route effect.
        const DepositDetails = () => {
            React.useEffect(() => {
                setDepositDetailsStepActive(true)
                return () => setDepositDetailsStepActive(false)
            }, [])
            return null
        }
        const tree = (showDetails: boolean) => (
            <NextIntlClientProvider locale="en" messages={enMessages}>
                <StuckBuddyHost />
                {showDetails && <DepositDetails />}
            </NextIntlClientProvider>
        )
        const { rerender } = render(tree(true))
        act(() => {
            evaluateIdleTick(getStuckRuntimeSnapshot().lastTickAt + 12_000)
        })
        expect(getStuckRuntimeSnapshot().seenDepositDetailsUnfundedInSession).toBe(false)

        mockPathname = '/home'
        rerender(tree(false))
        expect(getStuckRuntimeSnapshot().seenDepositDetailsUnfundedInSession).toBe(true)
        expect(window.localStorage.length).toBe(0)
    })

    it('keeps free-text bug notes out of Sentry (sends has_note/note_length only) and opens prefilled in-app SupportDrawer', () => {
        mockFlagEnabled = true
        mockPathname = '/card'
        renderHost()

        act(() => {
            noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
            noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
        })

        fireEvent.click(screen.getByTestId('peanut-buddy-cta'))
        fireEvent.click(screen.getByTestId('bug-chip-payment_failed'))
        fireEvent.change(screen.getByLabelText('Optional note'), {
            target: { value: 'Pix 123.456.789-00 failed on https://peanut.me/claim#p=topsecret123' },
        })
        fireEvent.click(screen.getByTestId('stuck-bug-submit'))

        expect(Sentry.captureMessage).toHaveBeenCalledWith(
            'stuck-buddy bug report: payment_failed',
            expect.objectContaining({
                extra: expect.objectContaining({
                    has_note: true,
                    note_length: 'Pix 123.456.789-00 failed on https://peanut.me/claim'.length,
                }),
            })
        )
        const sentryExtra = (Sentry.captureMessage as jest.Mock).mock.calls[0][1].extra as Record<string, unknown>
        expect(sentryExtra).not.toHaveProperty('note')

        // sent as the user's message, not only prefilled: a closed chat must not lose the report
        expect(mockSendSupportReport).toHaveBeenCalledWith(
            'Bug report (Payment failed) on /card: Pix 123.456.789-00 failed on https://peanut.me/claim'
        )
        expect(mockOpenSupportWithMessage).not.toHaveBeenCalled()
    })

    it('opens QRScanner via ModalsContext (never bare /qr-pay route) when HomeFundedDrawer QR CTA is tapped', () => {
        mockFlagEnabled = true
        mockPathname = '/home'
        mockBalance = BigInt(25_000_000) // $25 USDC (6 decimals)
        renderHost()

        act(() => {
            noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
        })

        fireEvent.click(screen.getByTestId('peanut-buddy-cta'))
        fireEvent.click(screen.getByTestId('stuck-drawer-qr'))

        expect(mockSetIsQRScannerOpen).toHaveBeenCalledWith(true)
        expect(mockRouterPush).not.toHaveBeenCalledWith('/qr-pay')
    })

    it('a wave tap by a user who has paid before opens plain support chat, never a preset bug report', () => {
        mockFlagEnabled = true
        mockPathname = '/home'
        mockBalance = BigInt(25_000_000)
        mockIsActivated = true
        mockReducedMotion = false
        renderHost()

        const t0 = getStuckRuntimeSnapshot().lastTickAt
        act(() => {
            evaluateIdleTick(t0 + 30_000)
            evaluateIdleTick(t0 + 60_000)
        })
        fireEvent.click(screen.getByTestId('peanut-buddy-mascot-btn'))

        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith('')
        expect(screen.queryByTestId('stuck-drawer-active_issue')).toBeNull()
    })

    it('keeps home_wave mounted when user touchmove/scroll resets activeIdleMs after entry', () => {
        mockFlagEnabled = true
        mockPathname = '/home'
        mockReducedMotion = false
        renderHost()

        const t0 = getStuckRuntimeSnapshot().lastTickAt
        act(() => {
            evaluateIdleTick(t0 + 30_000)
            evaluateIdleTick(t0 + 60_000)
        })
        expect(screen.getByTestId('peanut-buddy-whimsy')).toBeTruthy()

        // Moving thumb or scrolling resets activeIdleMs to 0; cameo must stay latched through its wave.
        act(() => {
            window.dispatchEvent(new Event('touchmove'))
            evaluateIdleTick(t0 + 65_000)
        })
        expect(getStuckRuntimeSnapshot().activeIdleMs).toBeLessThan(60_000)
        expect(screen.getByTestId('peanut-buddy-whimsy')).toBeTruthy()
    })
})
