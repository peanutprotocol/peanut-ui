/**
 * the referral v3 invite prompt (TASK-25382, TASK-25297), through the real attention manager: it opens on a
 * trigger with that trigger's title, any answer holds it for a week across triggers, a share sends one
 * share event with its channel, the offer line follows the offer helper, and ios reads a twin with no
 * reward or money in it.
 */
import type { ReactNode } from 'react'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import type { AskId, AskSurfaceProps, JourneyState } from '@/features/attention/types'
import { state as baseState } from '@/features/attention/__tests__/legacy-manager.fixture'

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))
jest.mock('@sentry/nextjs', () => ({
    captureException: jest.fn(),
    captureMessage: jest.fn(),
    addBreadcrumb: jest.fn(),
}))
jest.mock('@/app/actions/users', () => ({ updateUserById: jest.fn(async () => ({})) }))
jest.mock('@/features/attention/serverAttention', () => ({
    ...jest.requireActual('@/features/attention/serverAttention'),
    useServerAttention: () => undefined,
}))

let mockState: JourneyState
jest.mock('@/features/attention/journeyState', () => ({
    ...jest.requireActual('@/features/attention/journeyState'),
    useJourneyState: () => mockState,
}))

let mockIos = false
jest.mock('@/utils/native-platform', () => ({
    ...jest.requireActual('@/utils/native-platform'),
    useNativePlatform: () => ({
        isCapacitor: mockIos,
        isNativeBridge: mockIos,
        platform: mockIos ? 'ios' : 'web',
        isIOSNative: mockIos,
        isAndroidNative: false,
        isAndroidNativeBridge: false,
        isHydrated: true,
    }),
}))

// the offer helper's answer, so the test does not depend on today's date; the residence stays real input
let mockOfferOpen: boolean | undefined
jest.mock('@/utils/referral-offer.utils', () => {
    const actual = jest.requireActual('@/utils/referral-offer.utils')
    return {
        ...actual,
        sharerSeesReferralOffer: (...args: unknown[]) =>
            mockOfferOpen === undefined ? actual.sharerSeesReferralOffer(...args) : mockOfferOpen,
    }
})

// undefined keeps the config's value: ios shows money (decision D7); one suite turns the switch off
let mockIosShowsMoney: boolean | undefined
jest.mock('@/constants/referral-v3.consts', () => {
    const actual = jest.requireActual('@/constants/referral-v3.consts')
    return {
        ...actual,
        get REFERRAL_V3_IOS_SHOWS_MONEY() {
            return mockIosShowsMoney ?? actual.REFERRAL_V3_IOS_SHOWS_MONEY
        },
    }
})

let mockCountry = 'US'
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'user-a', username: 'alice' },
            residence: { declared: { country: mockCountry } },
        },
    }),
}))
jest.mock('@/hooks/useAppOrigin', () => ({ useAppOrigin: () => 'https://peanut.me' }))
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ info: jest.fn(), error: jest.fn() }) }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
// the modal's own chrome is ActionModal's; here it is plain dom so the test reads the copy and the actions
jest.mock('@/features/attention/AskShell', () => ({
    AskShell: (props: {
        title: ReactNode
        description?: ReactNode
        body?: ReactNode
        tertiaryCta?: { text: string; onClick?: () => void }
        onClose: () => void
    }) => (
        <div role="dialog">
            <h2>{props.title}</h2>
            <p>{props.description}</p>
            {props.body}
            <button onClick={props.tertiaryCta?.onClick}>{props.tertiaryCta?.text}</button>
            <button onClick={props.onClose}>close</button>
        </div>
    ),
}))

let mockSurfaces: Partial<Record<AskId, React.ComponentType<AskSurfaceProps>>> = {}
jest.mock('@/features/attention/surfaces', () => ({
    get INTERRUPT_SURFACES() {
        return mockSurfaces
    },
}))

import { AttentionProvider, resetAttentionSessionForTests } from '@/features/attention/AttentionProvider'
import { AttentionInterrupt } from '@/features/attention/AttentionInterrupt'
import { updateUserPreferences } from '@/utils/general.utils'
import { resetLedgerSyncForTests } from '@/features/attention/ledgerSync'
import ReferralInvitePrompt from '../ReferralInvitePrompt'
import type { ReferralInviteTrigger } from '../inviteTrigger'

const SHARE_EVENTS: string[] = [
    ANALYTICS_EVENTS.INVITE_LINK_SHARED,
    ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED,
    ANALYTICS_EVENTS.PROFILE_LINK_COPIED,
    ANALYTICS_EVENTS.SEND_LINK_SHARED,
]
const shareEvents = () => mockCapture.mock.calls.filter(([event]) => SHARE_EVENTS.includes(event))

