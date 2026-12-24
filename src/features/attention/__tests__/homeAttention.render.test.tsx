/** Phase 8 §2: one Home frame; a more critical card replaces the to-do list (Slava, 2026-10-12). */
import React from 'react'
import { act, cleanup, screen, within } from '@testing-library/react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import en from '@/i18n/app/messages/en.json'
import { renderWithIntl } from '@/test-utils/intl'
import { checklistProgress, type OnboardingState } from '@/utils/activation-step.utils'
import type { JourneyState, ZoneSurfaceProps } from '../types'

let mockState: JourneyState
let mockOnboarding: OnboardingState
jest.mock('../serverAttention', () => ({
    ...jest.requireActual('../serverAttention'),
    useServerAttention: () => undefined,
}))
jest.mock('../journeyState', () => ({ useJourneyState: () => mockState }))
// The frame rule needs a tier 1 card that is live while the list is: verification-due itself waits
// for the end of the list (TASK-25133), so here it shows on a due task alone.
jest.mock('../registry', () => {
    const actual = jest.requireActual('../registry')
    return {
        ...actual,
        ASKS: actual.ASKS.map((ask: { id: string }) =>
            ask.id === 'verification-due'
                ? { ...ask, eligible: (s: { dueTasks: number }) => (s.dueTasks > 0 ? 'show' : 'ineligible') }
                : ask
        ),
    }
})
jest.mock('@/hooks/useActivationStatus', () => ({
    useActivationStatus: () => ({ onboarding: mockOnboarding, isLoading: false, isActivated: false }),
}))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
    usePathname: () => '/home',
}))
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: jest.fn() },
    capture: jest.fn(),
}))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }))
jest.mock('@/utils/overlay-visibility', () => ({
    ...jest.requireActual('@/utils/overlay-visibility'),
    useAnyOverlayOpen: () => false,
}))

function mockZoneSurface({ askId, onActed }: ZoneSurfaceProps) {
    return (
        <div data-testid={`zone-${askId}`}>
            <button onClick={onActed}>Continue {askId}</button>
        </div>
    )
}
jest.mock('../surfaces/AttentionFlowHost', () => ({
    AttentionFlowHost: ({ children }: { children: React.ReactNode }) => <div data-testid="flow-host">{children}</div>,
}))
jest.mock('../zoneSurfaces', () => ({
    ZONE_SURFACES: {
        checklist: (props: ZoneSurfaceProps) => mockZoneSurface(props),
        'blocked-card': (props: ZoneSurfaceProps) => mockZoneSurface(props),
        'verification-due': (props: ZoneSurfaceProps) => mockZoneSurface(props),
        invite: (props: ZoneSurfaceProps) => mockZoneSurface(props),
        'backup-passkey': (props: ZoneSurfaceProps) => mockZoneSurface(props),
    },
}))

import { AttentionProvider, resetAttentionSessionForTests } from '../AttentionProvider'
import { AttentionZone, HomeAttention } from '../AttentionZone'
import { updateUserPreferences } from '@/utils/general.utils'

const onboarding = (patch: Partial<OnboardingState> = {}): OnboardingState => ({
    verify: 'done',
    addMoneyDone: true,
    firstPaymentDone: false,
    firstPaymentRoute: 'card_qr',
    step: 'first_payment',
    ...patch,
})

const state = (patch: Partial<JourneyState> = {}): JourneyState => ({
    capNudge: null,
    maintenance: 'none',
    now: Date.now(),
    userId: 'user-a',
    userLoaded: true,
    isNative: true,
    deviceType: 'ios',
    route: 'home',
    consent: { status: 'clear', versions: [], documents: [] },
    identity: {
        status: 'verified',
        isVerified: true,
        needsAction: false,
        isTerminalFailure: false,
        isRegionRestricted: false,
    },
    onboarding: mockOnboarding,
    blockedCardId: null,
    dueTasks: 0,
    card: { loaded: true, needsSetup: false, activeCardId: null, setupPath: 'none', needsFunding: false },
    postAuthRedirect: false,
    postAuthRedirectDestination: null,
    balance: { loaded: true, usd: 0 },
    migration: { on: false },
    push: { ready: true, unanswered: false, promptedThisSession: false, notEnabled: false },
    showEarlyUserModal: false,
    activated: false,
    geoCountry: 'US',
    invitesSent: 1,
    hasSupportSurvivorBadge: true,
    cardOffer: { loaded: true, geoProhibited: false, hasCardRelationship: true, promotionDisabled: false },
    qr: { canPayNow: false, hasMadeQrPayment: false, verifyOpensQr: false },
    documentSlideKey: null,
    flags: { userInterview: false },
    depositAccounts: { enabled: false, loaded: true, claimable: 0, active: 0 },
    lastSpendAt: null,
    hasReceivedRequestPayment: true,
    firstPeerPaymentAt: '2026-09-01T00:00:00.000Z',
    passkeyCount: null,
    hasEmail: true,
    hasFullName: true,
    rewardsPendingUsd: 0,
    serverLedger: undefined,
    arrival: 'none',
    ...patch,
})

