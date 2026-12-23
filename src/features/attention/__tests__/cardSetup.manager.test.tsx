/**
 * The two card setup prompts through the real manager, provider and ledger:
 * `finish-card-setup` (EnableAutoBalanceBanner, the existing permission) and
 * `finish-card-funding` (FundingSetupPrompt, managed funding). Only their
 * hooks are stubbed.
 */
import React from 'react'
import { act, render, screen } from '@testing-library/react'
import fs from 'fs'
import path from 'path'
import type { AskId, AskSurfaceProps, JourneyState } from '../types'

jest.mock('../serverAttention', () => ({
    ...jest.requireActual('../serverAttention'),
    useServerAttention: () => undefined,
}))
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }))
jest.mock('../ledgerSync', () => ({ scheduleLedgerSync: jest.fn() }))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
let mockPathname = '/home'
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), usePathname: () => mockPathname }))
jest.mock('@/utils/overlay-visibility', () => ({
    ...jest.requireActual('@/utils/overlay-visibility'),
    useAnyOverlayOpen: () => false,
}))

let mockState: JourneyState
jest.mock('../journeyState', () => ({
    ...jest.requireActual('../journeyState'),
    useJourneyState: () => mockState,
}))

let mockSurfaces: Partial<Record<AskId, React.ComponentType<AskSurfaceProps>>> = {}
jest.mock('../surfaces', () => ({
    get INTERRUPT_SURFACES() {
        return mockSurfaces
    },
}))

jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: (props: {
        visible: boolean
        content?: React.ReactNode
        ctas?: { text: string; onClick: () => void; disabled?: boolean }[]
        tertiaryCta?: { text: string; onClick?: () => void }
    }) =>
        props.visible ? (
            <div data-testid="modal">
                {props.content}
                {props.ctas?.map((c) => (
                    <button key={c.text} onClick={c.onClick} disabled={c.disabled}>
                        {c.text}
                    </button>
                ))}
                {props.tertiaryCta && <button onClick={props.tertiaryCta.onClick}>{props.tertiaryCta.text}</button>}
            </div>
        ) : null,
}))
jest.mock('@/components/Card/CardFundingConsent', () => ({
    __esModule: true,
    default: ({ onAuthorizationChange }: { onAuthorizationChange: (v: boolean) => void }) => (
        <input type="checkbox" data-testid="card-funding-consent" onChange={() => onAuthorizationChange(true)} />
    ),
}))

type MockCard = { id: string; status: string; hasWithdrawApproval: boolean }
let mockCards: MockCard[] = []
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({
        overview: { cards: mockCards, status: { contractAddress: '0xabc', coordinatorAddress: '0xdef' } },
    }),
}))
let mockAccess: { fundingMode: 'legacy' | 'managed'; enrollmentAllowed: boolean }
jest.mock('@/hooks/useCardFundingAccess', () => {
    const { fundingSetupPath } = jest.requireActual('@/utils/rain-funding.utils')
    return { useCardFundingAccess: () => ({ access: mockAccess, setupPath: fundingSetupPath(mockAccess) }) }
})
const mockSessionGrant = jest.fn()
let mockSessionError: { kind: string } | null = null
jest.mock('@/hooks/wallet/useGrantSessionKey', () => ({
    useGrantSessionKey: () => ({ grant: mockSessionGrant, isGranting: false, lastError: mockSessionError }),
}))
let mockFundingError: { kind: string } | null = null
jest.mock('@/hooks/wallet/useRainFunding', () => ({
    useRainFunding: () => ({
        funding: { permission: { authorizationText: 'I authorize' }, management: { status: 'required' } },
        status: 'required',
        needsGrant: true,
        isMigration: false,
        isPending: false,
        isWithdrawalInFlight: false,
        grant: jest.fn(),
        recheck: jest.fn(),
        isSubmitting: false,
        step: 'idle',
        lastError: mockFundingError,
        owesReturn: false,
        returnError: null,
        continueSetup: jest.fn(),
    }),
}))

import { AttentionProvider, resetAttentionSessionForTests, useAttentionOptional } from '../AttentionProvider'
import { AttentionInterrupt } from '../AttentionInterrupt'
import { readLedger } from '../ledger'
import { getFundingPromptHold, resetFundingPromptHoldsForTests } from '../cardFunding'
import { updateUserPreferences } from '@/utils/general.utils'
import EnableAutoBalanceBanner from '@/components/Home/EnableAutoBalanceBanner'
import FundingSetupPrompt from '@/components/Home/FundingSetupPrompt'

const NOW = Date.parse('2026-11-02T12:00:00Z')
const HOUR_MS = 60 * 60 * 1000

