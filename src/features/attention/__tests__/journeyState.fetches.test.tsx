/**
 * Off Home only the terms prompt, banners and inline notices can show, so the
 * manager fetches the data that only Home's asks read on Home alone.
 */
import { renderHook } from '@testing-library/react'
import type { FeatureReport } from '@/types/capabilities'

let mockFeatures: FeatureReport | undefined

let mockPathname = '/home'
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }))

const mockQueryOptions: { queryKey: unknown[]; enabled?: boolean }[] = []
let mockRewardsResult: { isPending: boolean; isError: boolean; data?: unknown } | undefined
jest.mock('@tanstack/react-query', () => ({
    // the shared GET /rewards options pass through as written
    queryOptions: (options: unknown) => options,
    useQuery: (options: { queryKey: unknown[]; enabled?: boolean }) => {
        mockQueryOptions.push(options)
        const result = { data: undefined, isLoading: false, isError: false, refetch: jest.fn() }
        if (options.queryKey[0] === 'rewards' && mockRewardsResult) return { ...result, ...mockRewardsResult }
        // the rewards gate re-renders once after mount, which can refetch the attention query
        return result
    },
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-a' } }, isFetchingUser: false }),
}))
let mockPromoteQr = true
jest.mock('@/hooks/useActivationStatus', () => ({
    useActivationStatus: () => ({ onboarding: null, promoteQr: mockPromoteQr, isActivated: true, isLoading: false }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: { rails: [], nextActions: [], restrictions: [], features: mockFeatures },
        nextActions: [],
        rails: [],
        canDo: () => false,
        railsForProvider: () => [],
        channelOf: () => null,
        isLoading: false,
    }),
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: false }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({
        status: undefined,
        needsAction: false,
        isTerminalFailure: false,
        isRegionRestricted: false,
    }),
}))
jest.mock('@/hooks/useBlockedCard', () => ({ useBlockedCard: () => ({ blockedCard: null }) }))
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({
        overview: { cards: [{ id: 'card-1', status: 'ACTIVE' }], status: {} },
        isLoading: false,
    }),
}))
const mockFundingAccess = jest.fn((_: { enabled?: boolean }) => ({ isLoading: false, access: undefined }))
jest.mock('@/hooks/useCardFundingAccess', () => ({
    useCardFundingAccess: (options: { enabled?: boolean }) => mockFundingAccess(options),
}))
jest.mock('@/hooks/useCardInfo', () => ({
    useCardInfo: () => ({ cardInfo: undefined, isEligible: false, isLoading: false, error: undefined }),
}))
jest.mock('@/hooks/useCardSurfaceAccess', () => ({
    useCardSurfaceAccess: () => ({ showCardSurface: false, canSpendPathViaCard: false }),
}))
jest.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlags: () => () => false }))
const mockArrival = jest.fn((_: boolean) => ({ arrival: null, checked: true }))
jest.mock('@/features/home/useArrivalPrompt', () => ({ useArrivalPrompt: (enabled: boolean) => mockArrival(enabled) }))
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    useKillSwitches: () => ({
        enableFullMaintenance: false,
        enableMaintenanceBanner: false,
        maintenanceBannerPaths: [],
    }),
}))
jest.mock('@/hooks/useNotifications', () => ({
    useNotifications: () => ({
        oneSignalInitialized: true,
        pushStatusRead: true,
        isPermissionGranted: true,
        isPermissionDenied: false,
        isPushOptedIn: true,
        contextualPromptShownThisSession: false,
    }),
}))
const mockHistory = jest.fn((_: { enabled?: boolean }) => ({ data: undefined }))
jest.mock('@/hooks/useTransactionHistory', () => ({
    useTransactionHistory: (options: { enabled?: boolean }) => mockHistory(options),
}))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({ useDepositAccountsEnabled: () => true }))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ balance: undefined }) }))

import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { CONSENT_STATUS_QUERY_KEY, useJourneyState } from '../journeyState'

