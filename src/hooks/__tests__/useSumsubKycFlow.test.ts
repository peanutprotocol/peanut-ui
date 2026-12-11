jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { act } from '@testing-library/react'
import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { useSumsubKycFlow } from '@/hooks/useSumsubKycFlow'
import { initiateSelfHealResubmission, startKycAction } from '@/app/actions/sumsub'

const mockWs: { handler?: (status: string, labels?: string[]) => void } = {}
const mockFetchUser = jest.fn()

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/app/actions/kyc-workflow', () => ({
    getKycDocumentStatus: jest.fn(async () => 'IN_REVIEW'),
}))
jest.mock('@/app/actions/sumsub', () => ({
    ...jest.requireActual('@/app/actions/sumsub'),
    initiateSelfHealResubmission: jest.fn(),
    restartIdentityVerification: jest.fn(),
    startKycAction: jest.fn(),
}))
jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))
jest.mock('@/hooks/useWebSocket', () => ({
    useWebSocket: (opts: { onSumsubKycStatusUpdate?: (status: string, labels?: string[]) => void }) => {
        mockWs.handler = opts.onSumsubKycStatusUpdate
    },
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ fetchUser: mockFetchUser, user: { user: { username: 'test', userId: 'user-1' } } }),
}))
const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockRouterPush, replace: jest.fn() }) }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false }))

const mockResubmit = initiateSelfHealResubmission as jest.MockedFunction<typeof initiateSelfHealResubmission>
const mockStartAction = startKycAction as jest.MockedFunction<typeof startKycAction>

describe('useSumsubKycFlow — self-heal resubmit residence refusals', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockWs.handler = undefined
    })

    it('residence_bank_restricted is terminal and reads the country-neutral line', async () => {
        mockResubmit.mockResolvedValue({
            error: 'Bank transfers are not available for your current or pending residence.',
            code: 'residence_bank_restricted',
        } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleSelfHealResubmit('BRIDGE')
        })

        expect(result.current.isTerminalError).toBe(true)
        expect(result.current.error).toBe(
            "Bank transfers aren't available for residents of your country. Your funds are safe. You can withdraw them as crypto anytime."
        )
        expect(result.current.error).not.toMatch(/UK/)
    })
})

