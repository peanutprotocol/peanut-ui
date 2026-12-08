jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { act, renderHook } from '@testing-library/react'
import { useZeroDev } from '../useZeroDev'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { CLIPBOARD_READ_KEY } from '@/utils/deferred-link'

const mockAcceptInvite = jest.fn()
const mockRemoveFromCookie = jest.fn()
const mockSaveToCookie = jest.fn()
const mockSaveToLocalStorage = jest.fn()
const mockSetWebAuthnKey = jest.fn()
const mockSettleAcceptedInviteAcquisition = jest.fn()
const mockCapture = jest.fn()
const mockCaptureException = jest.fn()
const mockToWebAuthnKey = jest.fn()
const mockClaimAndSettlePendingBadgeCampaigns = jest.fn()
const mockIsConfirmedBadgeCampaignClaim = jest.fn()
const mockIsUnavailableBadgeCampaignClaim = jest.fn()
const mockPersistRegistrationBadgeCampaignDestination = jest.fn()
const mockSettleCardCampaignContinuation = jest.fn()
const mockEnsureSignupAttributionForRegistration = jest.fn()
const mockMarkSignupAttributionPending = jest.fn()
const mockAttachSignupAttribution = jest.fn()
const mockSignupAnalyticsState = jest.fn()
const mockNativeCallback = jest.fn()
const mockCreateNativeSignMessageCallback = jest.fn((_rpId: string, _credentialId: string) => mockNativeCallback)
var mockAndroidNative = false
jest.mock('@/utils/passkeyCeremony.utils', () => ({
    ...jest.requireActual('@/utils/passkeyCeremony.utils'),
    guardPasskeyCeremony: (ceremony: () => unknown) => ceremony(),
}))
jest.mock('@/utils/native-webauthn', () => ({
    createNativeSignMessageCallback: (...args: unknown[]) =>
        mockCreateNativeSignMessageCallback(args[0] as string, args[1] as string),
}))
let mockPendingBadgeCampaigns: string[] = []

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: null,
        logoutUser: jest.fn(),
        hydrateLoginSession: jest.fn().mockResolvedValue({ user: { userId: 'registered-user' } }),
    }),
}))
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({
        setWebAuthnKey: mockSetWebAuthnKey,
        getClientForChain: jest.fn(),
        ensureClientForChain: jest.fn(),
    }),
}))
jest.mock('@/context/loadingStates.context', () => {
    const React = jest.requireActual<typeof import('react')>('react')
    return { loadingStateContext: React.createContext({ setLoadingState: jest.fn() }) }
})
jest.mock('@/hooks/useZeroDevFlow', () => ({
    useZeroDevFlow: () => ({
        isKernelClientReady: true,
        isRegistering: false,
        isLoggingIn: false,
        isSendingUserOp: false,
        address: undefined,
    }),
    zeroDevFlowActions: {
        reset: jest.fn(),
        setIsKernelClientReady: jest.fn(),
        setIsRegistering: jest.fn(),
        setIsLoggingIn: jest.fn(),
        setIsSendingUserOp: jest.fn(),
        setAddress: jest.fn(),
    },
}))
const mockClearInvite = jest.fn()
jest.mock('@/utils/invite-stash', () => ({
    readInviteCode: () => 'founderhaus',
    readInviteIntent: () => 'explicit',
    readInviteUserId: () => '',
    readInviteType: () => 'PAYMENT_LINK',
    bindInviteToUser: () => true,
    clearInviteIfOwnedBy: (...args: unknown[]) => mockClearInvite(...args),
    extendInviteForRetry: jest.fn(),
}))
jest.mock('@/utils/general.utils', () => ({
    updateUserPreferences: jest.fn(),
    getFromCookie: (key: string) => (key === 'inviteCode' ? 'founderhaus' : null),
    removeFromCookie: (...args: unknown[]) => mockRemoveFromCookie(...args),
    saveToCookie: (...args: unknown[]) => mockSaveToCookie(...args),
    saveToLocalStorage: (...args: unknown[]) => mockSaveToLocalStorage(...args),
}))
jest.mock('@zerodev/passkey-validator', () => ({
    toWebAuthnKey: (...args: unknown[]) => mockToWebAuthnKey(...args),
    WebAuthnMode: { Register: 'Register', Login: 'Login' },
}))
jest.mock('@/services/invites', () => ({
    invitesApi: { acceptInvite: (...args: unknown[]) => mockAcceptInvite(...args) },
}))
jest.mock('@/services/invite-acquisition', () => ({
    settleAcceptedInviteAcquisition: (...args: unknown[]) => mockSettleAcceptedInviteAcquisition(...args),
}))
jest.mock('@/features/card/card-campaign-acquisition', () => ({
    settleCardCampaignContinuation: (...args: unknown[]) => mockSettleCardCampaignContinuation(...args),
}))
jest.mock('@/components/Invites/badge-campaign-context', () => ({
    getPendingBadgeCampaigns: () => mockPendingBadgeCampaigns,
}))
jest.mock('@/services/badge-campaigns', () => ({
    claimAndSettlePendingBadgeCampaigns: (...args: unknown[]) => mockClaimAndSettlePendingBadgeCampaigns(...args),
    isConfirmedBadgeCampaignClaim: (...args: unknown[]) => mockIsConfirmedBadgeCampaignClaim(...args),
    isUnavailableBadgeCampaignClaim: (...args: unknown[]) => mockIsUnavailableBadgeCampaignClaim(...args),
}))
jest.mock('@/utils/auth.utils', () => ({ clearAuthState: jest.fn() }))
jest.mock('@/utils/walletCredential.utils', () => ({
    isStaleKeyError: () => false,
    createStaleSessionError: () => new Error('stale'),
}))
jest.mock('@/utils/webauthn.utils', () => ({
    capturePasskeySignFailure: jest.fn(),
    classifyPasskeyError: () => ({ code: 'UNKNOWN', message: 'unknown' }),
    normalizePasskeyServerError: (e: unknown) => e,
    normalizeNativePasskeyError: (e: unknown) => e,
}))
jest.mock('@sentry/nextjs', () => ({ captureException: (...args: unknown[]) => mockCaptureException(...args) }))
jest.mock('posthog-js', () => ({ capture: (...args: unknown[]) => mockCapture(...args) }))
jest.mock('@/utils/deferred-link', () => ({
    ...jest.requireActual('@/utils/deferred-link'),
    restoreDeferredContext: jest.fn(async () => {}),
}))

