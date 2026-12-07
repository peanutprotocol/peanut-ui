/**
 * the invite prompt after an invited friend's first referral v3 reward (TASK-25382), through the real
 * attention manager: it opens on the reward, a share or a close answers it for good, a share sends one
 * share event with its channel, and ios reads a twin with no reward or money in it.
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

const SHARE_EVENTS: string[] = [
    ANALYTICS_EVENTS.INVITE_LINK_SHARED,
    ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED,
    ANALYTICS_EVENTS.PROFILE_LINK_COPIED,
    ANALYTICS_EVENTS.SEND_LINK_SHARED,
]
const shareEvents = () => mockCapture.mock.calls.filter(([event]) => SHARE_EVENTS.includes(event))

// an activated user with the to-do list done, so nothing else wants the interrupt
const withReward = (firstFriendReward: boolean | null) =>
    baseState({
        activated: true,
        onboarding: {
            verify: 'done',
            addMoneyDone: true,
            firstPaymentDone: true,
            firstPaymentRoute: 'card_qr',
            step: 'completed',
        },
        firstFriendReward,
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
    mockCountry = 'US'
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
    it('opens after the first friend reward', async () => {
        mockState = withReward(true)
        await openApp()
        expect(await screen.findByTestId('referral-invite-prompt')).toBeTruthy()
        expect(screen.getByRole('heading').textContent).toBe('First reward earned')
    })

    it('stays closed before the reward exists and while the rewards read is loading', async () => {
        mockState = withReward(false)
        const view = await openApp()
        expect(prompt()).toBeNull()

        mockState = withReward(null)
        await reopenApp(view)
        expect(prompt()).toBeNull()
    })

    it('does not open again after "Not now"', async () => {
        mockState = withReward(true)
        const view = await openApp()
        await screen.findByTestId('referral-invite-prompt')
        await act(async () => fireEvent.click(screen.getByText('Not now')))
        expect(prompt()).toBeNull()

        await reopenApp(view)
        expect(prompt()).toBeNull()
    })

    it('does not open again after a close', async () => {
        mockState = withReward(true)
        const view = await openApp()
        await screen.findByTestId('referral-invite-prompt')
        await act(async () => fireEvent.click(screen.getByText('close')))

        await reopenApp(view)
        expect(prompt()).toBeNull()
    })

    it('a share sends exactly one share event with its channel, closes the prompt and never reopens it', async () => {
        Object.defineProperty(navigator, 'share', { configurable: true, value: jest.fn().mockResolvedValue(undefined) })
        mockState = withReward(true)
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
        mockState = withReward(true)
        await openApp()
        await screen.findByTestId('referral-invite-prompt')
        await act(async () => fireEvent.click(screen.getByRole('button', { name: /share invite link/i })))

        await waitFor(() => expect(shareEvents()).toHaveLength(1))
        expect(shareEvents()[0][1]).toMatchObject({ channel: 'copy_link' })
    })

    it.each(['US', 'AR'])(
        'on ios shows the twin: no reward, money, points or offer (residence %s)',
        async (country) => {
            mockIos = true
            mockCountry = country
            mockState = withReward(true)
            await openApp()
            const dialog = await screen.findByRole('dialog')

            expect(screen.getByRole('heading').textContent).toBe('Peanut is better with friends')
            expect(dialog.textContent).not.toMatch(
                /reward|recompens|earn|gan[aá]|points?|\$|usd|dollar|back on|cashback/i
            )
        }
    )
})