const state = (card: Partial<JourneyState['card']>): JourneyState =>
    ({
        capNudge: null,
        maintenance: 'none',
        now: NOW,
        userId: 'user-a',
        userLoaded: true,
        isNative: true,
        route: 'home',
        consent: { status: 'clear', versions: [], documents: [] },
        identity: {
            status: 'approved',
            isVerified: true,
            needsAction: false,
            isTerminalFailure: false,
            isRegionRestricted: false,
        },
        onboarding: {
            verify: 'done',
            addMoneyDone: true,
            firstPaymentDone: true,
            firstPaymentRoute: 'card_qr',
            step: 'completed',
        },
        blockedCardId: null,
        dueTasks: 0,
        card: {
            loaded: true,
            needsSetup: false,
            activeCardId: 'card-a',
            setupPath: 'none',
            needsFunding: false,
            ...card,
        },
        postAuthRedirect: false,
        postAuthRedirectDestination: null,
        balance: { loaded: true, usd: 0 },
        migration: { on: false },
        push: { ready: true, unanswered: false, promptedThisSession: false, notEnabled: false },
        showEarlyUserModal: false,
        activated: true,
        geoCountry: null,
        invitesSent: 3,
        hasSupportSurvivorBadge: true,
        cardOffer: { loaded: true, geoProhibited: false, hasCardRelationship: true, promotionDisabled: false },
        qr: { canPayNow: false, hasMadeQrPayment: true, verifyOpensQr: false },
        documentSlideKey: null,
        flags: { userInterview: false },
        depositAccounts: { enabled: false, loaded: true, claimable: 0, active: 0 },
        lastSpendAt: null,
        hasReceivedRequestPayment: true,
        firstPeerPaymentAt: '2026-09-01T00:00:00.000Z',
        passkeyCount: 2,
        hasEmail: true,
        hasFullName: true,
        rewardsPendingUsd: 0,
    }) as unknown as JourneyState

let latest: ReturnType<typeof useAttentionOptional>
function Probe() {
    latest = useAttentionOptional()
    return null
}

const Tree = () => (
    <AttentionProvider>
        <Probe />
        <AttentionInterrupt />
    </AttentionProvider>
)

async function mount() {
    const view = render(<Tree />)
    await act(async () => {})
    return view
}

async function click(text: string) {
    await act(async () => {
        screen.getByText(text).click()
    })
}

beforeEach(() => {
    mockPathname = '/home'
    window.localStorage.clear()
    resetAttentionSessionForTests()
    resetFundingPromptHoldsForTests()
    updateUserPreferences('user-a', { sessionCount: 3 })
    mockSurfaces = { 'finish-card-setup': EnableAutoBalanceBanner, 'finish-card-funding': FundingSetupPrompt }
    mockCards = [{ id: 'card-a', status: 'ACTIVE', hasWithdrawApproval: false }]
    mockSessionGrant.mockReset()
    mockSessionError = null
    mockFundingError = null
})

describe('finish-card-setup settles only on approval for the card it was granted for', () => {
    beforeEach(() => {
        mockAccess = { fundingMode: 'legacy', enrollmentAllowed: false }
        mockState = state({ needsSetup: true, setupPath: 'legacy' })
    })

    test('an ok grant whose fresh overview still lacks the approval keeps the setup ask and its recovery', async () => {
        mockSessionGrant.mockResolvedValue({ ok: true, overviewFresh: true })
        await mount()
        expect(latest?.decision.interrupt).toBe('finish-card-setup')
        await click('continue')
        expect(latest?.decision.interrupt).toBe('finish-card-setup')
        expect(readLedger('user-a')['finish-card-setup']?.dismissedAt).toBeUndefined()
        expect(screen.getByText('skipForNow')).toBeInTheDocument()
    })

    test('an ok grant with a stale overview settles nothing', async () => {
        mockSessionGrant.mockResolvedValue({ ok: true, overviewFresh: false })
        await mount()
        await click('continue')
        expect(readLedger('user-a')['finish-card-setup']?.dismissedAt).toBeUndefined()
    })

    test('a fresh overview that shows the approval for that card records it as acted', async () => {
        mockSessionGrant.mockImplementation(async () => {
            mockCards = [{ id: 'card-a', status: 'ACTIVE', hasWithdrawApproval: true }]
            return { ok: true, overviewFresh: true }
        })
        const view = await mount()
        await click('continue')
        mockState = state({ needsSetup: false, setupPath: 'legacy' })
        view.rerender(<Tree />)
        await act(async () => {})
        expect(readLedger('user-a')['finish-card-setup']).toMatchObject({ version: 'card-a' })
        expect(readLedger('user-a')['finish-card-setup']?.dismissedAt).toBeDefined()
        expect(latest?.decision.interrupt).toBeNull()
    })

    test('opens on /card even while Home-only arrival is unknown, and stays closed on other routes', async () => {
        mockState = { ...state({ needsSetup: true, setupPath: 'legacy' }), route: 'card', arrival: 'unknown' }
        await mount()
        expect(latest?.decision.interrupt).toBe('finish-card-setup')
        expect(screen.getAllByTestId('modal')).toHaveLength(1)
    })

    test('does not open on unrelated routes', async () => {
        mockState = { ...state({ needsSetup: true, setupPath: 'legacy' }), route: 'other', arrival: 'unknown' }
        await mount()
        expect(latest?.decision.interrupt).toBeNull()
        expect(screen.queryByTestId('modal')).not.toBeInTheDocument()
    })
})

