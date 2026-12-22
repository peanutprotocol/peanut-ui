import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import type { IdentityVerificationStatus, RailCapability } from '@/types/capabilities'
import { normalizeResidence } from '@/utils/residence-profile'
/**
 * useActivationStatus gathers the onboarding inputs from data Home already
 * loads; the rules themselves are pinned in activation-step.utils.test.ts.
 * This suite checks the wiring: which API field, balance and eligibility
 * signal feeds which row.
 */
import { renderHook } from '@testing-library/react'
import { useActivationStatus } from '@/hooks/useActivationStatus'

let mockPathname = '/home'
let mockCountry: string | null = 'BR'
let mockBankingRestricted = false
let mockCardRestricted = false
let mockRefused = false
let mockCardOffered: boolean | undefined = undefined
const mockGeo = jest.fn((_options: { enabled: boolean }) => ({ countryCode: mockCountry }))
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }))
jest.mock('@/hooks/useGeoLocation', () => ({ useGeoLocation: (options: { enabled: boolean }) => mockGeo(options) }))
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: mockBankingRestricted, card: mockCardRestricted }),
}))
const mockUseAuth = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => {
        const auth = mockUseAuth()
        return {
            ...auth,
            user: auth.user && {
                ...auth.user,
                identityVerification: { status: mockIdentityStatus },
                capabilities: mockCapabilities(),
            },
        }
    },
}))

let mockBalance: bigint | undefined = 0n
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ balance: mockBalance, isFetchingBalance: false }),
}))

type MockRail = { provider: string; status: string; operations?: Record<string, string> }
let mockRails: MockRail[] = []
const mockCapabilities = () => {
    const caps = withFeatureReport(
        { rails: mockRails as RailCapability[], nextActions: [] },
        { identity: { status: mockIdentityStatus } }
    )
    return mockRefused
        ? {
              ...caps,
              features: {
                  ...caps.features,
                  card: { state: 'refused', ...(mockCardOffered !== undefined ? { offered: mockCardOffered } : {}) },
              },
          }
        : caps
}
jest.mock('@/hooks/useCapabilities', () => ({
    // canDo mirrors the real hook: per-op status, falling back to the rail status
    useCapabilities: () => ({
        capabilities: mockCapabilities(),
        isLoading: false,
        nextActions: [],
        rails: mockRails,
        railsForProvider: (provider: string) => mockRails.filter((rail) => rail.provider === provider),
        canDo: (op: string, opts?: { provider?: string }) =>
            mockRails.some(
                (rail) =>
                    (opts?.provider === undefined || rail.provider === opts.provider) &&
                    (rail.operations?.[op] ?? rail.status) === 'enabled'
            ),
    }),
}))

let mockOverview: unknown = undefined
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({ overview: mockOverview }),
}))

let mockCanSpendViaCard = false
let mockHoldsCard = false
jest.mock('@/hooks/useCardSurfaceAccess', () => ({
    useCardSurfaceAccess: () => ({
        canSpendPathViaCard: mockCanSpendViaCard,
        holdsCardOrApplication: mockHoldsCard,
    }),
}))

let mockCardInfo: unknown = { isEligible: false }
let mockCardInfoError: unknown = null
jest.mock('@/hooks/useCardInfo', () => ({
    useCardInfo: () => ({ cardInfo: mockCardInfo, error: mockCardInfoError }),
}))

let mockIdentityStatus: IdentityVerificationStatus = 'not_started'
let mockTerminalFailure = false
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({
        status: mockIdentityStatus,
        isRegionRestricted: false,
        isTerminalFailure: mockTerminalFailure,
    }),
}))

let mockCardPromotionDisabled = false
jest.mock('@/hooks/useFeatureFlag', () => ({
    useFeatureFlags: () => (flagKey: string) => flagKey === 'card-promotion-disabled' && mockCardPromotionDisabled,
}))

const BLOCKED_QR_RAIL = {
    id: 'manteca.pix_br',
    provider: 'manteca',
    channel: 'bank',
    status: 'blocked',
    operations: { pay: 'blocked' },
}

const QR_RAIL = {
    id: 'manteca.pix_br',
    provider: 'manteca',
    channel: 'bank',
    status: 'enabled',
    operations: { pay: 'enabled' },
}

function setup(user: Record<string, unknown> = {}) {
    mockUseAuth.mockReturnValue({ user: { user: { userId: 'u1', isActivated: false, ...user } } })
    return renderHook(() => useActivationStatus())
}

beforeEach(() => {
    mockPathname = '/home'
    mockCountry = 'BR'
    mockBankingRestricted = false
    mockRefused = false
    mockBalance = 0n
    mockRails = []
    mockOverview = undefined
    mockCanSpendViaCard = false
    mockHoldsCard = false
    mockCardInfo = { isEligible: false }
    mockCardInfoError = null
    mockIdentityStatus = 'not_started'
    mockCardRestricted = false
    mockTerminalFailure = false
    mockCardPromotionDisabled = false
})