async function mount() {
    const view = renderWithIntl(
        <AttentionProvider>
            <HomeAttention isUserConfirmed />
        </AttentionProvider>
    )
    await act(async () => {})
    return view
}

beforeEach(() => {
    window.localStorage.clear()
    resetAttentionSessionForTests()
    updateUserPreferences('user-a', { sessionCount: 3 })
    mockOnboarding = onboarding()
    mockState = state()
})

afterEach(() => {
    cleanup()
    resetAttentionSessionForTests()
})

describe('Phase 8: HomeAttention frame and summary', () => {
    test('AttentionZone remains an alias of HomeAttention', () => {
        expect(AttentionZone).toBe(HomeAttention)
    })

    test('the zone renders inside the flow host, which stays mounted when the zone is empty', async () => {
        await mount()
        expect(within(screen.getByTestId('flow-host')).getByTestId('home-attention')).toBeInTheDocument()
        mockState = state({ userId: 'user-a', onboarding: null, userLoaded: false })
        cleanup()
        await mount()
        expect(screen.queryByTestId('home-attention')).not.toBeInTheDocument()
        expect(screen.getByTestId('flow-host')).toBeInTheDocument()
    })

    test('the checklist renders inside one labelled section without a duplicate summary', async () => {
        await mount()
        const frame = screen.getByRole('region', { name: 'Next steps' })
        expect(frame.tagName).toBe('SECTION')
        expect(frame).toHaveAttribute('data-testid', 'home-attention')
        expect(frame).toHaveClass('flex', 'flex-col', 'gap-2')
        expect(screen.getAllByTestId('home-attention')).toHaveLength(1)
        expect(within(frame).getByTestId('zone-checklist')).toBeInTheDocument()
        expect(screen.queryByTestId('todo-summary')).not.toBeInTheDocument()
    })

    test.each([
        ['checklist', null],
        ['blocked-card', 'blocked-card:verification-issue:provider_rejected'],
    ])(
        'a T1 pick replaces %s: only the critical card, one CTA, no list or progress',
        async (_anchor, blockedCardId) => {
            mockState = state({ dueTasks: 1, blockedCardId })
            await mount()
            const frame = screen.getByTestId('home-attention')
            expect(within(frame).getByTestId('zone-verification-due')).toBeInTheDocument()
            expect(within(frame).getAllByRole('button')).toHaveLength(1)
            expect(within(frame).queryByTestId('zone-checklist')).not.toBeInTheDocument()
            expect(within(frame).queryByTestId('zone-blocked-card')).not.toBeInTheDocument()
            expect(screen.queryByTestId('todo-summary')).not.toBeInTheDocument()
        }
    )

    test('a critical card without an underlay renders no summary', async () => {
        mockOnboarding = onboarding({ firstPaymentDone: true, step: 'completed' })
        mockState = state({ activated: true, dueTasks: 1 })
        await mount()
        expect(screen.getByTestId('zone-verification-due')).toBeInTheDocument()
        expect(screen.queryByTestId('todo-summary')).not.toBeInTheDocument()
    })

    test('an activated-user card without an underlay renders no summary', async () => {
        mockOnboarding = onboarding({ firstPaymentDone: true, step: 'completed' })
        mockState = state({ activated: true, invitesSent: 0 })
        await mount()
        expect(screen.getByTestId('zone-invite')).toBeInTheDocument()
        expect(screen.queryByTestId('todo-summary')).not.toBeInTheDocument()
    })
})