describe('finish-card-funding: dev FundingSetupPrompt through the manager', () => {
    beforeEach(() => {
        mockAccess = { fundingMode: 'managed', enrollmentAllowed: false }
        mockState = state({ needsSetup: true, setupPath: 'managed', needsFunding: true })
    })

    test('opens as the one interrupt with the consent checkbox; the legacy prompt stays out', async () => {
        await mount()
        expect(latest?.decision.interrupt).toBe('finish-card-funding')
        expect(screen.getAllByTestId('modal')).toHaveLength(1)
        expect(screen.getByTestId('card-funding-consent')).toBeInTheDocument()
        expect(latest?.decision.trace.verdicts['finish-card-setup']).toBe('ineligible')
    })

    test('"Skip for now" after a failure snoozes it for an hour for this card', async () => {
        mockFundingError = { kind: 'user-cancelled' }
        await mount()
        const before = Date.now()
        await click('skipForNow')
        const entry = readLedger('user-a')['finish-card-funding']
        expect(entry?.version).toBe('card-a')
        expect(Math.abs(Date.parse(entry!.snoozedUntil!) - (before + HOUR_MS))).toBeLessThanOrEqual(60_000)
        expect(entry?.dismissedAt).toBeUndefined()
        expect(latest?.decision.interrupt).toBeNull()
    })

    test('waits behind the updated terms', async () => {
        mockState = {
            ...state({ needsSetup: true, setupPath: 'managed', needsFunding: true }),
            consent: {
                status: 'needed',
                versions: ['2026-11-01'],
                documents: [{ slug: 'terms', currentVersion: '2026-11-01' }],
            },
        }
        mockSurfaces = { ...mockSurfaces, 'legal-reconsent': () => <div data-testid="terms" /> }
        await mount()
        expect(latest?.decision.interrupt).toBe('legal-reconsent')
        expect(screen.queryByTestId('card-funding-consent')).not.toBeInTheDocument()
    })
})

test('nothing mounts FundingSetupPrompt directly: it opens only as the manager ask', () => {
    const root = path.join(process.cwd(), 'src')
    const offenders: string[] = []
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name)
            if (entry.isDirectory()) {
                if (entry.name !== '__tests__' && entry.name !== 'node_modules') walk(full)
            } else if (/\.tsx?$/.test(entry.name) && fs.readFileSync(full, 'utf8').includes('<FundingSetupPrompt')) {
                offenders.push(path.relative(root, full))
            }
        }
    }
    walk(root)
    expect(offenders).toEqual([])
})

describe('a skip on the Card page', () => {
    afterEach(() => jest.useRealTimers())

    test.each([
        ['finish-card-setup', { needsSetup: true, setupPath: 'legacy' }, 'legacy'],
        ['finish-card-funding', { needsSetup: true, setupPath: 'managed', needsFunding: true }, 'managed'],
    ] as const)('closes %s there, never opens it on another screen, and keeps it for Home', async (ask, card, mode) => {
        jest.useFakeTimers()
        mockAccess = { fundingMode: mode, enrollmentAllowed: false }
        const go = (pathname: string, route: JourneyState['route']) => {
            mockPathname = pathname
            mockState = {
                ...state({ ...card, skippedOnCardPage: getFundingPromptHold('card-a').skippedOnCardPage }),
                route,
            }
        }
        go('/card', 'card')
        const view = await mount()
        expect(latest?.decision.interrupt).toBe(ask)

        await click('skipForNow')
        go('/card', 'card')
        await act(async () => view.rerender(<Tree />))
        expect(screen.queryByTestId('modal')).not.toBeInTheDocument()
        // past the host's deadline for a prompt that shows nothing
        await act(async () => {
            jest.advanceTimersByTime(15_000)
        })

        go('/send', 'other')
        await act(async () => view.rerender(<Tree />))
        expect(screen.queryByTestId('modal')).not.toBeInTheDocument()

        go('/home', 'home')
        await act(async () => view.rerender(<Tree />))
        expect(latest?.decision.interrupt).toBe(ask)
        expect(screen.getByTestId('modal')).toBeInTheDocument()
        expect(screen.queryByText('skipForNow')).not.toBeInTheDocument()
    })
})