describe('useSumsubKycFlow — handleFixableRejection routing', () => {
    beforeEach(() => {
        mockResubmit.mockReset()
        mockStartAction.mockReset()
        mockRouterPush.mockReset()
        mockWs.handler = undefined
    })

    it('MANTECA + sumsub action key → start-action for that level, never the generic resubmit', async () => {
        mockStartAction.mockResolvedValue({ data: { token: 'tok-sof', levelName: 'provider-rfi-source-of-funds' } })
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'MANTECA', actionKey: 'sumsub:source_of_funds' })
        })

        expect(mockStartAction).toHaveBeenCalledWith('sumsub:source_of_funds')
        expect(mockResubmit).not.toHaveBeenCalled()
        expect(result.current.accessToken).toBe('tok-sof')
        expect(result.current.showWrapper).toBe(true)
        expect(result.current.isActionFlow).toBe(true)
    })

    it('MANTECA without an action key → generic resubmit', async () => {
        mockResubmit.mockResolvedValue({ data: { token: 'tok-reupload' } } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'MANTECA', actionKey: null })
        })

        expect(mockResubmit).toHaveBeenCalledWith('MANTECA', undefined)
        expect(mockStartAction).not.toHaveBeenCalled()
        expect(result.current.accessToken).toBe('tok-reupload')
    })

    it('BRIDGE keeps the resubmit route even when a sumsub action key exists', async () => {
        mockResubmit.mockResolvedValue({ data: { token: 'tok-bridge' } } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'BRIDGE', actionKey: 'sumsub:proof_of_address' })
        })

        expect(mockResubmit).toHaveBeenCalledWith('BRIDGE', undefined)
        expect(mockStartAction).not.toHaveBeenCalled()
    })

    it('BRIDGE residence_unresolved goes to start-action — resubmit would 404 for it', async () => {
        mockStartAction.mockResolvedValue({ data: { token: 'tok-address' } } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({
                provider: 'BRIDGE',
                actionKey: 'sumsub:address_of_residence',
                reasonCode: 'residence_unresolved',
            })
        })

        expect(mockStartAction).toHaveBeenCalledWith('sumsub:address_of_residence')
        expect(mockResubmit).not.toHaveBeenCalled()
    })

    it('the same BRIDGE action key WITHOUT that reason code still takes resubmit', async () => {
        mockResubmit.mockResolvedValue({ data: { token: 'tok-bridge-addr' } } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({
                provider: 'BRIDGE',
                actionKey: 'sumsub:address_of_residence',
                reasonCode: 'address_of_residence',
            })
        })

        expect(mockResubmit).toHaveBeenCalledWith('BRIDGE', undefined)
        expect(mockStartAction).not.toHaveBeenCalled()
    })

    it('closes the address step on submission without opening the progress modal', async () => {
        mockStartAction.mockResolvedValue({
            data: { token: 'tok-address', levelName: 'provider-rfi-address', externalActionId: 'address-step-u-1' },
        } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableGate('BRIDGE', {
                actionKey: 'sumsub:address_of_residence',
                reason: { code: 'residence_unresolved' },
            })
        })
        expect(result.current.showWrapper).toBe(true)

        act(() => result.current.handleSdkComplete())

        expect(result.current.showWrapper).toBe(false)
        expect(result.current.isActionFlow).toBe(false)
        expect(result.current.isModalOpen).toBe(false)
    })

    it('handleFixableGate pulls BOTH values off the gate — a dropped code means a 404', async () => {
        mockStartAction.mockResolvedValue({ data: { token: 'tok-address' } } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableGate('BRIDGE', {
                actionKey: 'sumsub:address_of_residence',
                reason: { code: 'residence_unresolved' },
            })
        })

        expect(mockStartAction).toHaveBeenCalledWith('sumsub:address_of_residence')
        expect(mockResubmit).not.toHaveBeenCalled()
    })

    it('BRIDGE requirements_missing goes to start-action with its supplement key', async () => {
        mockStartAction.mockResolvedValue({ data: { token: 'tok-poa', levelName: 'provider-rfi-proof-of-address' } })
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableGate('BRIDGE', {
                actionKey: 'supplement:bridge',
                reason: { code: 'requirements_missing' },
            })
        })

        expect(mockStartAction).toHaveBeenCalledWith('supplement:bridge')
        expect(mockResubmit).not.toHaveBeenCalled()
        expect(result.current.accessToken).toBe('tok-poa')
        expect(result.current.isActionFlow).toBe(true)
    })

    it('a supplement key takes start-action and refreshes via start-action', async () => {
        mockStartAction
            .mockResolvedValueOnce({ data: { token: 'tok-poa', levelName: 'provider-rfi-proof-of-address' } })
            .mockResolvedValueOnce({ data: { token: 'tok-poa-2', levelName: 'provider-rfi-proof-of-address' } })
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'BRIDGE', actionKey: 'supplement:bridge' })
        })
        let refreshed: string | undefined
        await act(async () => {
            refreshed = await result.current.refreshToken()
        })

        expect(mockStartAction).toHaveBeenNthCalledWith(1, 'supplement:bridge')
        expect(mockStartAction).toHaveBeenNthCalledWith(2, 'supplement:bridge')
        expect(refreshed).toBe('tok-poa-2')
        expect(mockResubmit).not.toHaveBeenCalled()
    })

    it('handleFixableGate on any other Bridge gate still takes resubmit', async () => {
        mockResubmit.mockResolvedValue({ data: { token: 'tok-bridge' } } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableGate('BRIDGE', {
                actionKey: 'sumsub:proof_of_address',
                reason: { code: 'proof_of_address' },
            })
        })

        expect(mockResubmit).toHaveBeenCalledWith('BRIDGE', undefined)
        expect(mockStartAction).not.toHaveBeenCalled()
    })

    it('start-action failure surfaces an error and does not open the SDK', async () => {
        mockStartAction.mockResolvedValue({ error: 'Action not allowed for this user' })
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'MANTECA', actionKey: 'sumsub:source_of_funds' })
        })

        expect(result.current.error).toBe('Action not allowed for this user')
        expect(result.current.showWrapper).toBe(false)
    })

    it('a self-heal resubmit after an RFI refreshes through resubmit, not the stale action key', async () => {
        mockStartAction.mockResolvedValue({ data: { token: 'tok-sof', levelName: 'provider-rfi-source-of-funds' } })
        mockResubmit.mockResolvedValue({ data: { token: 'tok-bridge' } } as never)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'MANTECA', actionKey: 'sumsub:source_of_funds' })
        })
        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'BRIDGE', actionKey: null })
        })

        await act(async () => {
            await result.current.refreshToken()
        })

        expect(mockResubmit).toHaveBeenLastCalledWith('BRIDGE', undefined)
        expect(mockStartAction).toHaveBeenCalledTimes(1)
    })
})

