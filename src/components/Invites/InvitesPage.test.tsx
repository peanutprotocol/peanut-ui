import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl as render } from '@/test-utils/intl'
import { PEANUT_API_URL } from '@/constants/general.consts'
import InvitesPage from './InvitesPage'

import { refreshKillSwitches } from '@/features/kill-switches/kill-switches-store'

// the money switch is on unless a test reads the real store; kill-switches-store.test.ts covers its answers
let mockRealOfferSwitch = false
jest.mock('@/features/kill-switches/useKillSwitches', () => {
    const actual = jest.requireActual('@/features/kill-switches/useKillSwitches')
    return {
        ...actual,
        useReferralOfferLive: () => (mockRealOfferSwitch ? actual.useReferralOfferLive() : true),
    }
})
// only the kill-switch route is answered here; every other call keeps the real fetch
const mockKillSwitchesAnswer = jest.fn()
jest.mock('@/utils/api-fetch', () => {
    const actual = jest.requireActual('@/utils/api-fetch')
    return {
        ...actual,
        apiFetch: (path: string, ...rest: unknown[]) =>
            path === '/config/kill-switches' ? mockKillSwitchesAnswer() : actual.apiFetch(path, ...rest),
    }
})

const mockPush = jest.fn()
const mockReplace = jest.fn()
const mockFetchUser = jest.fn().mockResolvedValue(null)
const mockLogin = jest.fn().mockResolvedValue(undefined)
const mockToastError = jest.fn()
const mockClaimBadgeCampaigns = jest.fn()
const mockQueuePendingBadgeCampaigns = jest.fn((badgeCampaigns: readonly string[], _days?: number) => [
    ...badgeCampaigns,
])
const mockSaveToCookie = jest.fn()
const mockSaveRedirectUrl = jest.fn()
const mockInterceptGuestCta = jest.fn(() => false)
const mockUseGuestStoreHandoff = jest.fn()

let mockSearch = ''
let mockAuth: {
    user: null | { user: { userId: string; username: string; hasAppAccess: boolean } }
    isFetchingUser: boolean
    fetchUser: jest.Mock
}
let mockQueryResult: {
    data?: {
        success: boolean
        attributionResolved: boolean
        onboardingResolved: boolean
        username: string
        // old-wire fields (fallback/destination) may appear in fixtures; the
        // page reads only the campaign identity (TASK-21226)
        legacyAcquisition?: {
            campaignTag: string
            fallback?: 'normal_app'
            destination?: 'offramp_migration' | 'normal_app'
        }
        referralOfferEligible?: boolean
        isSystemInvite?: boolean
    }
    isLoading: boolean
    isError: boolean
}

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
    useSearchParams: () => new URLSearchParams(mockSearch),
}))

