/** Capability phase signal unit tests for post-approval KYC phase resolution. */
import { act } from '@testing-library/react'
import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { deriveCapabilityPhaseSignals } from '@/utils/kyc-phase-signals'
import { useSumsubKycFlow } from '@/hooks/useSumsubKycFlow'
import type { FeatureReport, FeatureReportEntry, NextAction, UserCapabilities } from '@/types/capabilities'
import { startKycAction } from '@/app/actions/sumsub'

const mockFetchUser = jest.fn()
let mockCapabilities: UserCapabilities | undefined
const mockWs: { handler?: (status: string, labels?: string[]) => void } = {}

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())
jest.mock('@/app/actions/kyc-workflow', () => ({
    getKycDocumentStatus: jest.fn(async () => 'IN_REVIEW'),
}))
jest.mock('@/app/actions/sumsub', () => ({
    ...jest.requireActual('@/app/actions/sumsub'),
    initiateSelfHealResubmission: jest.fn(),
    restartIdentityVerification: jest.fn(),
    startKycAction: jest.fn(),
}))
jest.mock('@/hooks/useWebSocket', () => ({
    useWebSocket: (opts: { onSumsubKycStatusUpdate?: (status: string, labels?: string[]) => void }) => {
        mockWs.handler = opts.onSumsubKycStatusUpdate
    },
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false, isAndroidNative: () => false }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        fetchUser: mockFetchUser,
        user: { user: { username: 'test', userId: 'u-1' }, identityVerification: { status: 'verified' } },
    }),
}))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: mockCapabilities }) }))
jest.mock('@/hooks/useSubmissionWindow', () => ({ markSubmitted: jest.fn() }))
jest.mock('@/app/actions/users', () => ({ getBridgeTosLink: jest.fn(), confirmBridgeTos: jest.fn() }))

const action = (kind: NextAction['kind'], key = 'ar-step'): NextAction => ({
    key,
    kind,
    purpose: 'unlock-local',
    feature: 'local',
})
const snapshot = (
    ars: FeatureReportEntry,
    nextActions: NextAction[] = [],
    options: { brl?: FeatureReportEntry; usd?: FeatureReportEntry } = {}
): UserCapabilities => ({
    rails: [],
    restrictions: [],
    nextActions,
    features: {
        qr: { state: 'on' },
        card: { state: 'ready' },
        local: { state: ars.state, accounts: { ARS: ars, ...(options.brl ? { BRL: options.brl } : {}) } },
        bank: {
            state: options.usd?.state ?? 'pending',
            ...(options.usd?.action ? { action: options.usd.action } : {}),
            accounts: options.usd ? { USD: options.usd } : {},
        },
    } as FeatureReport,
})

describe('L8 capability completion is separate from money readiness', () => {
    it.each(['questions', 'bridge-hosted', 'rain-hosted', 'provide-email'] as const)(
        '%s parks the known remaining action and names its currency',
        (kind) => {
            const result = deriveCapabilityPhaseSignals(
                snapshot({ state: 'action_required', action: 'ar-step' }, [action(kind)]),
                'LATAM',
                'AR'
            )
            expect(result.allSettled).toBe(false)
            expect(result.completionNotice).toEqual({ kind: 'action', currencies: ['ARS'] })
        }
    )

    it.each([
        { entry: { state: 'setting_up', action: 'ar-step' } as const, actions: [action('wait')] },
        { entry: { state: 'setting_up', reason: 'requirements_in_review' } as const, actions: [] },
    ])('explicit provider review is completed setup, without money readiness: %j', ({ entry, actions }) => {
        const result = deriveCapabilityPhaseSignals(snapshot(entry, actions), 'LATAM', 'AR')
        expect(result.allSettled).toBe(false)
        expect(result.completionNotice).toEqual({ kind: 'review', currencies: ['ARS'] })
    })

    it.each([
        { state: 'setting_up' },
        { state: 'pending' },
        { state: 'action_required', action: 'missing' },
        { state: 'action_required' },
        { state: 'refused', action: 'ar-step' },
    ] satisfies FeatureReportEntry[])('does not finish unknown, provisioning, or refused state: %j', (entry) => {
        const result = deriveCapabilityPhaseSignals(snapshot(entry, [action('questions')]), 'LATAM', 'AR')
        expect(result.allSettled).toBe(false)
        expect(result.completionNotice).toBeNull()
    })

    it('missing feature reports remain unknown', () => {
        const result = deriveCapabilityPhaseSignals({ rails: [], restrictions: [], nextActions: [] }, 'LATAM', 'AR')
        expect(result.allSettled).toBe(false)
        expect(result.completionNotice).toBeNull()
    })

    it.each([
        { kind: 'accept-tos' as const, key: 'ar-step' },
        { kind: 'sumsub' as const, key: 'supplement:bridge' },
    ])('$kind / $key retains its dedicated step', ({ kind, key }) => {
        const result = deriveCapabilityPhaseSignals(
            snapshot({ state: 'action_required', action: key }, [action(kind, key)]),
            'LATAM',
            'AR'
        )
        expect(result.allSettled).toBe(false)
        expect(result.completionNotice).toBeNull()
    })

    it('a generic Sumsub RFI without a dedicated supplement step parks the remaining action', () => {
        const result = deriveCapabilityPhaseSignals(
            snapshot({ state: 'action_required', action: 'ar-rfi' }, [action('sumsub', 'ar-rfi')]),
            'LATAM',
            'AR'
        )
        expect(result.allSettled).toBe(false)
        expect(result.completionNotice).toEqual({ kind: 'action', currencies: ['ARS'] })
    })

    it('another country and enabled QR cannot finish the requested bank account', () => {
        const capabilities = snapshot({ state: 'pending' }, [], { brl: { state: 'on' }, usd: { state: 'on' } })
        const result = deriveCapabilityPhaseSignals(capabilities, 'LATAM', 'AR')
        expect(result.allSettled).toBe(false)
        expect(result.completionNotice).toBeNull()
    })

    it('another country action cannot be mistaken for the requested country', () => {
        const capabilities = snapshot({ state: 'action_required', action: 'ar-step' }, [action('questions')], {
            brl: { state: 'setting_up' },
        })
        const result = deriveCapabilityPhaseSignals(capabilities, 'LATAM', 'BR')
        expect(result.allSettled).toBe(false)
        expect(result.completionNotice).toBeNull()
    })

    it('an unrelated ready region cannot authorize the requested intent', () => {
        const result = deriveCapabilityPhaseSignals(snapshot({ state: 'on' }), 'NA', 'US')
        expect(result.allSettled).toBe(false)
        expect(result.completionNotice).toBeNull()
    })

    it('a usable requested account is settled without a notice', () => {
        const result = deriveCapabilityPhaseSignals(snapshot({ state: 'on' }), 'LATAM', 'AR')
        expect(result.allSettled).toBe(true)
        expect(result.completionNotice).toBeNull()
    })
})

