/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react'
import { rainApi } from '@/services/rain'
import { ApiError } from '@/services/api-error'
import { useCardFlow } from '../useCardFlow'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import type { RailCapability } from '@/types/capabilities'

const mockCapture = jest.fn()
let mockFunded = true
let mockState = 'add-card'
let mockOverview: Record<string, unknown> | undefined
let mockOverviewLoading = false
let mockOneShot = false
let mockUser: { user: { userId: string } } | null = { user: { userId: 'user-1' } }
let mockRainRails: Array<{ id: string; reason?: { code: string; userMessage: string } }> = []
const mockCapabilities = () =>
    withFeatureReport(
        {
            rails: mockRainRails.map(
                (rail) =>
                    ({
                        provider: 'rain',
                        method: 'CARD_RAIN',
                        channel: 'card',
                        country: 'GLOBAL',
                        currency: 'USD',
                        status: 'requires-info',
                        ...rail,
                    }) as RailCapability
            ),
            nextActions: [],
        },
        { identity: { status: 'verified' } }
    )
const mockInvalidateQueries = jest.fn()
let mockUserFetching = 0
const mockQueryClient = { invalidateQueries: mockInvalidateQueries, isFetching: () => mockUserFetching }

const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({
    notFound: jest.fn(),
    useRouter: () => ({ push: mockRouterPush }),
}))
jest.mock('@tanstack/react-query', () => ({
    useQuery: () => ({ data: undefined, isLoading: false, error: null, refetch: jest.fn() }),
    useQueryClient: () => mockQueryClient,
    useIsFetching: () => mockUserFetching,
}))
jest.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}))
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))
jest.mock('@/services/card', () => ({
    cardApi: { getInfo: jest.fn() },
}))
jest.mock('@/services/rain', () => ({
    rainApi: { applyForCard: jest.fn(), getCardApplyReadiness: jest.fn() },
}))
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => null,
    useAuth: () => ({
        user: mockUser && {
            ...mockUser,
            identityVerification: { status: 'verified', oneShot: mockOneShot },
            capabilities: mockCapabilities(),
        },
        fetchUser: jest.fn(),
    }),
}))
jest.mock('@/hooks/useRainCardOverview', () => ({
    RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview',
    useRainCardOverview: () => ({ overview: mockOverview, isLoading: mockOverviewLoading, error: null }),
}))
jest.mock('@/components/Card/cardState.utils', () => ({
    computeCardState: () => (mockOverviewLoading ? 'loading' : mockState),
}))
jest.mock('@/components/Card/cardApply.utils', () => ({
    pollUntilApplyAdvances: jest.fn(),
    pollUntilReady: jest.fn(),
}))
jest.mock('@/app/actions/sumsub', () => ({
    initiateSelfHealResubmission: jest.fn(),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ hasSufficientSpendableBalance: () => mockFunded }),
}))

jest.mock('@/hooks/wallet/useGrantSessionKey', () => ({
    useGrantSessionKey: () => ({ serializeGrant: jest.fn() }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: mockCapabilities(),
        railsForProvider: (provider: string) => (provider === 'rain' ? mockRainRails : []),
        nextActionsForRail: () => [],
        isLoading: false,
    }),
}))
jest.mock('@/hooks/useHostedVerification', () => ({
    useHostedVerification: () => ({ start: jest.fn(), error: null }),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }),
}))
jest.mock('@/features/paperwork-verification/useKycFeatureActivation', () => ({
    useKycFeatureActivation: () => ({ allowed: true, activate: async () => true }),
}))
jest.mock('@/hooks/useSafeBack', () => ({
    useSafeBack: () => jest.fn(),
}))
jest.mock('@/hooks/useSumsubReloadResume', () => ({
    useSumsubReloadResume: jest.fn(),
}))
const mockStartAction = jest.fn()
jest.mock('@/hooks/useZeroDev', () => ({ useZeroDev: () => ({ address: '0xA' }) }))
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({ address: '0xA', isKernelClientReady: true }),
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({ handleStartAction: mockStartAction, blockIfFinal: () => false }),
}))

const mockApplyForCard = rainApi.applyForCard as jest.Mock