describe('useSumsubKycFlow — supplement and restart routing', () => {
    beforeEach(() => {
        mockStartAction.mockReset()
        mockResubmit.mockReset()
        mockRouterPush.mockReset()
    })

    it('a supplement Sumsub already reviewed reports success instead of an invalid-response error', async () => {
        const onKycSuccess = jest.fn()
        mockStartAction.mockResolvedValue({ data: { levelName: 'provider-rfi-proof-of-address', completed: true } })
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(mockStartAction).toHaveBeenCalledTimes(2)
        expect(onKycSuccess).toHaveBeenCalledTimes(1)
        expect(result.current.error).toBeNull()
        expect(result.current.showWrapper).toBe(false)
    })

    it('a supplement whose earlier attempt was finally rejected opens the next attempt', async () => {
        const onKycSuccess = jest.fn()
        mockStartAction
            .mockResolvedValueOnce({ data: { levelName: 'provider-rfi-proof-of-address', completed: true } })
            .mockResolvedValueOnce({ data: { token: 'tok-gen-2', levelName: 'provider-rfi-proof-of-address' } })
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(onKycSuccess).not.toHaveBeenCalled()
        expect(result.current.accessToken).toBe('tok-gen-2')
        expect(result.current.showWrapper).toBe(true)
    })

    it('a refused supplement with no step to take keeps the translated start-action error', async () => {
        mockStartAction.mockResolvedValue({ error: 'Failed to start verification', code: 'supplement_not_required' })
        const { result } = renderHook(() => useSumsubKycFlow())
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(result.current.error).toBe('Could not start verification. Please try again.')
        expect(result.current.isTerminalError).toBe(false)
    })

    it('the restart-identity fallback of a supplement routes to /verify?step=id&restart=1', async () => {
        mockStartAction.mockResolvedValue({
            error: 'Failed to start verification',
            code: 'supplement_not_required' as const,
            reason: 'identity_document_insufficient',
            fallback: 'restart-identity' as const,
        })
        const { result } = renderHook(() => useSumsubKycFlow())
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(mockRouterPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
    })

    it('sends a need the app cannot collect to support as a terminal error', async () => {
        const onKycSuccess = jest.fn()
        mockStartAction.mockResolvedValue({
            error: 'Failed to start verification',
            code: 'supplement_not_required' as const,
            reason: 'requirements_uncollectable',
            fallback: 'contact-support' as const,
        })
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(result.current.error).toBe(
            "Our payment partner needs something we can't collect in the app. Message support and we'll finish setting this up with you."
        )
        expect(result.current.isTerminalError).toBe(true)
        expect(result.current.showWrapper).toBe(false)
        expect(onKycSuccess).not.toHaveBeenCalled()
    })

    it('closes quietly while the requirements cannot be read yet', async () => {
        const onKycSuccess = jest.fn()
        mockStartAction.mockResolvedValue({
            error: 'Failed to start verification',
            code: 'supplement_not_required' as const,
            reason: 'requirements_unreadable',
            fallback: 'wait' as const,
        })
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(result.current.error).toBeNull()
        expect(result.current.isTerminalError).toBe(false)
        expect(result.current.showWrapper).toBe(false)
        expect(result.current.isLoading).toBe(false)
        expect(onKycSuccess).not.toHaveBeenCalled()
    })

    it.each([
        ['BRIDGE', 'id_expired'],
        ['BRIDGE', 'id_verification_failed'],
        ['MANTECA', 'id_verification_failed'],
    ] as const)(
        'a %s resubmit answered with restart (%s) navigates to /verify?step=id&restart=1',
        async (provider, _reason) => {
            mockResubmit.mockResolvedValue({
                error: 'Your ID has expired. Add a valid one to keep your accounts working.',
                code: 'restart_identity',
                fallback: 'restart-identity',
            })
            const { result } = renderHook(() => useSumsubKycFlow())
            await act(async () => {
                await result.current.handleFixableRejection({ provider, actionKey: null })
            })
            expect(mockResubmit).toHaveBeenCalledWith(provider, undefined)
            expect(mockRouterPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
            expect(result.current.showWrapper).toBe(false)
            expect(result.current.error).toBeNull()
        }
    )

    it("an older app's Rain selfie-and-ID start answered with restart opens /verify?step=id&restart=1", async () => {
        mockStartAction.mockResolvedValue({
            error: 'Take a selfie and a photo of your ID.',
            code: 'restart_identity' as const,
            fallback: 'restart-identity' as const,
        })
        const { result } = renderHook(() => useSumsubKycFlow())
        await act(async () => {
            await result.current.handleStartAction('sumsub:rain_identity_verification')
        })
        expect(mockRouterPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
        expect(result.current.showWrapper).toBe(false)
        expect(result.current.error).toBeNull()
    })
})

describe('a reviewed supplement re-ask reports only confirmed success', () => {
    beforeEach(() => mockStartAction.mockReset())
    test.each([
        ['server failure', { error: 'Failed to start verification', code: 'start_action_failed' as const }],
        ['network failure', { error: 'fetch failed' }],
        ['rate limit', { error: 'Too many verification requests, please try again in a moment' }],
    ])('a second-call %s cannot announce an upload', async (_name, failure) => {
        const onKycSuccess = jest.fn()
        mockStartAction
            .mockResolvedValueOnce({ data: { levelName: 'provider-rfi-proof-of-address', completed: true } })
            .mockResolvedValueOnce(failure)
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(mockStartAction).toHaveBeenCalledTimes(2)
        expect(onKycSuccess).not.toHaveBeenCalled()
        expect(result.current.error).toBeTruthy()
        expect(result.current.showWrapper).toBe(false)
    })

    test('a second call explicitly confirming no supplement is needed reports success', async () => {
        const onKycSuccess = jest.fn()
        mockStartAction
            .mockResolvedValueOnce({ data: { levelName: 'provider-rfi-proof-of-address', completed: true } })
            .mockResolvedValueOnce({
                error: 'No additional document is needed right now.',
                code: 'supplement_not_required',
            })
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(mockStartAction).toHaveBeenCalledTimes(2)
        expect(onKycSuccess).toHaveBeenCalledTimes(1)
        expect(result.current.error).toBeNull()
        expect(result.current.showWrapper).toBe(false)
    })

    test.each([
        ['supplement_changed', true],
        ['session_unavailable', false],
    ] as const)('a reviewed supplement re-ask through the real action: %s (success=%s)', async (code, success) => {
        const onKycSuccess = jest.fn()
        const fetch = jest.mocked(require('@/utils/api-fetch').serverFetch)
        fetch
            .mockReset()
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({ status: 'completed', levelName: 'provider-rfi-proof-of-address' }),
            })
            .mockResolvedValueOnce({
                ok: false,
                status: 409,
                json: async () => ({ error: code, userMessage: 'The requested supplement has changed.' }),
            })
        mockStartAction.mockImplementation(jest.requireActual('@/app/actions/sumsub').startKycAction)
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(mockStartAction).toHaveBeenCalledTimes(2)
        expect(onKycSuccess).toHaveBeenCalledTimes(success ? 1 : 0)
        if (success) expect(result.current.error).toBeNull()
        else expect(result.current.error).toBeTruthy()
        expect(result.current.showWrapper).toBe(false)
    })
})

describe('KYC entry handlers report whether the SDK opened', () => {
    beforeEach(() => {
        mockStartAction.mockReset()
        mockResubmit.mockReset()
        mockRouterPush.mockReset()
    })

    it.each(['action', 'resubmit'] as const)('%s returns true only for a usable SDK token', async (route) => {
        const response = { data: { token: 'opened-token', applicantId: 'a-1', levelName: 'general' } }
        mockStartAction.mockResolvedValue(response as never)
        mockResubmit.mockResolvedValue(response as never)
        const { result } = renderHook(() => useSumsubKycFlow())
        let opened: unknown
        await act(async () => {
            opened = await result.current.handleFixableRejection({
                provider: 'MANTECA',
                actionKey: route === 'action' ? 'sumsub:source_of_funds' : null,
            })
        })
        expect(opened).toBe(true)
        expect(result.current.showWrapper).toBe(true)
        expect(result.current.accessToken).toBe('opened-token')
    })

    it.each([
        ['action', 'error'],
        ['action', 'missing token'],
        ['resubmit', 'error'],
        ['resubmit', 'missing token'],
    ] as const)('%s returns false for %s', async (route, failure) => {
        const response = failure === 'error' ? { error: 'Cannot start verification' } : { data: { token: null } }
        mockStartAction.mockResolvedValue(response as never)
        mockResubmit.mockResolvedValue(response as never)
        const { result } = renderHook(() => useSumsubKycFlow())
        let opened: unknown
        await act(async () => {
            opened = await result.current.handleFixableRejection({
                provider: 'MANTECA',
                actionKey: route === 'action' ? 'sumsub:source_of_funds' : null,
            })
        })
        expect(opened).toBe(false)
        expect(result.current.showWrapper).toBe(false)
    })
})

describe('useSumsubKycFlow — identityStartRefusalPath on startKycAction', () => {
    beforeEach(() => {
        mockStartAction.mockReset()
        mockRouterPush.mockReset()
    })

    it.each([
        ['paperwork_verification_required', '/verify'],
        ['residence_not_supported', '/verify?reason=residence_not_supported'],
    ] as const)('handleStartAction redirects cleanly on %s without showing an error', async (code, path) => {
        mockStartAction.mockResolvedValue({ error: 'Refused', code: code as never })
        const { result } = renderHook(() => useSumsubKycFlow())

        let opened = true
        await act(async () => {
            opened = await result.current.handleStartAction('sumsub:source_of_funds')
        })

        expect(opened).toBe(false)
        expect(mockRouterPush).toHaveBeenCalledWith(path)
        expect(result.current.error).toBeNull()
        expect(result.current.showWrapper).toBe(false)
    })

    it('refreshToken redirects cleanly and returns empty string on identityStartRefusalPath', async () => {
        mockStartAction
            .mockResolvedValueOnce({ data: { token: 'tok-1', levelName: 'provider-rfi-sof' } })
            .mockResolvedValueOnce({ error: 'Verify first', code: 'paperwork_verification_required' as never })
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleStartAction('sumsub:source_of_funds')
        })

        let refreshed = 'unset'
        await act(async () => {
            refreshed = await result.current.refreshToken()
        })

        expect(refreshed).toBe('')
        expect(mockRouterPush).toHaveBeenCalledWith('/verify')
        expect(result.current.showWrapper).toBe(false)
    })
})