// the invite lookup keeps its own fixture; every other query (inviter profile)
// reads its data by the first part of its key
let mockOtherQueryData: Record<string, unknown> = {}
jest.mock('@tanstack/react-query', () => ({
    // personQuery's module builds the app query client on import
    QueryClient: class {},
    useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) =>
        queryKey[0] === 'validateInviteCode' ? mockQueryResult : { data: mockOtherQueryData[String(queryKey[0])] },
}))
// the app query client starts device persistence on import, which needs a real QueryClient
jest.mock('@/config/queryPersistence', () => ({
    setupQueryPersistence: () => {},
    clearPersistedQueries: () => {},
    registerNativeTokenReader: () => {},
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))
const mockStashInvite = jest.fn()
const mockStashAcquisitionInvite = jest.fn()
jest.mock('@/utils/invite-stash', () => ({
    stashInvite: (...args: unknown[]) => mockStashInvite(...args),
    stashAcquisitionInvite: (...args: unknown[]) => mockStashAcquisitionInvite(...args),
    readInviteCode: () => '',
    readInviteType: () => 'DIRECT',
    readInviteIntent: () => 'referral',
    readInviteSource: () => 'direct',
    clearInvite: jest.fn(),
}))
jest.mock('@/hooks/useLogin', () => ({ useLogin: () => ({ handleLoginClick: mockLogin, isLoggingIn: false }) }))
jest.mock('@/components/0_Bruddle/Toast', () => ({
    ...jest.requireActual('@/components/0_Bruddle/Toast'),
    useToast: () => ({ error: mockToastError, success: jest.fn() }),
}))
jest.mock('@/components/Setup/Views/LoginRecoveryDrawer', () => ({
    LoginRecoveryDrawer: ({ visible, onRetry }: { visible: boolean; onRetry: () => void }) =>
        visible ? (
            <div data-testid="login-recovery">
                <button onClick={onRetry}>drawer retry</button>
            </div>
        ) : null,
}))
// false models the native app, where the claim button opens signup in place
let mockHandoffActive = false
let mockDeviceType = 'web'
jest.mock('@/hooks/useGetDeviceType', () => ({
    ...jest.requireActual('@/hooks/useGetDeviceType'),
    useDeviceType: () => ({ deviceType: mockDeviceType }),
}))
jest.mock('@/hooks/useGuestStoreHandoff', () => ({
    useGuestStoreHandoff: (opts: { trackImpressionWhenGuest?: boolean }) => {
        mockUseGuestStoreHandoff(opts)
        return { interceptGuestCta: mockInterceptGuestCta, storeHandoffModal: null, handoffActive: mockHandoffActive }
    },
}))
jest.mock('@/services/badge-campaigns', () => ({
    claimAndSettlePendingBadgeCampaigns: (badgeCampaigns: readonly string[]) => mockClaimBadgeCampaigns(badgeCampaigns),
    // every destination maps to /home since the offramp migration surface
    // was removed (TASK-20535); mirror the real service
    destinationForConfirmedBadgeCampaignAcquisition: () => '/home',
    isConfirmedBadgeCampaignClaim: (claim: { outcome: string }) =>
        claim.outcome === 'awarded' || claim.outcome === 'already_owned',
    isUnavailableBadgeCampaignClaim: (claim: { outcome: string }) =>
        claim.outcome === 'inactive' || claim.outcome === 'expired' || claim.outcome === 'unknown',
}))
jest.mock('./badge-campaign-context', () => {
    const actual = jest.requireActual('./badge-campaign-context')
    return {
        ...actual,
        queuePendingBadgeCampaigns: (badgeCampaigns: readonly string[], days?: number) =>
            days === undefined
                ? mockQueuePendingBadgeCampaigns(badgeCampaigns)
                : mockQueuePendingBadgeCampaigns(badgeCampaigns, days),
    }
})
jest.mock('@/utils/general.utils', () => ({
    saveToCookie: (...args: unknown[]) => mockSaveToCookie(...args),
    getFromCookie: () => null,
    removeFromCookie: jest.fn(),
    getFromLocalStorage: () => null,
    saveToLocalStorage: jest.fn(),
    saveRedirectUrl: () => mockSaveRedirectUrl(),
    getValidRedirectUrl: (redirectUrl: string, fallback: string) => {
        try {
            const decoded = decodeURIComponent(redirectUrl)
            const url = new URL(decoded, window.location.origin)
            return url.origin === window.location.origin ? url.pathname + url.search + url.hash : fallback
        } catch {
            return fallback
        }
    },
}))
jest.mock('@/utils/native-routes', () => ({
    ...jest.requireActual('@/utils/native-routes'),
    profileUrl: (username: string) => `/profile/${username}`,
}))
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({ children, onClick, href }: { children: React.ReactNode; onClick?: () => void; href?: string }) =>
        href ? (
            <a
                href={href}
                onClick={(e) => {
                    e.preventDefault()
                    onClick?.()
                }}
            >
                {children}
            </a>
        ) : (
            <button onClick={onClick}>{children}</button>
        ),
}))
jest.mock('./InvitesPageLayout', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
jest.mock('../Global/Loading', () => ({
    __esModule: true,
    default: (props: any) => (props.variant === 'mascot' ? <div>Loading</div> : <div data-testid="loading-spinner" />),
}))
jest.mock('../Payment/Views/Error.validation.view', () => ({
    __esModule: true,
    default: ({ title, message }: { title: string; message: string }) => (
        <div>
            <h1>{title}</h1>
            <p>{message}</p>
        </div>
    ),
}))
// like the real modal: mounted without `visible`, it still raises its own notice where passkeys are missing
let mockPasskeysMissing = false
jest.mock('../Global/UnsupportedBrowserModal', () => ({
    __esModule: true,
    default: ({ visible }: { visible?: boolean }) =>
        visible ? (
            <div role="dialog">Open in your browser</div>
        ) : mockPasskeysMissing ? (
            <div role="dialog">Passkeys are not available</div>
        ) : null,
}))
let mockIsWebview = false
jest.mock('@/components/Setup/Setup.utils', () => ({
    ...jest.requireActual('@/components/Setup/Setup.utils'),
    isLikelyWebview: () => mockIsWebview,
}))

// only Date is faked, so the offer window is fixed while react and the
// testing-library waits keep real timers
type ModernFakeTimersConfig = Extract<NonNullable<Parameters<typeof jest.useFakeTimers>[0]>, { doNotFake?: unknown }>
const TIMERS_EXCEPT_DATE: ModernFakeTimersConfig['doNotFake'] = [
    'hrtime',
    'nextTick',
    'performance',
    'queueMicrotask',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'requestIdleCallback',
    'cancelIdleCallback',
    'setImmediate',
    'clearImmediate',
    'setInterval',
    'clearInterval',
    'setTimeout',
    'clearTimeout',
]

const awardedBatch = {
    transport: 'canonical',
    pending: [],
    claims: [{ badgeCampaign: 'nita', badgeCode: 'NITA', outcome: 'awarded' }],
}

describe('invite and badge campaign routing boundaries', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockSearch = ''
        mockAuth = {
            user: { user: { userId: 'user-1', username: 'member', hasAppAccess: true } },
            isFetchingUser: false,
            fetchUser: mockFetchUser,
        }
        mockQueryResult = { isLoading: false, isError: false }
        mockOtherQueryData = {}
        mockInterceptGuestCta.mockReturnValue(false)
        mockClaimBadgeCampaigns.mockResolvedValue(awardedBatch)
        mockQueuePendingBadgeCampaigns.mockImplementation((badgeCampaigns: readonly string[]) => [...badgeCampaigns])
    })

    it('never derives NITA acquisition from the Juana inviter code alone', async () => {
        mockSearch = 'code=juanacervio'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'juanacervio',
        }

        render(<InvitesPage />)

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/profile/juanacervio'))
        expect(mockClaimBadgeCampaigns).not.toHaveBeenCalled()
    })

    it('auto-routes an authenticated visitor even when the legacy app-access flag is false', async () => {
        mockAuth.user = { user: { userId: 'user-1', username: 'member', hasAppAccess: false } }
        mockSearch = 'code=alice'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }

        render(<InvitesPage />)

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/profile/alice'))
        expect(screen.queryByRole('button', { name: 'Create your wallet' })).not.toBeInTheDocument()
        expect(mockClaimBadgeCampaigns).not.toHaveBeenCalled()
    })

    it('uses backend validation metadata for an authenticated code-only Offramp journey', async () => {
        mockSearch = 'code=offramp'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'peanut',
            legacyAcquisition: {
                campaignTag: 'offramp',
                fallback: 'normal_app',
                destination: 'offramp_migration',
            },
        }
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: [],
            claims: [
                {
                    badgeCampaign: 'offramp',
                    badgeCode: 'OFFRAMP_USER',
                    outcome: 'already_owned',
                },
            ],
        })

        render(<InvitesPage />)

        await waitFor(() => expect(mockClaimBadgeCampaigns).toHaveBeenCalledWith(['offramp']))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/home'))
    })

    it('falls back to the normal app when code-only legacy acquisition is unconfirmed', async () => {
        mockSearch = 'code=offramp'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'peanut',
            legacyAcquisition: {
                campaignTag: 'offramp',
                fallback: 'normal_app',
                destination: 'offramp_migration',
            },
        }
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: ['offramp'],
            claims: [{ badgeCampaign: 'offramp', outcome: 'retryable_error' }],
        })

        render(<InvitesPage />)

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/home'))
    })

    it.each([['token-nation-2026'], ['nita'], ['offramp']])(
        'treats a utm_campaign=%s-only link as a dead bare link (TASK-21226)',
        async (raw) => {
            mockSearch = `utm_campaign=${raw}`

            render(<InvitesPage />)

            await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'))
            expect(mockClaimBadgeCampaigns).not.toHaveBeenCalled()
        }
    )

    it.each([
        ['campaign=naija', 'naija', 'NAIJA'],
        ['badge_campaign=naija', 'naija', 'NAIJA'],
        ['campaign=terere', 'terere', 'TERERE'],
        ['badge_campaign=terere', 'terere', 'TERERE'],
    ])('keeps the bare campaign URL %s claimable without an inviter', async (search, badgeCampaign, badgeCode) => {
        mockSearch = search
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: [],
            claims: [{ badgeCampaign, badgeCode, outcome: 'awarded' }],
        })

        render(<InvitesPage />)

        await waitFor(() => expect(mockClaimBadgeCampaigns).toHaveBeenCalledWith([badgeCampaign]))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/home'))
        expect(screen.queryByText('Invalid Invite Code')).not.toBeInTheDocument()
    })

    it.each([
        ['badge_campaign=offramp', 'offramp'],
        ['campaign=offramp', 'offramp'],
    ])('uses confirmed acquisition navigation for badge-campaign-only %s', async (search, badgeCampaign) => {
        mockSearch = search
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: [],
            claims: [
                {
                    badgeCampaign,
                    badgeCode: 'OFFRAMP_USER',
                    outcome: 'awarded',
                    capabilities: [{ key: 'app.offramp_migration_entry' }],
                    acquisition: {
                        fallback: 'normal_app',
                        destination: 'offramp_migration',
                    },
                },
            ],
        })

        render(<InvitesPage />)

        await waitFor(() => expect(mockClaimBadgeCampaigns).toHaveBeenCalledWith([badgeCampaign]))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/home'))
    })

    it.each([
        ['badge_campaign=offramp', 'offramp'],
        ['campaign=offramp', 'offramp'],
        ['campaign=naija', 'naija'],
        ['campaign=terere', 'terere'],
    ])('queues signed-out %s for post-registration badge settlement', async (search, badgeCampaign) => {
        mockAuth.user = null
        mockSearch = search

        render(<InvitesPage />)
        fireEvent.click(await screen.findByRole('button', { name: 'Sign up' }))

        expect(mockQueuePendingBadgeCampaigns).toHaveBeenCalledWith([badgeCampaign])
        expect(mockPush).toHaveBeenCalledWith('/setup?step=signup')
    })

    it('processes campaign independently when the inviter code is invalid', async () => {
        mockSearch = 'code=bad&badge_campaign=nita'
        mockQueryResult.data = {
            success: false,
            attributionResolved: false,
            onboardingResolved: false,
            username: '',
        }
        mockQueryResult.isError = true

        render(<InvitesPage />)

        await waitFor(() => expect(mockClaimBadgeCampaigns).toHaveBeenCalledWith(['nita']))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/home'))
        expect(screen.queryByText('Invalid Invite Code')).not.toBeInTheDocument()
    })

    it('processes code plus campaign while preserving the normal inviter destination', async () => {
        mockSearch = 'code=alice&badge_campaign=nita'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }

        render(<InvitesPage />)

        await waitFor(() => expect(mockClaimBadgeCampaigns).toHaveBeenCalledWith(['nita']))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/profile/alice'))
    })

    // no campaign carries a bespoke destination anymore (offramp migration
    // surface removed), so the inviter profile keeps navigation
    it('keeps the personal inviter profile when a confirmed claim resolves the default destination', async () => {
        mockSearch = 'code=alice&badge_campaign=offramp'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: [],
            claims: [
                {
                    badgeCampaign: 'offramp',
                    outcome: 'awarded',
                    acquisition: {
                        fallback: 'normal_app',
                        destination: 'offramp_migration',
                    },
                },
            ],
        })

        render(<InvitesPage />)

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/profile/alice'))
    })

    it('preserves a safe financial continuation over campaign and inviter navigation', async () => {
        mockSearch =
            'code=alice&badge_campaign=nita&redirect_uri=%2Fclaim%3Fstep%3Dclaim%26link%3Dhttps%253A%252F%252Fpeanut.to%252Fclaim'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }

        render(<InvitesPage />)

        await waitFor(() => expect(mockClaimBadgeCampaigns).toHaveBeenCalledWith(['nita']))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/claim?step=claim&link=https://peanut.to/claim'))
        expect(mockPush).not.toHaveBeenCalledWith('/profile/alice')
    })

    it('preserves a safe caller continuation while a published compatibility badge settles', async () => {
        mockSearch = 'code=offramp&redirect_uri=%2Fclaim%3Fstep%3Dclaim%26id%3Dpayment-1'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'peanut',
            legacyAcquisition: {
                campaignTag: 'offramp',
                fallback: 'normal_app',
                destination: 'offramp_migration',
            },
        }
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: [],
            claims: [{ badgeCampaign: 'offramp', outcome: 'already_owned' }],
        })

        render(<InvitesPage />)

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/claim?step=claim&id=payment-1'))
        // exactly one navigation: campaign and inviter destinations must not fire
        expect(mockPush).toHaveBeenCalledTimes(1)
    })

    it('shows Invalid Invite only for an invalid code with no independent campaign', async () => {
        mockSearch = 'code=bad'
        mockQueryResult.data = {
            success: false,
            attributionResolved: false,
            onboardingResolved: false,
            username: '',
        }
        mockQueryResult.isError = true

        render(<InvitesPage />)

        expect(await screen.findByText('Invalid Invite Code')).toBeInTheDocument()
        expect(mockClaimBadgeCampaigns).not.toHaveBeenCalled()
    })

    it('falls through to the normal app for a terminal unavailable campaign', async () => {
        mockSearch = 'badge_campaign=retired'
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: [],
            claims: [{ badgeCampaign: 'retired', outcome: 'expired' }],
        })

        render(<InvitesPage />)

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/home'))
        expect(screen.queryByText(/badge unlocked/i)).not.toBeInTheDocument()
    })

    it('stores valid inviter attribution and campaign identity separately for signup', async () => {
        mockAuth.user = null
        mockSearch = 'code=alice&utm_campaign=summer-analytics&badge_campaign=Creator%2FSummer&badge_campaign=second'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }

        render(<InvitesPage />)
        fireEvent.click(await screen.findByRole('button', { name: 'Create your wallet' }))

        expect(mockStashInvite).toHaveBeenCalledWith('alice', 'PAYMENT_LINK')
        expect(mockQueuePendingBadgeCampaigns).toHaveBeenCalledWith(['Creator/Summer', 'second'])
        expect(mockPush).toHaveBeenCalledWith('/setup?step=signup')
    })

    // blind QA, release 171 (rafael 13): leaving for /setup without the store button lost the inviter
    it('carries a valid invite for a signed-out visitor before any tap, as a passive invite', async () => {
        mockAuth.user = null
        mockSearch = 'code=hugo'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'hugo',
        }

        render(<InvitesPage />)

        await waitFor(() => expect(mockStashAcquisitionInvite).toHaveBeenCalledWith('hugo'))
        // only the tap makes it a chosen invite
        expect(mockStashInvite).not.toHaveBeenCalled()
    })

    it('carries nothing for a signed-in visitor before a tap', async () => {
        mockSearch = 'code=hugo'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'hugo',
        }

        render(<InvitesPage />)

        await waitFor(() => expect(mockPush).toHaveBeenCalled())
        expect(mockStashInvite).not.toHaveBeenCalled()
        expect(mockStashAcquisitionInvite).not.toHaveBeenCalled()
    })

    it('leaves code-only compatibility acquisition to signed-out invite acceptance', async () => {
        mockAuth.user = null
        mockSearch = 'code=offramp'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'peanut',
            legacyAcquisition: {
                campaignTag: 'offramp',
                fallback: 'normal_app',
                destination: 'offramp_migration',
            },
        }

        render(<InvitesPage />)
        fireEvent.click(await screen.findByRole('button', { name: 'Create your wallet' }))

        expect(mockStashInvite).toHaveBeenCalledWith('offramp', 'PAYMENT_LINK')
        expect(mockQueuePendingBadgeCampaigns).not.toHaveBeenCalled()
        expect(mockPush).toHaveBeenCalledWith('/setup?step=signup')
    })

    it('uses onboardingResolved rather than a username-shaped field for a NONE adapter', async () => {
        mockAuth.user = null
        mockSearch = 'code=founderhaus'
        mockQueryResult.data = {
            success: true,
            attributionResolved: false,
            onboardingResolved: false,
            username: 'legacy-placeholder',
            legacyAcquisition: {
                campaignTag: 'founderhaus',
                fallback: 'normal_app',
                destination: 'normal_app',
            },
        }

        render(<InvitesPage />)

        expect(await screen.findByText('Claim your badge')).toBeInTheDocument()
        expect(screen.queryByText(/legacy-placeholder invited you/i)).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))

        expect(mockStashInvite).toHaveBeenCalledWith('founderhaus', 'PAYMENT_LINK')
        expect(mockQueuePendingBadgeCampaigns).not.toHaveBeenCalled()
        expect(mockPush).toHaveBeenCalledWith('/setup?step=signup')
    })

    it('keeps a validated system inviter distinct from its generic analytics UTM during signup', async () => {
        mockAuth.user = null
        mockSearch = 'code=SQUIRRELINVITESYOU&utm_campaign=summer-analytics'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'squirrel',
            isSystemInvite: true,
            legacyAcquisition: {
                campaignTag: 'arbiverseinvitesyou',
                fallback: 'normal_app',
                destination: 'normal_app',
            },
        }

        render(<InvitesPage />)

        expect(await screen.findByRole('heading', { name: 'Get the Peanut app' })).toBeInTheDocument()
        expect(screen.queryByText(/invited you/i)).not.toBeInTheDocument()
        expect(screen.queryByText('Claim your badge')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Create your wallet' }))

        expect(mockStashInvite).toHaveBeenCalledWith('squirrelinvitesyou', 'PAYMENT_LINK')
        // utm values stopped being badge identities (TASK-21226); nothing queues
        expect(mockQueuePendingBadgeCampaigns).not.toHaveBeenCalled()
        expect(mockPush).toHaveBeenCalledWith('/setup?step=signup')
    })

    it('names nobody for the company code on iOS, promises no friend offer, and hands off the same code', async () => {
        const posthog = jest.requireMock('posthog-js') as { capture: jest.Mock }
        mockHandoffActive = true
        mockDeviceType = 'ios'
        mockAuth.user = null
        mockSearch = 'code=SQUIRRELINVITESYOU&utm_source=countries&utm_medium=content&utm_campaign=argentina'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'squirrel',
            isSystemInvite: true,
            referralOfferEligible: true,
        }
        mockInterceptGuestCta.mockReturnValue(true)

        try {
            render(<InvitesPage />)
            const store = await screen.findByRole('button', { name: 'App Store' })
            expect(screen.queryByText(/squirrel/i)).toBeNull()
            expect(screen.queryByText(/back when you spend/i)).toBeNull()

            fireEvent.click(store)
            expect(mockStashAcquisitionInvite).toHaveBeenCalledWith('squirrelinvitesyou')
            expect(mockStashInvite).toHaveBeenCalledWith('squirrelinvitesyou', 'PAYMENT_LINK')
            expect(mockInterceptGuestCta).toHaveBeenCalledWith({ invite: 'squirrelinvitesyou', dest: undefined })
            for (const event of ['invite_page_viewed', 'invite_claim_clicked']) {
                expect(posthog.capture).toHaveBeenCalledWith(
                    event,
                    expect.objectContaining({ invite_code: 'squirrelinvitesyou', inviter_username: 'squirrel' })
                )
            }
        } finally {
            mockHandoffActive = false
            mockDeviceType = 'web'
        }
    })

    it('shows no badge row for the company code, even for a badge the account holds', async () => {
        mockAuth.user = null
        mockSearch = 'code=squirrel&badge=beta_tester'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'squirrel',
            isSystemInvite: true,
        }
        mockOtherQueryData.person = {
            username: 'squirrel',
            badges: [
                {
                    code: 'BETA_TESTER',
                    name: 'Beta Tester',
                    iconUrl: `${PEANUT_API_URL}/badges/art/beta_tester.09487e5b3f85.svg`,
                },
            ],
        }

        render(<InvitesPage />)

        expect(await screen.findByRole('heading', { name: 'Get the Peanut app' })).toBeInTheDocument()
        expect(screen.queryByTestId('shared-badge-row')).not.toBeInTheDocument()
    })

    it('never covers the store button with a passkey notice in a webview that no signature matches', async () => {
        mockPasskeysMissing = true
        mockHandoffActive = true
        mockDeviceType = 'ios'
        mockAuth.user = null
        mockSearch = 'code=alice'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }

        try {
            render(<InvitesPage />)
            expect(await screen.findByRole('button', { name: 'App Store' })).toBeInTheDocument()
            expect(screen.queryByRole('dialog')).toBeNull()
        } finally {
            mockPasskeysMissing = false
            mockHandoffActive = false
            mockDeviceType = 'web'
        }
    })

    it('ignores analytics UTM while a typed system acquisition follows the normal fallback', async () => {
        mockSearch = 'code=SQUIRRELINVITESYOU&utm_campaign=summer-analytics'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'peanut',
            legacyAcquisition: { campaignTag: 'arbiverseinvitesyou' },
        }
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: [],
            claims: [{ badgeCampaign: 'arbiverseinvitesyou', outcome: 'already_owned' }],
        })

        render(<InvitesPage />)

        await waitFor(() => expect(mockClaimBadgeCampaigns).toHaveBeenCalledWith(['arbiverseinvitesyou']))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/home'))
        expect(mockPush).not.toHaveBeenCalledWith('/profile/peanut')
    })

    it('names the campaign and the reason in the unavailable warning, as a string', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        mockSearch = 'badge_campaign=utm:pix,retired'
        mockQueryResult.data = { success: true, attributionResolved: true, onboardingResolved: true, username: '' }
        mockClaimBadgeCampaigns.mockResolvedValue({
            transport: 'canonical',
            pending: [],
            claims: [
                { badgeCampaign: 'utm:pix', outcome: 'unknown' },
                { badgeCampaign: 'retired', outcome: 'expired' },
            ],
        })

        render(<InvitesPage />)

        await waitFor(() =>
            expect(warn).toHaveBeenCalledWith(
                'Badge campaign unavailable; continuing normally',
                'utm:pix=unknown, retired=expired'
            )
        )

        // The regression this pins. Sentry serializes each console argument, so the
        // previous object payload reached production as the literal "[object Object]"
        // and the warning named neither the campaign nor the reason (PEANUT-UI-SJC).
        const call = warn.mock.calls.find(([message]) => message === 'Badge campaign unavailable; continuing normally')
        expect(typeof call?.[1]).toBe('string')

        // The message must stay constant, or Sentry opens a new issue per campaign.
        expect(call?.[0]).toBe('Badge campaign unavailable; continuing normally')

        warn.mockRestore()
    })

    it('returns existing-user login to code-only badge acquisition before normal fallback', async () => {
        mockAuth.user = null
        mockSearch = 'code=offramp'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'peanut',
            legacyAcquisition: {
                campaignTag: 'offramp',
                fallback: 'normal_app',
                destination: 'offramp_migration',
            },
        }

        render(<InvitesPage />)
        fireEvent.click(await screen.findByRole('button', { name: /already have an account/i }))

        expect(mockQueuePendingBadgeCampaigns).toHaveBeenCalledWith(['offramp'], 30)
        expect(mockSaveRedirectUrl).toHaveBeenCalledTimes(1)
        expect(mockLogin).toHaveBeenCalledTimes(1)
    })

    it('keeps the store button reachable in a social in-app browser and asks for a browser only on login', async () => {
        mockIsWebview = true
        mockHandoffActive = true
        mockDeviceType = 'ios'
        mockAuth.user = null
        mockSearch = 'code=alice'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }
        mockInterceptGuestCta.mockReturnValue(true)

        try {
            render(<InvitesPage />)
            const claim = await screen.findByRole('button', { name: 'App Store' })
            expect(screen.queryByRole('button', { name: 'Create your wallet' })).toBeNull()
            expect(screen.queryByRole('dialog')).toBeNull()

            fireEvent.click(claim)
            expect(mockInterceptGuestCta).toHaveBeenCalledWith({ invite: 'alice', dest: undefined })
            expect(screen.queryByRole('dialog')).toBeNull()
            // the claim names the phone it happened on, so claims and sign-ups split by platform
            const posthog = jest.requireMock('posthog-js') as { capture: jest.Mock }
            expect(posthog.capture).toHaveBeenCalledWith(
                'invite_claim_clicked',
                expect.objectContaining({ inviter_username: 'alice', device_platform: 'ios' })
            )

            fireEvent.click(screen.getByRole('button', { name: 'Log in on web instead' }))
            expect(mockLogin).not.toHaveBeenCalled()
            expect(screen.getByRole('dialog')).toBeTruthy()
        } finally {
            mockIsWebview = false
            mockHandoffActive = false
            mockDeviceType = 'web'
        }
    })

    it.each([
        ['ios', true],
        ['android', false],
    ])('on a %s phone, tells the guest what to type when the app asks for the inviter: %s', async (device, shown) => {
        mockHandoffActive = true
        mockDeviceType = device
        mockAuth.user = null
        mockSearch = 'code=alice'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }

        try {
            render(<InvitesPage />)
            await screen.findByRole('button', { name: device === 'ios' ? 'App Store' : 'Google Play' })
            const line = screen.queryByText('When the app asks who invited you, type @alice.')
            const openApp = screen.queryByRole('link', { name: 'Open Peanut' })
            if (shown) {
                expect(line).toBeTruthy()
                expect(openApp?.getAttribute('href')).toContain('https://open.peanut.me/home?')
                expect(openApp?.getAttribute('href')).toContain('pnutdl=1')
                expect(openApp?.getAttribute('href')).toContain('invite=alice')

                fireEvent.click(openApp!)
                const posthog = jest.requireMock('posthog-js') as { capture: jest.Mock }
                expect(posthog.capture).toHaveBeenCalledWith(
                    'invite_claim_clicked',
                    expect.objectContaining({
                        invite_code: 'alice',
                        inviter_username: 'alice',
                        device_platform: 'ios',
                        via: 'open_app',
                    })
                )
                expect(mockStashInvite).toHaveBeenCalledWith('alice', 'PAYMENT_LINK')
            } else {
                expect(line).toBeNull()
                expect(openApp).toBeNull()
            }
        } finally {
            mockHandoffActive = false
            mockDeviceType = 'web'
        }
    })

    it('hands a guest wallet signup off to the stores during the migration window', async () => {
        mockAuth.user = null
        mockSearch = 'code=alice'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }
        mockInterceptGuestCta.mockReturnValue(true)

        render(<InvitesPage />)
        fireEvent.click(await screen.findByRole('button', { name: 'Create your wallet' }))

        // invite bookkeeping still runs so post-install signup recovers context
        expect(mockStashInvite).toHaveBeenCalledWith('alice', 'PAYMENT_LINK')
        expect(mockInterceptGuestCta).toHaveBeenCalledWith({ invite: 'alice', dest: undefined })
        expect(mockPush).not.toHaveBeenCalledWith('/setup?step=signup')
        // the CTA rendered for a settled guest — the impression must be armed
        const lastOpts = mockUseGuestStoreHandoff.mock.calls.at(-1)?.[0]
        expect(lastOpts?.trackImpressionWhenGuest).toBe(true)
    })

    it('carries the inviter and safe continuation into the download QR handoff', async () => {
        mockAuth.user = null
        mockSearch = 'code=alice&redirect_uri=%2Fclaim%2Fpending'
        mockQueryResult.data = {
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'alice',
        }
        mockInterceptGuestCta.mockReturnValue(true)

        render(<InvitesPage />)
        fireEvent.click(await screen.findByRole('button', { name: 'Create your wallet' }))

        expect(mockInterceptGuestCta).toHaveBeenCalledWith({ invite: 'alice', dest: '/claim/pending' })
        expect(mockSaveRedirectUrl).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('does not carry an invalid inviter or external continuation into the download handoff', async () => {
        mockAuth.user = null
        mockSearch = 'code=nobody&badge_campaign=summer&redirect_uri=https%3A%2F%2Fexample.com'
        mockQueryResult.data = {
            success: false,
            attributionResolved: false,
            onboardingResolved: false,
            username: '',
        }
        mockInterceptGuestCta.mockReturnValue(true)

        render(<InvitesPage />)
        fireEvent.click(await screen.findByRole('button', { name: 'Sign up' }))

        expect(mockStashInvite).not.toHaveBeenCalled()
        expect(mockInterceptGuestCta).toHaveBeenCalledWith({ invite: undefined, dest: undefined })
    })

    it('never arms the guest impression on the invalid-invite error view', async () => {
        mockAuth.user = null
        mockSearch = 'code=bad'
        mockQueryResult.data = {
            success: false,
            attributionResolved: false,
            onboardingResolved: false,
            username: '',
        }
        mockQueryResult.isError = true

        render(<InvitesPage />)
        expect(await screen.findByText('Invalid Invite Code')).toBeInTheDocument()

        // no CTA on this view → counting it would skew the TASK-20939 funnel
        for (const [opts] of mockUseGuestStoreHandoff.mock.calls) {
            expect(opts?.trackImpressionWhenGuest).toBe(false)
        }
    })

    it('does not persist a bad inviter alongside a valid campaign', async () => {
        mockAuth.user = null
        mockSearch = 'code=bad&utm_campaign=analytics&campaign=legacy&badge_campaign=nita'
        mockQueryResult.data = {
            success: false,
            attributionResolved: false,
            onboardingResolved: false,
            username: '',
        }

        render(<InvitesPage />)
        fireEvent.click(await screen.findByRole('button', { name: 'Sign up' }))

        expect(mockSaveToCookie).not.toHaveBeenCalled()
        expect(mockQueuePendingBadgeCampaigns).toHaveBeenCalledWith(['nita'])
        expect(mockPush).toHaveBeenCalledWith('/setup?step=signup')
    })

    describe('friend offer line (TASK-25478)', () => {
        const OFFER = 'Get $10 back when you spend $100.'
        const DEFAULT = 'Create your wallet through this link and start sending and receiving money globally.'
        const renderGuestInvite = (referralOfferEligible: boolean | undefined) => {
            mockAuth.user = null
            mockSearch = 'code=mike'
            mockQueryResult.data = {
                success: true,
                attributionResolved: true,
                onboardingResolved: true,
                username: 'mike',
                referralOfferEligible,
            }
            render(<InvitesPage />)
        }

        beforeEach(() => {
            jest.useFakeTimers({ now: new Date('2026-12-15T12:00:00Z'), doNotFake: TIMERS_EXCEPT_DATE })
        })
        afterEach(() => jest.useRealTimers())

        it('shows the offer when the api finds the visitor in a paid market', async () => {
            renderGuestInvite(true)
            expect(await screen.findByText(OFFER)).toBeInTheDocument()
            expect(screen.queryByText(DEFAULT)).not.toBeInTheDocument()
        })

        it.each([[false], [undefined]])('keeps the plain invite when the api answers %s', async (eligible) => {
            renderGuestInvite(eligible)
            expect(await screen.findByText(DEFAULT)).toBeInTheDocument()
            expect(screen.queryByText(OFFER)).not.toBeInTheDocument()
        })

        it('hides the offer until the api turns the money switch on', async () => {
            mockRealOfferSwitch = true
            const answer = async (body: unknown) => {
                mockKillSwitchesAnswer.mockResolvedValueOnce({ ok: true, status: 200, json: async () => body })
                await act(() => refreshKillSwitches())
            }
            try {
                renderGuestInvite(true)
                // before any answer
                expect(await screen.findByText(DEFAULT)).toBeInTheDocument()
                expect(screen.queryByText(OFFER)).not.toBeInTheDocument()

                // also the team phase (TASK-25295): eligible for a listed inviter, global switch off
                await answer({})
                expect(screen.queryByText(OFFER)).not.toBeInTheDocument()

                await answer({ referralV3OfferLive: false })
                expect(screen.queryByText(OFFER)).not.toBeInTheDocument()

                await answer({ referralV3OfferLive: true })
                expect(await screen.findByText(OFFER)).toBeInTheDocument()
            } finally {
                // the store keeps no reset, so later tests go back to the mocked switch
                mockRealOfferSwitch = false
                localStorage.clear()
            }
        })

        it('keeps the plain invite after the offer ends, whatever the api answers', async () => {
            jest.setSystemTime(new Date('2027-01-08T12:00:00Z'))
            renderGuestInvite(true)
            expect(await screen.findByText(DEFAULT)).toBeInTheDocument()
            expect(screen.queryByText(OFFER)).not.toBeInTheDocument()
        })
    })

    describe('shared badge (TASK-25435)', () => {
        const renderBadgeInvite = (search: string, badges?: unknown[]) => {
            mockAuth.user = null
            mockSearch = search
            mockQueryResult.data = {
                success: true,
                attributionResolved: true,
                onboardingResolved: true,
                username: 'konrad',
            }
            mockOtherQueryData.person = badges ? { username: 'konrad', badges } : undefined
            render(<InvitesPage />)
        }
        const betaTester = {
            code: 'BETA_TESTER',
            name: 'Beta Tester',
            publicDescription: "They're in the lab with us.",
            iconUrl: `${PEANUT_API_URL}/badges/art/beta_tester.09487e5b3f85.svg`,
        }

        it('shows the badge row above the title for a badge the inviter holds', async () => {
            renderBadgeInvite('code=konrad&badge=beta_tester', [betaTester])

            const row = await screen.findByTestId('shared-badge-row')
            // S-1, S-2: one compact line, so the log-in link stays above the fold at 375x667
            expect(row).toHaveTextContent(/^konrad earned Beta Tester$/)
            expect(screen.queryByText("They're in the lab with us.")).not.toBeInTheDocument()
            expect(row.querySelector('img')).toHaveClass('size-6')
            expect(screen.getByRole('heading', { name: 'konrad invited you to Peanut' })).toBeInTheDocument()
            expect(row.compareDocumentPosition(screen.getByRole('heading'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        })

        it.each([
            ['an unknown code', 'code=konrad&badge=not_a_badge', [betaTester]],
            ['a code the inviter does not show', 'code=konrad&badge=shhhhh', [betaTester]],
            ['a malformed code', 'code=konrad&badge=../x', [betaTester]],
            ['a missing profile', 'code=konrad&badge=beta_tester', undefined],
            ['an ended badge', 'code=konrad&badge=beta_tester', [{ ...betaTester, isActive: false }]],
        ])("keeps today's page for %s", async (_case, search, badges) => {
            renderBadgeInvite(search, badges)
            expect(await screen.findByRole('heading', { name: 'konrad invited you to Peanut' })).toBeInTheDocument()
            expect(screen.queryByTestId('shared-badge-row')).not.toBeInTheDocument()
        })

        it('the page view and the sign-up tap carry the badge code, and the badge is never claimed', async () => {
            const posthog = jest.requireMock('posthog-js') as { capture: jest.Mock }
            renderBadgeInvite('code=konrad&badge=beta_tester', [betaTester])

            fireEvent.click(await screen.findByRole('button', { name: 'Create your wallet' }))

            expect(posthog.capture).toHaveBeenCalledWith('invite_page_viewed', {
                invite_code: 'konrad',
                inviter_username: 'konrad',
                badge_code: 'BETA_TESTER',
                device_platform: 'web',
            })
            expect(posthog.capture).toHaveBeenCalledWith('invite_claim_clicked', {
                invite_code: 'konrad',
                inviter_username: 'konrad',
                campaign_tags: [],
                badge_code: 'BETA_TESTER',
                device_platform: 'web',
            })
            expect(mockQueuePendingBadgeCampaigns).not.toHaveBeenCalled()
            expect(mockClaimBadgeCampaigns).not.toHaveBeenCalled()
            expect(mockStashInvite).toHaveBeenCalledWith('konrad', 'PAYMENT_LINK')
        })

        it('routes a logged-in visitor to the inviter profile as before, without claiming', async () => {
            mockSearch = 'code=konrad&badge=beta_tester'
            mockQueryResult.data = {
                success: true,
                attributionResolved: true,
                onboardingResolved: true,
                username: 'konrad',
            }
            render(<InvitesPage />)
            await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/profile/konrad'))
            expect(mockClaimBadgeCampaigns).not.toHaveBeenCalled()
        })
    })

    describe('existing-user login failures', () => {
        const passkeyError = (code: string) => Object.assign(new Error(code), { name: 'PasskeyError', code })
        const tapLogIn = async () => {
            mockAuth.user = null
            mockSearch = 'code=alice'
            mockQueryResult.data = {
                success: true,
                attributionResolved: true,
                onboardingResolved: true,
                username: 'alice',
            }
            render(<InvitesPage />)
            fireEvent.click(await screen.findByRole('button', { name: /already have an account/i }))
        }

        it('PASSKEY_NOT_FOUND opens the recovery drawer instead of a toast', async () => {
            mockLogin.mockRejectedValueOnce(passkeyError('PASSKEY_NOT_FOUND'))
            await tapLogIn()
            expect(await screen.findByTestId('login-recovery')).toBeInTheDocument()
            expect(mockToastError).not.toHaveBeenCalled()

            fireEvent.click(screen.getByText('drawer retry'))
            await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(2))
        })

        it('another login error keeps the toast and opens no drawer', async () => {
            mockLogin.mockRejectedValueOnce(passkeyError('LOGIN_ERROR'))
            await tapLogIn()
            await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1))
            expect(screen.queryByTestId('login-recovery')).not.toBeInTheDocument()
        })
    })
})