describe('l5-f4: the zone waits for /users/me before showing a status', () => {
    const shownZone = () =>
        (posthog.capture as jest.Mock).mock.calls.filter(
            ([event, props]) => event === ANALYTICS_EVENTS.ATTENTION_SHOWN && props?.surface === 'zone'
        )

    test('a skeleton of the same size covers the card from the saved profile, then the card shows', async () => {
        ;(posthog.capture as jest.Mock).mockClear()
        const view = renderWithIntl(
            <AttentionProvider>
                <HomeAttention isUserConfirmed={false} />
            </AttentionProvider>
        )
        await act(async () => {})
        const frame = screen.getByTestId('home-attention')
        expect(frame.querySelector('[aria-busy="true"]')).not.toBeNull()
        expect(within(frame).getByTestId('home-attention-skeleton')).toHaveClass('absolute', 'inset-0')
        const covered = within(frame).getByTestId('home-attention-covered')
        expect(covered).toHaveClass('invisible')
        expect(covered).toHaveAttribute('inert')
        // the card is laid out under the skeleton (that gives the size) but is not reachable
        expect(within(covered).getByTestId('zone-checklist')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Continue checklist/ })).not.toBeInTheDocument()
        expect(shownZone()).toHaveLength(0)

        const card = within(covered).getByTestId('zone-checklist')
        view.rerender(
            <AttentionProvider>
                <HomeAttention isUserConfirmed />
            </AttentionProvider>
        )
        await act(async () => {})
        expect(screen.queryByTestId('home-attention-skeleton')).not.toBeInTheDocument()
        expect(screen.queryByTestId('home-attention-covered')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Continue checklist/ })).toBeInTheDocument()
        // same node: the card did not remount when the cover lifted
        expect(screen.getByTestId('zone-checklist')).toBe(card)
        expect(shownZone()).toEqual([[ANALYTICS_EVENTS.ATTENTION_SHOWN, expect.objectContaining({ ask: 'checklist' })]])
    })
})

describe('Phase 8: checklistProgress pure counter', () => {
    test('create account is always done, even before verification and funding', () => {
        expect(checklistProgress(onboarding({ verify: 'todo', addMoneyDone: false, step: 'verify' }))).toEqual({
            done: 1,
            total: 4,
        })
    })

    test.each<OnboardingState['verify']>(['todo', 'in_review', 'action_required', 'failed'])(
        'verification %s is an open row',
        (verify) => {
            expect(checklistProgress(onboarding({ verify, addMoneyDone: false }))).toEqual({ done: 1, total: 4 })
        }
    )

    test('only verify done and addMoneyDone complete their respective rows', () => {
        expect(checklistProgress(onboarding({ addMoneyDone: false }))).toEqual({ done: 2, total: 4 })
        expect(checklistProgress(onboarding())).toEqual({ done: 3, total: 4 })
    })

    test.each<OnboardingState['firstPaymentRoute']>(['card_qr', 'card', 'qr'])(
        '%s includes a first-payment row completed only by firstPaymentDone',
        (firstPaymentRoute) => {
            expect(checklistProgress(onboarding({ firstPaymentRoute }))).toEqual({ done: 3, total: 4 })
            expect(checklistProgress(onboarding({ firstPaymentRoute, firstPaymentDone: true }))).toEqual({
                done: 4,
                total: 4,
            })
        }
    )

    test('none omits the payment row even if firstPaymentDone is true', () => {
        expect(checklistProgress(onboarding({ firstPaymentRoute: 'none' }))).toEqual({ done: 3, total: 3 })
        expect(checklistProgress(onboarding({ firstPaymentRoute: 'none', firstPaymentDone: true }))).toEqual({
            done: 3,
            total: 3,
        })
    })

    test('pending keeps an open payment row', () => {
        expect(checklistProgress(onboarding({ firstPaymentRoute: 'pending' }))).toEqual({ done: 3, total: 4 })
    })

    test('counts depend on row facts, not the cached onboarding step', () => {
        expect(checklistProgress(onboarding({ verify: 'todo', addMoneyDone: false, step: 'completed' }))).toEqual({
            done: 1,
            total: 4,
        })
        expect(checklistProgress(onboarding({ firstPaymentDone: true, step: 'verify' }))).toEqual({ done: 4, total: 4 })
    })
})