const DAY = 24 * 60 * 60 * 1000

// an activated user with the to-do list done, so nothing else wants the interrupt; `now` is the
// clock the manager decides with, the ledger stamps answers with the real one
const withTrigger = (referralInviteTrigger: ReferralInviteTrigger | false | null, now = Date.now()) =>
    baseState({
        now,
        activated: true,
        onboarding: {
            verify: 'done',
            addMoneyDone: true,
            firstPaymentDone: true,
            firstPaymentRoute: 'card_qr',
            step: 'completed',
        },
        referralInviteTrigger,
    })

const prompt = () => screen.queryByTestId('referral-invite-prompt')

async function openApp() {
    const view = renderWithIntl(
        <AttentionProvider>
            <AttentionInterrupt />
        </AttentionProvider>
    )
    await act(async () => {})
    return view
}

/** a later app load: a new session, the same device ledger */
async function reopenApp(view: ReturnType<typeof renderWithIntl>) {
    view.unmount()
    resetAttentionSessionForTests()
    return openApp()
}

beforeEach(() => {
    window.localStorage.clear()
    mockCapture.mockClear()
    resetAttentionSessionForTests()
    mockSurfaces = { 'referral-invite': ReferralInvitePrompt }
    mockIos = false
    mockIosShowsMoney = undefined
    mockCountry = 'US'
    mockOfferOpen = undefined
    updateUserPreferences('user-a', { sessionCount: 3 })
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: jest.fn().mockResolvedValue(undefined) },
    })
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
})

// the ledger's server sync is debounced; drop the pending timers so the worker exits
afterEach(() => resetLedgerSyncForTests())