jest.mock('@/utils/capacitor', () => ({
    isCapacitor: () => mockAndroidNative,
    isAndroidNative: () => mockAndroidNative,
    getNativeRpId: () => 'peanut.me',
}))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
jest.mock('@/utils/signup-attribution', () => ({
    ensureSignupAttributionForRegistration: (...args: unknown[]) => mockEnsureSignupAttributionForRegistration(...args),
    markSignupAttributionPending: (...args: unknown[]) => mockMarkSignupAttributionPending(...args),
    signupAnalyticsState: (...args: unknown[]) => mockSignupAnalyticsState(...args),
}))
jest.mock('@/services/signup-attribution', () => ({
    attachSignupAttribution: (...args: unknown[]) => mockAttachSignupAttribution(...args),
}))
const mockLogXSignup = jest.fn()
jest.mock('@/services/x-app-measurement', () => ({ logXSignup: (...args: unknown[]) => mockLogXSignup(...args) }))

describe('useZeroDev registration invite boundary', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockPendingBadgeCampaigns = []
        mockAndroidNative = false
        mockToWebAuthnKey.mockResolvedValue({ id: 'new-passkey' })
        mockSettleAcceptedInviteAcquisition.mockReturnValue({ destination: '/home', pending: [] })
        mockSettleCardCampaignContinuation.mockReturnValue(undefined)
        mockEnsureSignupAttributionForRegistration.mockResolvedValue({ journeyId: 'signup-journey' })
        mockMarkSignupAttributionPending.mockResolvedValue(undefined)
        mockAttachSignupAttribution.mockResolvedValue(undefined)
        mockSignupAnalyticsState.mockReturnValue('enabled')
        mockIsConfirmedBadgeCampaignClaim.mockImplementation(
            (claim: { outcome?: string }) => claim.outcome === 'awarded' || claim.outcome === 'already_owned'
        )
        mockIsUnavailableBadgeCampaignClaim.mockImplementation((claim: { outcome?: string }) =>
            ['inactive', 'expired', 'unknown'].includes(claim.outcome ?? '')
        )
    })

    it('durably prepares attribution before registration and only arms attachment when a context exists', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })
        const { result } = renderHook(() => useZeroDev())

        await act(async () => result.current.handleRegister('new-user'))

        expect(mockEnsureSignupAttributionForRegistration).toHaveBeenCalledTimes(1)
        expect(mockEnsureSignupAttributionForRegistration.mock.invocationCallOrder[0]).toBeLessThan(
            mockToWebAuthnKey.mock.invocationCallOrder[0]
        )
        expect(mockMarkSignupAttributionPending).toHaveBeenCalledWith('registered-user')
        expect(mockAttachSignupAttribution).toHaveBeenCalledWith('registered-user')
        expect(mockToWebAuthnKey).toHaveBeenCalledWith(
            expect.objectContaining({
                passkeyServerHeaders: expect.objectContaining({ 'x-signup-analytics-state': 'enabled' }),
            })
        )

        jest.clearAllMocks()
        mockToWebAuthnKey.mockResolvedValue({ id: 'new-passkey' })
        mockEnsureSignupAttributionForRegistration.mockResolvedValue(null)
        mockAttachSignupAttribution.mockResolvedValue(undefined)

        await act(async () => result.current.handleRegister('another-user'))

        expect(mockMarkSignupAttributionPending).not.toHaveBeenCalled()
        expect(mockAttachSignupAttribution).toHaveBeenCalledWith('registered-user')
    })

    it('enrols X app measurement for the new account right after registration', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })
        const { result } = renderHook(() => useZeroDev())

        await act(async () => result.current.handleRegister('new-user'))

        expect(mockLogXSignup).toHaveBeenCalledTimes(1)
        expect(mockLogXSignup).toHaveBeenCalledWith('registered-user')
    })

    it('enrols X app measurement even when a step after the account exists throws', async () => {
        mockMarkSignupAttributionPending.mockRejectedValue(new Error('storage unavailable'))
        const { result } = renderHook(() => useZeroDev())

        await act(async () => {
            await result.current.handleRegister('new-user').catch(() => undefined)
        })

        expect(mockAttachSignupAttribution).not.toHaveBeenCalled()
        expect(mockLogXSignup.mock.calls).toEqual([['registered-user']])
    })

    it('pins the newly registered Android key before publishing the wallet client', async () => {
        mockAndroidNative = true
        const key = { authenticatorId: 'fresh-credential', rpID: 'peanut.me' }
        mockToWebAuthnKey.mockResolvedValue(key)
        mockAcceptInvite.mockResolvedValue({
            success: true,
            onboardingResolved: true,
            attributionResolved: true,
            claims: [],
        })
        const { result } = renderHook(() => useZeroDev())
        await act(async () => result.current.handleRegister('new-user'))
        expect(mockCreateNativeSignMessageCallback).toHaveBeenCalledWith('peanut.me', 'fresh-credential')
        expect(mockSetWebAuthnKey).toHaveBeenCalledWith({ ...key, signMessageCallback: mockNativeCallback })
    })

    it('closes the Android clipboard hand-off once the account exists', async () => {
        mockAndroidNative = true
        localStorage.clear()
        mockToWebAuthnKey.mockResolvedValue({ authenticatorId: 'fresh-credential', rpID: 'peanut.me' })
        mockAcceptInvite.mockResolvedValue({
            success: true,
            onboardingResolved: true,
            attributionResolved: true,
            claims: [],
        })
        const { result } = renderHook(() => useZeroDev())
        await act(async () => result.current.handleRegister('new-user'))
        expect(localStorage.getItem(CLIPBOARD_READ_KEY)).toBe('1')
    })

    it.each(['awarded', 'inactive'] as const)(
        'settles a terminal %s campaign-only response without retaining an invite retry or reporting failure',
        async (outcome) => {
            mockAcceptInvite.mockResolvedValue({
                success: true,
                attributionResolved: false,
                onboardingResolved: false,
                legacyAcquisition: {
                    campaignTag: 'founderhaus',
                    fallback: 'normal_app',
                    destination: 'normal_app',
                },
                claims: [{ badgeCampaign: 'founderhaus', outcome }],
            })
            const { result } = renderHook(() => useZeroDev())

            await act(async () => result.current.handleRegister('new-user'))

            expect(mockSettleAcceptedInviteAcquisition).toHaveBeenCalledWith(
                expect.objectContaining({ campaignTag: 'founderhaus' }),
                [expect.objectContaining({ badgeCampaign: 'founderhaus', outcome })]
            )
            expect(mockClearInvite).toHaveBeenCalled()
            expect(mockSaveToCookie).not.toHaveBeenCalledWith('inviteCode', expect.anything(), expect.anything())
            expect(mockCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ACCEPTED, expect.anything())
            expect(mockCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ACCEPT_FAILED, expect.anything())
            expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ATTRIBUTION_SETTLED, {
                trigger: 'registration',
                status: 'campaign_only',
                invite_type: 'PAYMENT_LINK',
            })
            expect(mockCaptureException).not.toHaveBeenCalled()
            expect(mockSetWebAuthnKey).toHaveBeenCalledWith({ id: 'new-passkey' })
        }
    )

    it('preserves the card continuation independently of campaign awards', async () => {
        const claims = [{ badgeCampaign: 'skip', badgeCode: 'WAITLIST_SKIP', outcome: 'awarded' as const }]
        mockPendingBadgeCampaigns = ['skip']
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })
        mockClaimAndSettlePendingBadgeCampaigns.mockResolvedValue({
            claims,
            pending: [],
            transport: 'canonical',
        })
        mockSettleCardCampaignContinuation.mockReturnValue('/card')
        const { result } = renderHook(() => useZeroDev())

        await act(async () => result.current.handleRegister('new-user'))

        expect(mockClaimAndSettlePendingBadgeCampaigns).toHaveBeenCalledWith(['skip'])
        expect(mockSettleCardCampaignContinuation).toHaveBeenCalledWith()
        expect(mockPersistRegistrationBadgeCampaignDestination).not.toHaveBeenCalled()
        expect(mockSetWebAuthnKey).toHaveBeenCalledWith({ id: 'new-passkey' })
    })

    it('names the unavailable campaign and reason in a form Sentry can read', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        mockPendingBadgeCampaigns = ['irl-nomads', 'ethfloripa']
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })
        mockClaimAndSettlePendingBadgeCampaigns.mockResolvedValue({
            claims: [
                { badgeCampaign: 'irl-nomads', outcome: 'inactive' },
                { badgeCampaign: 'ethfloripa', outcome: 'unknown' },
            ],
            pending: [],
            transport: 'canonical',
        })
        const { result } = renderHook(() => useZeroDev())

        await act(async () => result.current.handleRegister('new-user'))

        expect(warn).toHaveBeenCalledWith(
            'Campaign unavailable during registration',
            'irl-nomads=inactive, ethfloripa=unknown'
        )

        // The regression this pins. Sentry serializes each console argument, so
        // passing objects produced the literal "[Object]" in production and the
        // warning named neither the campaign nor the reason. A string survives.
        const call = warn.mock.calls.find(([message]) => message === 'Campaign unavailable during registration')
        expect(typeof call?.[1]).toBe('string')

        // The message must stay constant, or Sentry opens a new issue per campaign.
        expect(call?.[0]).toBe('Campaign unavailable during registration')

        warn.mockRestore()
    })
})
