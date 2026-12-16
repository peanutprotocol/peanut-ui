import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import posthog from 'posthog-js'
import * as Sentry from '@sentry/nextjs'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import enMessages from '@/i18n/app/messages/en.json'
import { IGNORED_AUTO_HIDE_MS } from '../components/PeanutBuddy'
import { COPY_QUIET_MS } from '../decideIntervention'
import { StuckBuddyHost } from '../components/StuckBuddyHost'
import { readStuckMemory } from '../memory'
import {
    evaluateIdleTick,
    getStuckRuntimeSnapshot,
    noteLocalVerifyFieldError,
    noteRailUnavailableShown,
    noteStuckCopy,
    setStuckAccountDetailsActive,
    setStuckVerifyStep,
    resetStuckRuntimeForTests,
    setDepositDetailsStepActive,
    setPasskeyStepState,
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

let mockIsPresent = true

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
        useIsPresent: () => mockIsPresent,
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

let mockFlagsLoaded = true
let mockFlagPayload: unknown = undefined
let mockFlagListener: (() => void) | null = null

jest.mock('posthog-js', () => ({
    __esModule: true,
    default: {
        get featureFlags() {
            return { hasLoadedFlags: mockFlagsLoaded }
        },
        getFeatureFlagPayload: jest.fn(() => mockFlagPayload),
        onFeatureFlags: jest.fn((listener: () => void) => {
            mockFlagListener = listener
            return () => {
                mockFlagListener = null
            }
        }),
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
        mockFlagsLoaded = true
        mockFlagListener = null
        mockFlagPayload = undefined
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
            expect.objectContaining({ trigger: 'eligible', checkpoint_s: null, surface: 'verify_loop' })
        )
        const timeCheckpoints = (posthog.capture as jest.Mock).mock.calls.filter(
            ([event, props]) =>
                event === ANALYTICS_EVENTS.STUCK_SIGNAL_CHECKPOINT &&
                (props as { trigger?: string })?.trigger === 'time'
        )
        expect(timeCheckpoints).toHaveLength(0)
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

    it('never stands on a control: it waits, and the page gets room at its end where it can stand', async () => {
        mockFlagEnabled = true
        const scroller = document.createElement('div')
        scroller.id = 'scrollable-content'
        const rowButton = document.createElement('button')
        scroller.append(rowButton)
        document.body.append(scroller)
        // jsdom has no layout: put every box on the same full-screen rect, so the row sits under the helper
        const rect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
            top: 0,
            left: 0,
            right: 375,
            bottom: 667,
            width: 375,
            height: 667,
            x: 0,
            y: 0,
            toJSON: () => ({}),
        } as DOMRect)
        try {
            renderHost()
            act(() => {
                noteLocalVerifyFieldError(3)
            })
            expect(screen.queryByTestId('peanut-buddy')).toBeNull()
            // the room reaches from the footprint's top (0 here) to the screen's bottom, plus a gap
            const room = scroller.querySelector<HTMLElement>('[data-testid="peanut-buddy-room"]')
            expect(room?.style.height).toBe(`${window.innerHeight + 16}px`)

            // scrolled to the room: no control under the helper any more
            rowButton.remove()
            await act(async () => {
                scroller.dispatchEvent(new Event('scroll'))
                await new Promise((resolve) => requestAnimationFrame(resolve))
            })
            expect(screen.getByTestId('peanut-buddy')).toBeTruthy()
        } finally {
            rect.mockRestore()
            scroller.remove()
        }
    })

    it('hides as soon as a control renders under it, with no scroll or tap (Chip on ui#4439)', async () => {
        mockFlagEnabled = true
        const full = {
            top: 0,
            left: 0,
            right: 375,
            bottom: 667,
            width: 375,
            height: 667,
            x: 0,
            y: 0,
            toJSON: () => ({}),
        } as DOMRect
        const empty = { ...full, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect
        // only the probe and the late control have a box: nothing else sits under the helper
        const rect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: HTMLElement
        ) {
            return this.dataset.testid === 'peanut-buddy-footprint' || this.dataset.late === 'true' ? full : empty
        })
        try {
            renderHost()
            act(() => {
                noteLocalVerifyFieldError(3)
            })
            expect(screen.getByTestId('peanut-buddy')).toBeTruthy()

            const late = document.createElement('button')
            late.dataset.late = 'true'
            await act(async () => {
                document.body.append(late)
                await new Promise((resolve) => setTimeout(resolve, 0))
                await new Promise((resolve) => requestAnimationFrame(resolve))
            })
            expect(screen.queryByTestId('peanut-buddy')).toBeNull()
            late.remove()
        } finally {
            rect.mockRestore()
        }
    })

    it('steps away while the user copies details and comes back once they stop', () => {
        jest.useFakeTimers()
        try {
            mockFlagEnabled = true
            renderHost()
            act(() => {
                noteLocalVerifyFieldError(3)
            })
            expect(screen.getByTestId('peanut-buddy')).toBeTruthy()

            act(() => {
                noteStuckCopy()
            })
            expect(screen.queryByTestId('peanut-buddy')).toBeNull()

            // a selection copy (long press, Ctrl+C) counts as copying too
            act(() => {
                jest.advanceTimersByTime(COPY_QUIET_MS - 5_000)
                document.dispatchEvent(new Event('copy'))
            })
            act(() => {
                jest.advanceTimersByTime(COPY_QUIET_MS - 5_000)
            })
            expect(screen.queryByTestId('peanut-buddy')).toBeNull()

            act(() => {
                jest.advanceTimersByTime(10_000)
            })
            expect(screen.getByTestId('peanut-buddy')).toBeTruthy()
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

    describe('checkpoint rows (model-design-2026-12 C1-C7, S1-S3)', () => {
        const checkpoints = () =>
            (posthog.capture as jest.Mock).mock.calls
                .filter(([event]) => event === ANALYTICS_EVENTS.STUCK_SIGNAL_CHECKPOINT)
                .map(([, props]) => props as Record<string, unknown>)
        const eligibleEvents = () =>
            (posthog.capture as jest.Mock).mock.calls.filter(
                ([event]) => event === ANALYTICS_EVENTS.STUCK_BUDDY_ELIGIBLE
            )

        it('logs no eligibility before the flags load, then logs it once they do (P7)', async () => {
            mockFlagsLoaded = false
            renderHost()
            await act(async () => {
                noteLocalVerifyFieldError(3)
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.KYC_PV_IDENTITY_CLOSED)
            })
            expect(eligibleEvents()).toHaveLength(0)
            expect(getStuckRuntimeSnapshot().sessionNudgeShown).toBe(false)
            expect(checkpoints().find((row) => row.trigger === 'signal')).toEqual(
                expect.objectContaining({ flags_loaded: false, arm: 'control' })
            )

            act(() => {
                mockFlagListener?.()
            })
            expect(eligibleEvents()).toHaveLength(1)
            expect(getStuckRuntimeSnapshot().sessionNudgeShown).toBe(true)
        })

        it('a surface switched off in the flag payload shows nothing in treatment and still logs (off switch)', () => {
            mockFlagEnabled = true
            mockFlagPayload = { disabledSurfaces: ['verify_loop'] }
            renderHost()
            act(() => {
                noteLocalVerifyFieldError(3)
            })
            expect(screen.queryByTestId('peanut-buddy')).toBeNull()
            expect(eligibleEvents()).toHaveLength(1)
            expect(eligibleEvents()[0][1]).toEqual(
                expect.objectContaining({ surface: 'verify_loop', arm: 'treatment', surface_off: true })
            )
            // the checkpoint row is the same as it would be in control
            expect(checkpoints().find((row) => row.trigger === 'eligible')).toEqual(
                expect.objectContaining({ arm: 'treatment', rule_match: 'verify_field_loop', suppressed_by: null })
            )
            expect(getStuckRuntimeSnapshot().sessionNudgeShown).toBe(true)
        })

        it('2 passkey cancels give 2 signal rows and 1 eligible row, all with the same fields', async () => {
            mockPathname = '/setup'
            renderHost()
            act(() => {
                setPasskeyStepState('ready')
            })
            await act(async () => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED)
            })
            await act(async () => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED)
            })

            const signalRows = checkpoints().filter((row) => row.trigger === 'signal')
            const eligibleRows = checkpoints().filter((row) => row.trigger === 'eligible')
            expect(signalRows).toHaveLength(2)
            expect(eligibleRows).toHaveLength(1)
            expect(signalRows.map((row) => row.trigger_signal)).toEqual(['passkey_cancel', 'passkey_cancel'])
            expect(signalRows[1]).toEqual(
                expect.objectContaining({
                    passkey_cancel_count: 2,
                    rule_match: 'passkey_repeat_cancel',
                    step: 'passkey',
                })
            )
            // the eligible row holds the state at the match, before the session cap is spent
            expect(eligibleRows[0]).toEqual(
                expect.objectContaining({ rule_match: 'passkey_repeat_cancel', suppressed_by: null, arm: 'control' })
            )
            const keys = Object.keys(checkpoints()[0]).sort()
            for (const row of [...signalRows, ...eligibleRows]) expect(Object.keys(row).sort()).toEqual(keys)
        })

        // Chip on #4432: two signals before React renders still give two rows, each with its own state.
        it('two money failures in one task give two signal rows, each with the state right after it', async () => {
            mockPathname = '/card'
            renderHost()
            await act(async () => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
            })
            const signalRows = checkpoints().filter((row) => row.trigger === 'signal')
            expect(signalRows.map((row) => row.error_retry_count)).toEqual([1, 2])
            expect(signalRows.map((row) => row.trigger_signal)).toEqual(['money_failed', 'money_failed'])
        })

        // Chip on #4432: the helper's controls exist only in treatment, so their key presses never count.
        it('a key press on the helper is not an interaction; one on the page is', () => {
            mockPathname = '/add-money/germany/bank'
            renderHost()
            const helperButton = document.createElement('button')
            const helper = document.createElement('div')
            helper.setAttribute('data-stuck-ignore', 'true')
            helper.appendChild(helperButton)
            document.body.appendChild(helper)
            act(() => {
                helperButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
            })
            expect(getStuckRuntimeSnapshot().interactionCount).toBe(0)
            act(() => {
                document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
            })
            expect(getStuckRuntimeSnapshot().interactionCount).toBe(1)
            helper.remove()
        })

        it('drops dwell-time checkpoints across 0/15/30/60 s while tracking step and visit ordinals on signal rows (TASK-26079)', async () => {
            mockPathname = '/add-money/germany/bank'
            renderHost()
            act(() => {
                setDepositDetailsStepActive(true)
            })
            act(() => {
                evaluateIdleTick(getStuckRuntimeSnapshot().lastTickAt + 60_000)
            })
            act(() => {
                setDepositDetailsStepActive(false)
            })
            act(() => {
                setDepositDetailsStepActive(true)
            })
            expect(checkpoints().filter((row) => row.trigger === 'time')).toHaveLength(0)

            await act(async () => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
            })
            const signalRow = checkpoints().find((row) => row.trigger === 'signal')
            expect(signalRow).toEqual(
                expect.objectContaining({
                    trigger: 'signal',
                    checkpoint_s: null,
                    step: 'deposit_details',
                    visit_ordinal: 2,
                })
            )
        })

        it('treatment spends the session cap at eligibility, as control does, and keeps its buddy on screen (P8)', () => {
            mockFlagEnabled = true
            renderHost()
            act(() => {
                noteLocalVerifyFieldError(3)
            })
            expect(eligibleEvents()).toHaveLength(1)
            expect(getStuckRuntimeSnapshot().sessionNudgeShown).toBe(true)
            expect(screen.getByTestId('peanut-buddy')).toBeTruthy()
            expect(checkpoints().find((row) => row.trigger === 'eligible')).toEqual(
                expect.objectContaining({ arm: 'treatment', helper_shown_before: false })
            )
        })

        it('copy taps, key presses, the gate and a refused rail move their fields on signal rows (S1-S3, C6)', async () => {
            mockPathname = '/add-money/germany/bank'
            renderHost()
            act(() => {
                setDepositDetailsStepActive(true)
            })
            act(() => {
                // copyTextToClipboard reports each successful copy here
                noteStuckCopy()
                noteStuckCopy()
                window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_GATE_BLOCKED)
                noteRailUnavailableShown()
            })
            await act(async () => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
            })
            const row = checkpoints().find((r) => r.trigger === 'signal' && r.trigger_signal === 'money_failed')
            expect(row).toEqual(
                expect.objectContaining({
                    step: 'deposit_details',
                    details_copy_count: 2,
                    interaction_count: 1,
                    gate_blocked_seen: true,
                    rail_unavailable_shown: true,
                    balance_bucket: '0',
                })
            )
            expect(checkpoints().filter((r) => r.trigger === 'time')).toHaveLength(0)
        })

        it('2 ID capture closes make the Verify rule eligible, with a signal row each; a submit clears the count (R1)', async () => {
            const closeId = () =>
                act(async () => {
                    noteStuckAnalyticsEvent(ANALYTICS_EVENTS.KYC_PV_IDENTITY_CLOSED)
                })
            renderHost()
            act(() => {
                setStuckVerifyStep('id')
            })
            await closeId()
            act(() => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.KYC_PV_IDENTITY_SUBMITTED)
            })
            await closeId()
            expect(eligibleEvents()).toHaveLength(0)

            await closeId()
            expect(eligibleEvents()).toHaveLength(1)
            expect(eligibleEvents()[0][1]).toEqual(
                expect.objectContaining({ surface: 'verify_loop', reason: 'verify_id_repeat_close', arm: 'control' })
            )
            const signalRows = checkpoints().filter((row) => row.trigger_signal === 'id_capture_closed')
            expect(signalRows).toHaveLength(3)
            expect(signalRows.map((row) => row.id_capture_closed_count)).toEqual([1, 1, 2])
            expect(signalRows[2]).toEqual(expect.objectContaining({ step: 'verify_id' }))
        })

        it('tracks Verify step transitions in runtime state without emitting time rows (R2)', async () => {
            renderHost()
            act(() => {
                setStuckVerifyStep('purpose')
            })
            act(() => {
                evaluateIdleTick(getStuckRuntimeSnapshot().lastTickAt + 15_000)
            })
            expect(getStuckRuntimeSnapshot().verifyStep).toBe('verify_purpose')
            act(() => {
                setStuckVerifyStep('tax')
            })
            await act(async () => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.KYC_PV_IDENTITY_CLOSED)
            })
            expect(checkpoints().filter((row) => row.trigger === 'time')).toHaveLength(0)
            expect(checkpoints().find((row) => row.trigger === 'signal')).toEqual(
                expect.objectContaining({ step: 'verify_tax', trigger_signal: 'id_capture_closed' })
            )
        })

        it('labels the held-account details rows account_details and bank, and fires no add_money rule there (R8)', async () => {
            mockPathname = '/add-money'
            renderHost()
            act(() => {
                setStuckAccountDetailsActive(true)
            })
            act(() => {
                evaluateIdleTick(getStuckRuntimeSnapshot().lastTickAt + 30_000)
                evaluateIdleTick(getStuckRuntimeSnapshot().lastTickAt + 30_000)
            })
            expect(eligibleEvents()).toHaveLength(0)
            expect(checkpoints().filter((r) => r.trigger === 'time')).toHaveLength(0)

            await act(async () => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
            })
            const row = checkpoints().find((r) => r.trigger === 'signal')
            expect(row).toEqual(expect.objectContaining({ step: 'account_details', rail_class: 'bank' }))
        })

        it('tracks add_money_back_tapped count on picker without emitting time rows, and no rule fires (R3)', async () => {
            mockPathname = '/add-money'
            renderHost()
            act(() => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.ADD_MONEY_BACK_TAPPED)
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.ADD_MONEY_BACK_TAPPED)
            })
            act(() => {
                evaluateIdleTick(getStuckRuntimeSnapshot().lastTickAt + 30_000)
            })
            expect(eligibleEvents()).toHaveLength(0)
            expect(checkpoints().filter((r) => r.trigger === 'time')).toHaveLength(0)
            expect(getStuckRuntimeSnapshot().addMoneyBackCount).toBe(2)

            await act(async () => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.DEPOSIT_FAILED)
            })
            const row = checkpoints().find((r) => r.trigger === 'signal')
            expect(row).toEqual(
                expect.objectContaining({
                    surface: 'add_money',
                    step: 'picker',
                    add_money_back_count: 2,
                })
            )
        })

        it('does not double-log stuck_buddy_eligible when active_issue reason upgrades mid-impression', () => {
            mockFlagEnabled = true
            mockPathname = '/withdraw/crypto'
            renderHost()

            act(() => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.WITHDRAW_FAILED)
            })
            expect(eligibleEvents()).toHaveLength(1)
            expect(eligibleEvents()[0][1]).toEqual(
                expect.objectContaining({ surface: 'active_issue', reason: 'active_money_failed', arm: 'treatment' })
            )

            // A second failure right after upgrades `matchSurfaceRule` to `repeat_error_retry` on the same active impression.
            act(() => {
                noteStuckAnalyticsEvent(ANALYTICS_EVENTS.WITHDRAW_FAILED)
            })
            expect(eligibleEvents()).toHaveLength(1)
            expect(checkpoints().filter((r) => r.trigger === 'eligible')).toHaveLength(1)
        })
    })
})