describe('the backup passkey card and the device', () => {
    const onePasskey = (patch: Partial<JourneyState>) => {
        mockOnboarding = onboarding({ firstPaymentDone: true, step: 'completed' })
        mockState = state({ activated: true, passkeyCount: 1, ...patch })
    }

    test.each<[JourneyState['deviceType'], boolean]>([
        ['ios', true],
        ['android', true],
        ['ios', false],
        ['android', false],
    ])('on %s (native: %s) it renders', async (deviceType, isNative) => {
        onePasskey({ deviceType, isNative })
        await mount()
        expect(screen.getByTestId('zone-backup-passkey')).toBeInTheDocument()
    })

    test('on desktop web it never renders', async () => {
        onePasskey({ deviceType: 'web', isNative: false })
        await mount()
        expect(screen.queryByTestId('zone-backup-passkey')).not.toBeInTheDocument()
    })
})

describe('friend-side $10 back card in Home attention zone', () => {
    const offer = {
        inviterHandle: 'kush',
        spentUsd: 64,
        targetUsd: 100,
        rewardUsd: 10,
        spendEndDate: '2027-02-06',
        state: 'IN_PROGRESS' as const,
        unlocksAt: null,
    }
    // the copy is owned by the locale files, so the title is read from them
    const TITLE = en.home.carousel.friendOffer.title.replace('{target}', '$100').replace('{reward}', '$10')

    test('shows FriendOfferCard when onboarding is done and hides it for 7 days on close', async () => {
        mockOnboarding = onboarding({ firstPaymentDone: true, step: 'completed' })
        mockState = state({ activated: true, invitesSent: 0, myFriendOffer: offer })
        await mount()
        expect(screen.getByText(TITLE)).toBeInTheDocument()
        expect(screen.getByText('$64 spent')).toBeInTheDocument()
        expect(screen.queryByTestId('zone-invite')).not.toBeInTheDocument()

        await act(async () => {
            screen.getByRole('button', { name: /^Close/i }).click()
        })
        expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
        // once snoozed, the next attention zone card takes the slot
        expect(screen.getByTestId('zone-invite')).toBeInTheDocument()
    })

    test('yields to the T2 checklist while onboarding is still active', async () => {
        mockOnboarding = onboarding({ firstPaymentDone: false, step: 'first_payment' })
        mockState = state({ activated: false, myFriendOffer: offer })
        await mount()
        expect(screen.getByTestId('zone-checklist')).toBeInTheDocument()
        expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
    })

    test('does not flash FriendOfferCard while onboarding is still loading (T1/T2 unknown)', async () => {
        mockState = state({ onboarding: null, activated: false, myFriendOffer: offer })
        await mount()
        expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
    })

    test('does not render FriendOfferCard when rewardsOfferStopped is true or off Home', async () => {
        mockOnboarding = onboarding({ firstPaymentDone: true, step: 'completed' })
        mockState = state({ activated: true, invitesSent: 0, myFriendOffer: offer, rewardsOfferStopped: true })
        await mount()
        expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
        expect(screen.getByTestId('zone-invite')).toBeInTheDocument()

        cleanup()
        mockState = state({ activated: true, invitesSent: 0, myFriendOffer: offer, route: 'other' })
        await mount()
        expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
    })

    test('captures ATTENTION_SHOWN, ATTENTION_ACTED, and ATTENTION_SNOOZED for FriendOfferCard', async () => {
        const captureMock = posthog.capture as jest.Mock
        captureMock.mockClear()
        mockOnboarding = onboarding({ firstPaymentDone: true, step: 'completed' })
        mockState = state({ activated: true, invitesSent: 0, myFriendOffer: offer })
        await mount()

        expect(captureMock).toHaveBeenCalledWith(ANALYTICS_EVENTS.ATTENTION_SHOWN, {
            ask: 'friend-offer',
            surface: 'zone',
            tier: 3,
        })

        await act(async () => {
            screen.getByText(TITLE).click()
        })
        expect(captureMock).toHaveBeenCalledWith(ANALYTICS_EVENTS.ATTENTION_ACTED, {
            ask: 'friend-offer',
            surface: 'zone',
            tier: 3,
            settled: false,
        })
        // the tap opens the details sheet on Home instead of leaving for /rewards
        expect(screen.getByTestId('home-friend-offer-details')).toBeInTheDocument()

        // the open sheet hides the page from the accessibility tree, so the close button is found among hidden nodes
        await act(async () => {
            screen.getByRole('button', { name: /^Close/i, hidden: true }).click()
        })
        expect(captureMock).toHaveBeenCalledWith(ANALYTICS_EVENTS.ATTENTION_SNOOZED, {
            ask: 'friend-offer',
            surface: 'zone',
            tier: 3,
        })
    })
})