describe('Rain identity waiting acceptance', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockApplyForCard.mockReset()
        mockUserFetching = 0
        mockFunded = true
        mockOneShot = false
        mockState = 'add-card'
        mockOverview = undefined
        mockOverviewLoading = false
        mockUser = { user: { userId: 'user-1' } }
        mockRainRails = []
        window.localStorage.clear()
    })
    it.each([
        ['pending-identity', { status: 'pending-identity' }, false],
        ['one-shot pending without a provider user', { status: 'pending' }, true],
    ] as const)('%s stays waiting without a false issuance failure', async (_label, response, oneShot) => {
        mockOneShot = oneShot
        mockApplyForCard.mockResolvedValue(response)
        const { result, rerender } = renderHook(() => useCardFlow())
        await act(async () => {
            await result.current.handleApply(true)
        })
        expect(result.current.applyError).toBeNull()
        expect(result.current.sumsubToken).toBeNull()
        if (oneShot) {
            expect(mockCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.CARD_APPLY_SUCCEEDED, expect.anything())
            expect(window.localStorage.getItem('card_issuance_celebration_pending_v1:user-1')).toBeNull()
        }
        mockOverview = { cards: [], status: { hasApplication: true, railStatus: 'ENABLED' } }
        rerender()
        expect(result.current.applyError).toBeNull()
    })
    // TASK-24764: the API answers this while work holds the card of a user verified before Smart Paperwork
    // (an identity check, a residence change). "Failed to apply for card" was false and its retry never worked.
    it('a user verified before Smart Paperwork waits on the ID check, then applies when they come back', async () => {
        mockApplyForCard
            .mockResolvedValueOnce({ status: 'pending' })
            .mockResolvedValueOnce({ status: 'pending', rainUserId: 'rain-1' })
        const first = renderHook(() => useCardFlow())

        await act(async () => {
            await first.result.current.handleApply(true)
        })

        expect(first.result.current.pendingApplication).toBe('pending-identity')
        expect(first.result.current.applyError).toBeNull()
        expect(mockCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.CARD_APPLY_FAILED, expect.anything())
        expect(mockCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.CARD_APPLY_SUCCEEDED, expect.anything())
        expect(window.localStorage.getItem('card_issuance_celebration_pending_v1:user-1')).toBeNull()

        // The wait screen has no apply control and nothing re-applies by itself: the person leaves and
        // opens the card page again, which starts without the wait.
        first.unmount()
        const { result } = renderHook(() => useCardFlow())
        expect(result.current.pendingApplication).toBeNull()

        await act(async () => {
            await result.current.handleApply(true)
        })

        expect(result.current.applyError).toBeNull()
        expect(mockApplyForCard).toHaveBeenCalledTimes(2)
        expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.CARD_APPLY_SUCCEEDED, { outcome: 'pending' })
        expect(window.localStorage.getItem('card_issuance_celebration_pending_v1:user-1')).toBe('1')
    })

    it('shows the lease retry message without losing the terms step', async () => {
        const message = 'We could not confirm your card application. Please try again in 5 minutes.'
        mockApplyForCard
            .mockResolvedValueOnce({ status: 'terms-required', isUsResident: false })
            .mockRejectedValueOnce(new ApiError(message, { status: 409, code: 'application-outcome-unknown' }))
        const { result } = renderHook(() => useCardFlow())

        await act(async () => {
            await result.current.handleApply()
        })
        expect(result.current.pendingTerms).toEqual({ isUsResident: false })

        await act(async () => {
            await result.current.handleApply(true)
        })
        expect(result.current.pendingTerms).toEqual({ isUsResident: false })
        expect(result.current.pendingApplication).toBeNull()
        expect(result.current.applyError).toBe(message)
    })

    it('opens an incomplete email-token session in the SDK', async () => {
        mockApplyForCard.mockResolvedValue({ status: 'incomplete', sumsubAccessToken: 'email-token' })
        const { result } = renderHook(() => useCardFlow())
        await act(async () => {
            await result.current.handleApply()
        })
        expect(result.current.sumsubToken).toBe('email-token')
        expect(result.current.applyError).toBeNull()
    })
})