describe('post-submit Bridge ToS and supplement progression on useSumsubKycFlow', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockCapabilities = undefined
        mockWs.handler = undefined
        jest.mocked(startKycAction).mockResolvedValue({
            data: { token: 'poa-token', levelName: 'provider-rfi-proof-of-address' },
        })
    })

    it('opens bridge_tos phase when capabilities require accept-tos after action completion', async () => {
        const caps = snapshot({ state: 'pending' }, [action('accept-tos', 'bridge-tos')], {
            usd: { state: 'action_required', action: 'bridge-tos' },
        })
        mockCapabilities = caps
        mockFetchUser.mockResolvedValue({ capabilities: caps })

        const { result } = renderHook(() => useSumsubKycFlow({}))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        await act(async () => {
            result.current.handleSdkComplete()
        })
        expect(mockWs.handler).toEqual(expect.any(Function))
        await act(async () => {
            mockWs.handler?.('APPROVED')
        })
        expect(result.current.modalPhase).toBe('bridge_tos')
    })

    it('completes supplement:rain for a bank-restricted (JP) user without railsUnavailableError or stuck preparing phase', async () => {
        const onKycSuccess = jest.fn()
        const jpCaps: UserCapabilities = {
            rails: [],
            restrictions: [],
            nextActions: [],
            features: {
                qr: { state: 'on' },
                card: { state: 'ready' },
                local: { state: 'refused', accounts: {} },
                bank: { state: 'refused', accounts: {} },
            },
        }
        mockCapabilities = jpCaps
        mockFetchUser.mockResolvedValue({ capabilities: jpCaps })

        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:rain')
        })
        await act(async () => {
            result.current.handleSdkComplete()
        })

        expect(onKycSuccess).toHaveBeenCalledTimes(1)
        expect(result.current.error).toBeNull()
        expect(result.current.isTerminalError).toBe(false)
        expect(result.current.modalPhase).toBe('verifying')
        expect(result.current.isModalOpen).toBe(false)
    })

    it('resets modalPhase to verifying when allBlocked closes a card flow', async () => {
        const refusedCardCaps: UserCapabilities = {
            rails: [],
            restrictions: [],
            nextActions: [],
            features: {
                qr: { state: 'on' },
                card: { state: 'refused' },
                local: { state: 'refused', accounts: {} },
                bank: { state: 'refused', accounts: {} },
            },
        }
        mockCapabilities = refusedCardCaps
        mockFetchUser.mockResolvedValue({ capabilities: refusedCardCaps })

        const { result } = renderHook(() => useSumsubKycFlow({}))
        await act(async () => {
            await result.current.handleStartAction('supplement:rain')
        })
        await act(async () => {
            result.current.handleSdkComplete()
        })

        expect(result.current.isModalOpen).toBe(false)
        expect(result.current.modalPhase).toBe('verifying')
        expect(result.current.error).toBeNull()
        expect(result.current.isTerminalError).toBe(false)
    })

    it('does not hijack supplement:rain into bridge_tos or supplement:bridge when bank owes ToS or PoA', async () => {
        const onKycSuccess = jest.fn()
        const bankBlockedCaps: UserCapabilities = {
            rails: [],
            restrictions: [],
            nextActions: [
                { key: 'accept-tos', kind: 'accept-tos', purpose: 'unlock-bridge', feature: 'bank' },
                { key: 'supplement:bridge', kind: 'sumsub', purpose: 'requirements_missing', feature: 'bank' },
            ],
            features: {
                qr: { state: 'on' },
                card: { state: 'ready' },
                local: { state: 'ready', accounts: {} },
                bank: {
                    state: 'action_required',
                    action: 'accept-tos',
                    accounts: {
                        USD: { state: 'action_required', action: 'accept-tos' },
                        EUR: { state: 'action_required', action: 'supplement:bridge' },
                    },
                },
            },
        }
        mockCapabilities = bankBlockedCaps
        mockFetchUser.mockResolvedValue({ capabilities: bankBlockedCaps })

        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:rain')
        })
        await act(async () => {
            result.current.handleSdkComplete()
        })

        expect(onKycSuccess).toHaveBeenCalledTimes(1)
        expect(result.current.modalPhase).not.toBe('bridge_tos')
        expect(result.current.modalPhase).not.toBe('supplement')
        expect(result.current.isModalOpen).toBe(false)
    })
})