describe('referral v3 invite prompt', () => {
    it.each([
        ['friend-reward', 'First reward earned'],
        ['friend-step', 'A friend is using Peanut'],
        ['deposit', 'Money added'],
        ['third-payment', 'Third payment done'],
    ] as const)('opens on a %s with its own title', async (trigger, title) => {
        mockState = withTrigger(trigger)
        await openApp()
        expect(await screen.findByTestId('referral-invite-prompt')).toBeTruthy()
        expect(screen.getByRole('heading').textContent).toBe(title)
    })

    // without a trigger the prompt must not claim the first reward
    it('reads the neutral title when it opens without a trigger', async () => {
        renderWithIntl(
            <ReferralInvitePrompt
                presentation="modal"
                askId="referral-invite"
                onActed={jest.fn()}
                onDismissed={jest.fn()}
                onSnoozed={jest.fn()}
            />
        )
        expect(screen.getByRole('heading').textContent).toBe('Peanut is better with friends')
    })

    it('keeps the title it opened with when a refetch names a newer trigger', async () => {
        mockState = withTrigger('deposit')
        const view = await openApp()
        await screen.findByTestId('referral-invite-prompt')

        mockState = withTrigger('third-payment')
        view.rerender(
            <AttentionProvider>
                <AttentionInterrupt />
            </AttentionProvider>
        )
        await act(async () => {})
        expect(screen.getByTestId('referral-invite-prompt')).toBeTruthy()
        expect(screen.getByRole('heading').textContent).toBe('Money added')
    })

    it('stays closed without a trigger and while its reads load', async () => {
        mockState = withTrigger(false)
        const view = await openApp()
        expect(prompt()).toBeNull()

        mockState = withTrigger(null)
        await reopenApp(view)
        expect(prompt()).toBeNull()
    })

    // every answer is the same snooze: none may be final, or the next trigger could never open the prompt
    it.each(['Not now', 'close', 'share'] as const)(
        'holds for a week across triggers after "%s", then opens on a new trigger',
        async (answer) => {
            mockState = withTrigger('deposit')
            let view = await openApp()
            await screen.findByTestId('referral-invite-prompt')
            if (answer === 'share') {
                Object.defineProperty(navigator, 'share', {
                    configurable: true,
                    value: jest.fn().mockResolvedValue(undefined),
                })
                await act(async () => fireEvent.click(screen.getByRole('button', { name: /share invite link/i })))
            } else {
                await act(async () => fireEvent.click(screen.getByText(answer)))
            }
            await waitFor(() => expect(prompt()).toBeNull())

            // the third payment lands two days later: still inside the week
            mockState = withTrigger('third-payment', Date.now() + 2 * DAY)
            view = await reopenApp(view)
            expect(prompt()).toBeNull()

            mockState = withTrigger('friend-step', Date.now() + 8 * DAY)
            await reopenApp(view)
            expect(await screen.findByTestId('referral-invite-prompt')).toBeTruthy()
            expect(screen.getByRole('heading').textContent).toBe('A friend is using Peanut')
        }
    )

    it('holds for a week after a show the user never answered', async () => {
        mockState = withTrigger('deposit')
        let view = await openApp()
        await screen.findByTestId('referral-invite-prompt')

        // the app is killed with the prompt open: no answer reaches the ledger
        mockState = withTrigger('third-payment', Date.now() + DAY)
        view = await reopenApp(view)
        expect(prompt()).toBeNull()

        mockState = withTrigger('friend-step', Date.now() + 8 * DAY)
        await reopenApp(view)
        expect(await screen.findByTestId('referral-invite-prompt')).toBeTruthy()
    })

    it('does not open again after "Not now"', async () => {
        mockState = withTrigger('friend-reward')
        const view = await openApp()
        await screen.findByTestId('referral-invite-prompt')
        await act(async () => fireEvent.click(screen.getByText('Not now')))
        expect(prompt()).toBeNull()

        await reopenApp(view)
        expect(prompt()).toBeNull()
    })

    it('does not open again after a close', async () => {
        mockState = withTrigger('friend-reward')
        const view = await openApp()
        await screen.findByTestId('referral-invite-prompt')
        await act(async () => fireEvent.click(screen.getByText('close')))

        await reopenApp(view)
        expect(prompt()).toBeNull()
    })

    it('a share sends exactly one share event with its channel, closes the prompt and holds it', async () => {
        Object.defineProperty(navigator, 'share', { configurable: true, value: jest.fn().mockResolvedValue(undefined) })
        mockState = withTrigger('friend-reward')
        const view = await openApp()
        await screen.findByTestId('referral-invite-prompt')
        await act(async () => fireEvent.click(screen.getByRole('button', { name: /share invite link/i })))

        await waitFor(() => expect(prompt()).toBeNull())
        expect(shareEvents()).toEqual([
            [
                ANALYTICS_EVENTS.INVITE_LINK_SHARED,
                { source: REFERRAL_SOURCES.FIRST_REWARD_PROMPT, link_type: 'invite_code', channel: 'native_share' },
            ],
        ])
        const shared = (navigator.share as jest.Mock).mock.calls[0][0] as { url: string }
        expect(shared.url).toContain('alice')

        await reopenApp(view)
        expect(prompt()).toBeNull()
    })

    it('reports copy_link when only the clipboard carried the link', async () => {
        mockState = withTrigger('friend-reward')
        await openApp()
        await screen.findByTestId('referral-invite-prompt')
        await act(async () => fireEvent.click(screen.getByRole('button', { name: /share invite link/i })))

        await waitFor(() => expect(shareEvents()).toHaveLength(1))
        expect(shareEvents()[0][1]).toMatchObject({ channel: 'copy_link' })
    })

    it('names the offer only while the offer helper says it is open', async () => {
        mockOfferOpen = false
        mockState = withTrigger('deposit')
        const view = await openApp()
        const closed = await screen.findByRole('dialog')
        expect(closed.textContent).toContain('Share your link so friends can join you on Peanut.')
        expect(closed.textContent).not.toMatch(/\$/)

        // a later trigger, past the week its unanswered show holds
        mockOfferOpen = true
        mockState = withTrigger('deposit', Date.now() + 8 * DAY)
        await reopenApp(view)
        expect((await screen.findByRole('dialog')).textContent).toMatch(/when they spend \$100, you get \$20/i)
    })

    // ios reads what the web reads, as the signup invite screen and the share modal do (decision D7)
    it('on ios names the trigger and the offer in dollars, like the web', async () => {
        mockIos = true
        mockOfferOpen = true
        mockState = withTrigger('friend-reward')
        await openApp()
        const dialog = await screen.findByRole('dialog')
        expect(screen.getByRole('heading').textContent).toBe('First reward earned')
        expect(dialog.textContent).toMatch(/when they spend \$100, you get \$20/i)
    })

    // with the switch off every trigger reads the one neutral ios title: the others name money and payments
    it.each(
        (['friend-reward', 'friend-step', 'deposit', 'third-payment'] as const).flatMap((trigger) =>
            ['IN', 'AR'].map((country) => [trigger, country] as const)
        )
    )(
        'on ios with the money switch off a %s shows the twin: no reward, money, payment, points or offer (residence %s)',
        async (trigger, country) => {
            mockIos = true
            mockIosShowsMoney = false
            mockCountry = country
            mockState = withTrigger(trigger)
            await openApp()
            const dialog = await screen.findByRole('dialog')

            expect(screen.getByRole('heading').textContent).toBe('Peanut is better with friends')
            expect(dialog.textContent).not.toMatch(
                /reward|recompens|earn|gan[aá]|points?|\$|usd|dollar|back on|cashback|money|payment/i
            )
        }
    )
})