describe('useActivationStatus', () => {
    it('a new user starts on verify', () => {
        const { result } = setup({ activationMilestone: 'registered' })
        expect(result.current.onboarding.step).toBe('verify')
        expect(result.current.isOnboardingComplete).toBe(false)
    })

    it('reads the identity status for the verify row', () => {
        mockIdentityStatus = 'processing'
        expect(setup({ activationMilestone: 'registered' }).result.current.onboarding.verify).toBe('in_review')
    })

    it('$0.17 in the wallet ticks Add money while the milestone lags at verified', () => {
        mockIdentityStatus = 'verified'
        mockRails = [QR_RAIL]
        mockBalance = 170000n
        const { result } = setup({ activationMilestone: 'verified' })
        expect(result.current.onboarding.addMoneyDone).toBe(true)
        expect(result.current.onboarding.step).toBe('first_payment')
    })

    it('card collateral ticks Add money with an empty wallet', () => {
        mockIdentityStatus = 'verified'
        mockOverview = { balance: { spendingPower: 2500, inTransitToCollateralCents: 0 } }
        expect(setup({ activationMilestone: 'verified' }).result.current.onboarding.addMoneyDone).toBe(true)
    })

    it('card access and a QR rail pick card_qr; the kill switch drops the card arm', () => {
        mockCanSpendViaCard = true
        mockRails = [QR_RAIL]
        expect(setup().result.current.onboarding.firstPaymentRoute).toBe('card_qr')
        mockCardPromotionDisabled = true
        expect(setup().result.current.onboarding.firstPaymentRoute).toBe('qr')
        mockRails = [BLOCKED_QR_RAIL]
        expect(setup().result.current.onboarding.firstPaymentRoute).toBe('none')
    })

    it('API activation completes onboarding; isActivated stays the API value', () => {
        const { result } = setup({ isActivated: true, activationMilestone: 'activated' })
        expect(result.current.isOnboardingComplete).toBe(true)
        expect(result.current.isActivated).toBe(true)
    })

    it('a send never completes onboarding for a user who can spend', () => {
        mockIdentityStatus = 'verified'
        mockRails = [QR_RAIL]
        const { result } = setup({ activationMilestone: 'funded', firstPaymentAt: '2026-09-20T00:00:00Z' })
        expect(result.current.isOnboardingComplete).toBe(false)
        expect(result.current.onboarding.step).toBe('first_payment')
    })

    it('no card and QR pay blocked: complete once verified and funded — isActivated stays false', () => {
        mockIdentityStatus = 'verified'
        mockRails = [BLOCKED_QR_RAIL]
        const { result } = setup({ activationMilestone: 'funded' })
        expect(result.current.isOnboardingComplete).toBe(true)
        expect(result.current.isActivated).toBe(false)
    })

    it('card eligibility loading: the route is pending and the list does not hand over', () => {
        mockIdentityStatus = 'verified'
        mockCardInfo = undefined
        const { result } = setup({ activationMilestone: 'funded' })
        expect(result.current.onboarding.firstPaymentRoute).toBe('pending')
        expect(result.current.isOnboardingComplete).toBe(false)
    })

    it('card eligibility failed to load: the row falls back to the QR answer, no endless placeholder', () => {
        mockIdentityStatus = 'verified'
        mockCardInfo = undefined
        mockCardInfoError = new Error('card info 500')
        mockRails = [QR_RAIL]
        expect(setup({ activationMilestone: 'funded' }).result.current.onboarding.firstPaymentRoute).toBe('qr')
        mockRails = [BLOCKED_QR_RAIL]
        expect(setup({ activationMilestone: 'funded' }).result.current.onboarding.firstPaymentRoute).toBe('none')
    })

    it('a final ID decision with no rail: verify is failed and QR is not a path', () => {
        mockIdentityStatus = 'failed'
        mockTerminalFailure = true
        const { onboarding } = setup({ activationMilestone: 'registered' }).result.current
        expect(onboarding.verify).toBe('failed')
        expect(onboarding.firstPaymentRoute).toBe('none')
    })

    it('a final ID decision on a user whose pool rail already pays: verify done, QR stays open', () => {
        mockIdentityStatus = 'failed'
        mockTerminalFailure = true
        mockRails = [QR_RAIL]
        const { onboarding } = setup({ activationMilestone: 'registered' }).result.current
        expect(onboarding.verify).toBe('done')
        expect(onboarding.firstPaymentRoute).toBe('qr')
    })

    it('no ID check but an enabled bank rail (a partner verified them before): verify done', () => {
        mockRails = [{ provider: 'bridge', status: 'enabled' }]
        expect(setup({ activationMilestone: 'funded' }).result.current.onboarding.verify).toBe('done')
    })

    it.each([
        ['BR', 'DE', 'card_qr'],
        ['AR', null, 'card_qr'],
        ['DE', 'BR', 'card_qr'],
        ['US', 'DE', 'card'],
        [null, null, 'card'],
    ])('card offer for residence %s and location %s uses %s', (declared, geo, route) => {
        mockCountry = geo
        mockCanSpendViaCard = true
        mockUseAuth.mockReturnValue({
            user: { user: { userId: 'u1' }, residence: normalizeResidence({ declared, verified: null }) },
        })
        expect(renderHook(() => useActivationStatus()).result.current.onboarding.firstPaymentRoute).toBe(route)
    })

    it('uses verified residence ahead of a declaration', () => {
        mockCountry = null
        mockUseAuth.mockReturnValue({
            user: { user: { userId: 'u1' }, residence: normalizeResidence({ declared: 'AR', verified: 'HK' }) },
        })
        expect(renderHook(() => useActivationStatus()).result.current.onboarding.firstPaymentRoute).toBe('none')
    })

    it('leaves no setup prompt when banking and a new card are refused, even while /card loads', () => {
        mockCountry = 'JP'
        mockBankingRestricted = true
        mockCardInfo = undefined
        mockRefused = true
        expect(setup().result.current.onboarding).toMatchObject({
            step: 'completed',
            firstPaymentRoute: 'none',
            firstPaymentDone: false,
        })
        mockCountry = 'AR'
        expect(setup().result.current.onboarding).toMatchObject({ step: 'verify', firstPaymentRoute: 'qr' })
    })

    // api#2653 refuses a first ID check for these residents unless a QR scan asked for it
    it('a visitor in Argentina whose residence opens no account or card is not sent to an ID check', () => {
        mockCountry = 'AR'
        mockBankingRestricted = true
        mockCardRestricted = true
        mockCardInfo = null
        expect(setup().result.current).toMatchObject({ promoteQr: false, onboarding: { step: 'completed' } })

        // the API does not refuse someone a partner already approved, or with a second residence
        mockRails = [{ provider: 'bridge', status: 'enabled' }]
        expect(setup().result.current.promoteQr).toBe(true)
        mockRails = []
        mockUseAuth.mockReturnValue({
            user: { user: { userId: 'u1' }, residence: { declared: { country: 'CN', secondCountry: 'DE' } } },
        })
        expect(renderHook(() => useActivationStatus()).result.current.promoteQr).toBe(true)

        // a check already started or passed keeps the QR step
        mockIdentityStatus = 'verified'
        expect(setup().result.current.promoteQr).toBe(true)
    })

    it('preserves a held card when the feature refuses new cards', () => {
        mockCountry = 'DE'
        mockRefused = true
        mockCanSpendViaCard = true
        mockHoldsCard = true
        expect(setup().result.current.onboarding.firstPaymentRoute).toBe('card')
    })

    it('ends a bank-only checklist at funding even if /card disagrees with the refusal', () => {
        mockCountry = 'HK'
        mockRefused = true
        mockCanSpendViaCard = true
        mockIdentityStatus = 'verified'
        expect(setup().result.current.onboarding).toMatchObject({ step: 'add_money', firstPaymentRoute: 'none' })
        expect(setup({ activationMilestone: 'funded' }).result.current.isOnboardingComplete).toBe(true)
    })

    it.each(['/send', '/receipt/abc', '/dev/attention'])('disables geo lookups on %s', (path) => {
        mockPathname = path
        setup()
        expect(mockGeo).toHaveBeenLastCalledWith({ enabled: false })
    })

    it('an issued card or a card application marks the card as held', () => {
        mockCanSpendViaCard = true
        mockHoldsCard = true
        expect(setup().result.current.onboarding.cardHeld).toBe(true)
    })

    it('keeps QR onboarding when a user in a card-offered residence deliberately picked QR at signup', () => {
        mockCountry = 'HK'
        mockRefused = true
        mockCardOffered = true
        mockCardRestricted = true
        mockIdentityStatus = 'verified'
        mockUseAuth.mockReturnValue({
            user: {
                user: { userId: 'u1', activationMilestone: 'funded' },
                residence: normalizeResidence({ declared: 'HK', verified: 'HK' }),
                signupPreferences: { fundingChannel: 'bank', paymentChannel: 'qr' },
            },
        })
        expect(renderHook(() => useActivationStatus()).result.current.onboarding).toMatchObject({
            step: 'first_payment',
            firstPaymentRoute: 'qr',
        })
        mockCardOffered = undefined
        mockCardRestricted = false
    })

    it('ignores a forced-choice QR preference when the card is not offered for the residence', () => {
        mockCountry = 'CN'
        mockBankingRestricted = true
        mockCardRestricted = true
        mockRefused = true
        mockCardOffered = false
        mockUseAuth.mockReturnValue({
            user: {
                user: { userId: 'u1' },
                residence: normalizeResidence({ declared: 'CN', verified: null }),
                signupPreferences: { fundingChannel: 'crypto', paymentChannel: 'qr' },
            },
        })
        expect(renderHook(() => useActivationStatus()).result.current.onboarding).toMatchObject({
            step: 'completed',
            firstPaymentRoute: 'none',
        })
        mockCardOffered = undefined
        mockCardRestricted = false
    })

    it('before the user loads, nothing is complete', () => {
        mockUseAuth.mockReturnValue({ user: null })
        const { result } = renderHook(() => useActivationStatus())
        expect(result.current.isOnboardingComplete).toBe(false)
        expect(result.current.isLoading).toBe(true)
    })
})