const enabledFor = (key: unknown) => mockQueryOptions.findLast((options) => options.queryKey[0] === key)?.enabled

beforeEach(() => {
    mockPromoteQr = true
    mockFeatures = undefined
    mockRewardsResult = undefined
    mockQueryOptions.length = 0
    jest.clearAllMocks()
})

test.each([
    ['on', true],
    ['refused', false],
    ['pending', false],
] as const)('QR availability follows the canonical %s feature report', (state, expected) => {
    mockFeatures = {
        qr: { state },
        card: { state: 'refused' },
        local: { state: 'refused', accounts: {} },
        bank: { state: 'refused', accounts: {} },
    }
    const { result } = renderHook(() => useJourneyState())
    expect(result.current.qr.canPayNow).toBe(expected)
    mockPromoteQr = false
    expect(renderHook(() => useJourneyState()).result.current.qr).toMatchObject({
        canPayNow: false,
        verifyOpensQr: false,
    })
})

test.each([
    ['/home', true],
    ['/send', false],
    ['/receipt/abc', false],
])('on %s the data only Home reads is fetched: %s', (pathname, onHome) => {
    mockPathname = pathname
    renderHook(() => useJourneyState())

    expect(mockFundingAccess).toHaveBeenLastCalledWith({ enabled: onHome })
    expect(mockHistory).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: onHome }))
    expect(mockArrival).toHaveBeenLastCalledWith(onHome)
    expect(enabledFor('cashStatus')).toBe(onHome)
    // GET /rewards says which rewards screen this user has, so Home reads it for every user, and only Home
    expect(enabledFor('rewards')).toBe(onHome)
    expect(enabledFor(DEPOSIT_ACCOUNTS_QUERY_KEY[0])).toBe(onHome)
    // the terms prompt opens on any route, so its status is read everywhere
    expect(enabledFor(CONSENT_STATUS_QUERY_KEY)).toBe(true)
})

test('the diagnostics page loads Home facts without raising a travel arrival', () => {
    mockPathname = '/dev/attention'
    renderHook(() => useJourneyState())
    expect(mockFundingAccess).toHaveBeenLastCalledWith({ enabled: true })
    expect(mockHistory).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: true }))
    expect(enabledFor(DEPOSIT_ACCOUNTS_QUERY_KEY[0])).toBe(true)
    expect(mockArrival).toHaveBeenLastCalledWith(false)
})

test.each(['/card', '/card/', '/card/add-to-wallet/'])(
    'on %s card funding access is fetched while Home-only data stays off',
    (pathname) => {
        mockPathname = pathname
        renderHook(() => useJourneyState())
        expect(mockFundingAccess).toHaveBeenLastCalledWith({ enabled: true })
        expect(mockHistory).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }))
        expect(mockArrival).toHaveBeenLastCalledWith(false)
        expect(enabledFor('cashStatus')).toBe(false)
        expect(enabledFor('rewards')).toBe(false)
        expect(enabledFor(DEPOSIT_ACCOUNTS_QUERY_KEY[0])).toBe(false)
    }
)

test('a failed GET /rewards leaves the friend offer unknown, so Home keeps its saved card', () => {
    mockPathname = '/home'
    mockRewardsResult = { isPending: false, isError: true }
    expect(renderHook(() => useJourneyState()).result.current.myFriendOffer).toBeUndefined()
    // an answer without an offer is a confirmed "no card", which clears the saved one
    mockRewardsResult = { isPending: false, isError: false }
    expect(renderHook(() => useJourneyState()).result.current.myFriendOffer).toBeNull()
})

test('a failed refetch keeps the friend offer this session already confirmed', () => {
    mockPathname = '/home'
    const offer = { spentUsd: 5, targetUsd: 20, rewardUsd: 5, spendEndDate: null, state: 'active', unlocksAt: null }
    mockRewardsResult = { isPending: false, isError: true, data: { myFriendOffer: offer, offerStopped: false } }
    expect(renderHook(() => useJourneyState()).result.current.myFriendOffer).not.toBeUndefined()
})
