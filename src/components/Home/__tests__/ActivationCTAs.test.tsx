/**
 * ActivationCTAs — the Home slot before the first payment: the checklist, which carries every
 * verification state on the row of its step (TASK-25133, spec 6.1), or the one card that replaces
 * it when the ID check closes it (a refused residence, or documents that were not accepted). A
 * provider rejection no longer replaces the list: the Add money row says it.
 */
import { startVerifySource } from '@/features/paperwork-verification/verifySource'
import React from 'react'
import { act, render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: IntlWrapper })

let mockRails: Array<{
    id: string
    provider?: string
    channel: string
    currency?: string
    status: string
    operations?: Record<string, string>
    reason?: { userMessage: string; code?: string }
    resolved?: {
        status: 'fixable' | 'blocked'
        blocking: {
            code: string
            userMessage: string
            selfHealable: boolean
            selfHealKind: 'document-resubmit' | 'restart-identity'
        }
        nextAction?: { key: string; kind: 'sumsub'; purpose: string; levelKey: string }
    }
}> = []
let mockFeatures: unknown
let mockUser: {
    user?: { isActivated?: boolean; userId?: string }
    signupPreferences?: { fundingChannel: string; paymentChannel: string } | null
    signupIntents?: { bank: boolean; card: boolean; local: boolean; qr: boolean }
    kycDepositGate?: { required: boolean; requiredUsd: number; depositedUsd: number; paidUsd?: number }
} | null = null
let mockHasCardAccess: boolean | undefined = false
let mockDisableCardPromotion = false
jest.mock('@/hooks/useFeatureFlag', () => ({
    useFeatureFlags: () => (flagKey: string) => flagKey === 'card-promotion-disabled' && mockDisableCardPromotion,
}))
const mockAccountStep = jest.fn()
jest.mock('@/features/home/useAccountStep', () => ({
    useAccountStep: () => ({ start: mockAccountStep, modals: null }),
}))

const mockRestartIdentity = jest.fn()
const mockInitiateKyc = jest.fn()
const mockOpenSupport = jest.fn()
const mockPush = jest.fn()
const mockSetIsQRScannerOpen = jest.fn()

jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        rails: mockRails,
        channelOf: (rail: { channel: string }) => rail.channel,
        operationStatus: (railId: string, op: string) => {
            const rail = mockRails.find((r) => r.id === railId)
            return rail?.operations?.[op] ?? rail?.status
        },
        // Mirrors the real hook: per-op refinement falling back to rail status.
        canDo: (op: string, opts?: { provider?: string }) =>
            mockRails.some(
                (rail) =>
                    (opts?.provider === undefined || rail.provider === opts.provider) &&
                    (rail.operations?.[op] ?? rail.status) === 'enabled'
            ),
        nextActionsForRail: () => [],
        nextActions: [],
        capabilities: { features: mockFeatures },
    }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockUser }),
}))
let mockRegionRestricted = false
let mockIdentityReason: { code: string; userMessage: string } | undefined
let mockRejectLabels: string[] | undefined
let mockIdentityStatus = 'not_started'
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({
        identity: { status: mockIdentityStatus, reason: mockIdentityReason, rejectLabels: mockRejectLabels },
        isTerminalFailure: false,
        isProcessing: false,
        needsAction: false,
        isRegionRestricted: mockRegionRestricted,
    }),
}))
jest.mock('@/hooks/useVerification', () => ({
    useVerification: () => ({ identityVerified: mockIdentityStatus === 'verified' }),
}))
let mockResidenceRestrictions = { banking: false, card: false }
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => mockResidenceRestrictions,
}))
// Happy-path funnel steps render the checklist; these suites test the
// interrupt cards, so the checklist itself is a marker (own suite covers it).
jest.mock('@/components/Home/GettingStartedChecklist', () => ({
    __esModule: true,
    default: ({
        onStartIdentityCheck,
        signupPaymentChannel,
        verification,
        onAccountStep,
    }: {
        onStartIdentityCheck?: () => void
        signupPaymentChannel?: string | null
        verification: { idRow: string; addMoney: { kind: string; word?: string }; cardWord: string | null }
        onAccountStep: (currency: string) => void
    }) => (
        <div
            data-signup-payment-channel={signupPaymentChannel ?? 'none'}
            data-id-row={verification.idRow}
            data-add-money={verification.addMoney.word ?? verification.addMoney.kind}
            data-card-word={verification.cardWord ?? 'none'}
        >
            getting-started-checklist
            {/* not buttons: the slot suites assert the checklist brings no big-card button */}
            <span onClick={onStartIdentityCheck}>start-identity-check</span>
            <span onClick={() => onAccountStep('USD')}>account-step</span>
        </div>
    ),
}))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({
    InitiateKycModal: ({ visible, onVerify }: { visible: boolean; onVerify: () => void }) =>
        visible ? <button onClick={onVerify}>initiate-kyc-modal</button> : null,
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({
        setIsQRScannerOpen: mockSetIsQRScannerOpen,
        openSupportWithMessage: mockOpenSupport,
    }),
}))
jest.mock('@/hooks/useCardSurfaceAccess', () => ({
    useCardSurfaceAccess: () => ({ showCardSurface: mockHasCardAccess, canSpendPathViaCard: mockHasCardAccess }),
}))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush }),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

let mockShowWrapper = false
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({
        handleRestartIdentity: mockRestartIdentity,
        handleInitiateKyc: mockInitiateKyc,
        showWrapper: mockShowWrapper,
    }),
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({
    SumsubKycModals: () => null,
}))
const mockStartQrCheck = jest.fn()
jest.mock('@/features/payments/flows/qr-pay/useQrIdentityCheck', () => ({
    useQrIdentityCheck: () => ({ start: mockStartQrCheck, modals: null }),
}))

let mockPaperworkVerification: () => Promise<string | null> = () => Promise.resolve(null)
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => mockPaperworkVerification,
}))

import ActivationCTAs from '../ActivationCTAs'
import type { OnboardingState } from '@/utils/activation-step.utils'

const bankRejected = {
    id: 'bridge.sepa_eu',
    provider: 'bridge',
    channel: 'bank',
    status: 'requires-info',
    reason: { userMessage: 'We need a valid proof of address document.' },
}
const NEW_USER: OnboardingState = {
    verify: 'todo',
    addMoneyDone: false,
    firstPaymentDone: false,
    firstPaymentRoute: 'card_qr',
    step: 'verify',
}
const IN_REVIEW: OnboardingState = { ...NEW_USER, verify: 'in_review', step: 'add_money' }
const VERIFIED: OnboardingState = { ...NEW_USER, verify: 'done', step: 'add_money' }
const FUNDED: OnboardingState = { ...VERIFIED, addMoneyDone: true, step: 'first_payment' }
const COMPLETED: OnboardingState = { ...FUNDED, firstPaymentDone: true, step: 'completed' }

beforeEach(() => {
    jest.clearAllMocks()
    mockRails = []
    mockUser = { user: { isActivated: false, userId: 'u1' } }
    mockHasCardAccess = false
    mockDisableCardPromotion = false
    mockResidenceRestrictions = { banking: false, card: false }
    mockRegionRestricted = false
    mockIdentityReason = undefined
    mockRejectLabels = undefined
    mockIdentityStatus = 'not_started'
    mockFeatures = undefined
    mockShowWrapper = false
    mockPaperworkVerification = () => Promise.resolve(null)
})

describe('ActivationCTAs — residence restrictions', () => {
    it('a fully restricted residence keeps the checklist: QR pay is open to every verified user', () => {
        mockResidenceRestrictions = { banking: true, card: true }
        render(<ActivationCTAs onboarding={NEW_USER} />)
        expect(screen.getByText('getting-started-checklist')).toBeInTheDocument()
    })

    it('a partial restriction keeps the checklist', () => {
        mockResidenceRestrictions = { banking: false, card: true }
        render(<ActivationCTAs onboarding={NEW_USER} />)
        expect(screen.getByText('getting-started-checklist')).toBeInTheDocument()
    })
})

describe('ActivationCTAs — the Verify row starts the ID check in place', () => {
    it('opens the shared start modal, whose Verify starts the one ID check (no corridor)', async () => {
        render(<ActivationCTAs onboarding={NEW_USER} />)
        expect(screen.queryByText('initiate-kyc-modal')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('start-identity-check'))
        fireEvent.click(await screen.findByText('initiate-kyc-modal'))
        expect(mockInitiateKyc).toHaveBeenCalledWith()
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('a Smart Paperwork Verification user goes straight to the question screens', async () => {
        mockPaperworkVerification = () => Promise.resolve('/verify')
        render(<ActivationCTAs onboarding={NEW_USER} />)
        fireEvent.click(screen.getByText('start-identity-check'))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/verify'))
        expect(screen.queryByText('initiate-kyc-modal')).not.toBeInTheDocument()
        // the Verify start /verify shows reports Home's Verify row as its entry (TASK-25063)
        expect(startVerifySource()).toBe('home')
    })

    it('a tap before the plan loads waits for it instead of opening the start modal', async () => {
        let answer: (value: string | null) => void = () => {}
        mockPaperworkVerification = () => new Promise<string | null>((resolve) => (answer = resolve))
        render(<ActivationCTAs onboarding={NEW_USER} />)
        fireEvent.click(screen.getByText('start-identity-check'))
        fireEvent.click(screen.getByText('start-identity-check'))
        expect(screen.queryByText('initiate-kyc-modal')).not.toBeInTheDocument()
        await act(async () => answer('/verify'))
        expect(mockPush).toHaveBeenCalledTimes(1)
        expect(mockPush).toHaveBeenCalledWith('/verify')
        expect(screen.queryByText('initiate-kyc-modal')).not.toBeInTheDocument()
    })

    it('closes the start modal when the SDK opens, so the SDK is the only modal in front', async () => {
        const { rerender } = render(<ActivationCTAs onboarding={NEW_USER} />)
        fireEvent.click(screen.getByText('start-identity-check'))
        fireEvent.click(await screen.findByText('initiate-kyc-modal'))
        expect(screen.getByText('initiate-kyc-modal')).toBeInTheDocument()
        mockShowWrapper = true
        rerender(<ActivationCTAs onboarding={NEW_USER} />)
        expect(screen.queryByText('initiate-kyc-modal')).not.toBeInTheDocument()
    })

    it('a Smart Paperwork Verification user goes to the questions even where bank rails are closed', async () => {
        mockPaperworkVerification = () => Promise.resolve('/verify')
        for (const restrictions of [
            { banking: true, card: false },
            { banking: true, card: true },
        ]) {
            mockPush.mockClear()
            mockResidenceRestrictions = restrictions
            const { unmount } = render(<ActivationCTAs onboarding={NEW_USER} />)
            fireEvent.click(screen.getByText('start-identity-check'))
            await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/verify'))
            expect(mockPush).not.toHaveBeenCalledWith('/card')
            expect(mockStartQrCheck).not.toHaveBeenCalled()
            unmount()
        }
    })

    it('a legacy user where bank rails are closed but the card is open starts at the card', async () => {
        mockResidenceRestrictions = { banking: true, card: false }
        render(<ActivationCTAs onboarding={NEW_USER} />)
        fireEvent.click(screen.getByText('start-identity-check'))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/card'))
        expect(screen.queryByText('initiate-kyc-modal')).not.toBeInTheDocument()
    })

    it('a legacy user where bank rails and the card are closed starts the QR ID check', async () => {
        mockResidenceRestrictions = { banking: true, card: true }
        render(<ActivationCTAs onboarding={NEW_USER} />)
        fireEvent.click(screen.getByText('start-identity-check'))
        await waitFor(() => expect(mockStartQrCheck).toHaveBeenCalled())
        expect(mockPush).not.toHaveBeenCalled()
        expect(screen.queryByText('initiate-kyc-modal')).not.toBeInTheDocument()
    })
})

describe('ActivationCTAs — an ID check that ended on a final decision', () => {
    const FAILED: OnboardingState = { ...NEW_USER, verify: 'failed', firstPaymentRoute: 'none' }

    it('shows the red stop sign, not the country card’s globe', () => {
        const { container } = render(<ActivationCTAs onboarding={FAILED} />)
        expect(container.querySelector('.lucide-ban')).toBeInTheDocument()
        expect(container.querySelector('.bg-background-icon-bubble-red')).toBeInTheDocument()
    })

    it('replaces the checklist with the one card: the documents were not accepted', () => {
        render(<ActivationCTAs onboarding={FAILED} />)
        expect(screen.getByText('The documents were not accepted')).toBeInTheDocument()
        expect(screen.getByText('If you think this is a mistake, message support.')).toBeInTheDocument()
        expect(screen.queryByText('getting-started-checklist')).not.toBeInTheDocument()
    })

    it('says how to get the unlock payment back to somebody who paid it', () => {
        mockUser = { ...mockUser, kycDepositGate: { required: false, requiredUsd: 10, depositedUsd: 0, paidUsd: 10 } }
        render(<ActivationCTAs onboarding={FAILED} />)
        expect(screen.getByText(/You paid \$10 to Peanut\. Ask support for a refund\./)).toBeInTheDocument()
    })

    it('its button opens support with the context, never a new ID check', () => {
        mockIdentityReason = { code: 'identity_rejected', userMessage: 'Your verification was not approved.' }
        render(<ActivationCTAs onboarding={FAILED} />)
        fireEvent.click(screen.getByText('Contact support'))
        expect(mockOpenSupport).toHaveBeenCalledWith(
            expect.stringMatching(/^Hi! My ID check didn’t go through[\s\S]*reason: identity_rejected/)
        )
        expect(mockInitiateKyc).not.toHaveBeenCalled()
    })

    it('a duplicate filed under regulations too says the duplicate message, as every screen does', () => {
        mockRejectLabels = ['DUPLICATE', 'REGULATIONS_VIOLATIONS']
        mockIdentityReason = { code: 'duplicate_account', userMessage: 'On another account.' }
        render(<ActivationCTAs onboarding={FAILED} />)
        expect(screen.getByText('Duplicate account')).toBeInTheDocument()
        expect(screen.queryByText('The documents were not accepted')).toBeNull()
        expect(
            screen.getByText(
                'This ID is on another Peanut account, and each person can have one. Log in there. If you deleted that account or lost access, message support.'
            )
        ).toBeInTheDocument()
        expect(screen.queryByText('If you think this is a mistake, message support.')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport).toHaveBeenCalledWith(
            expect.stringMatching(/documents are already on another Peanut account[\s\S]*reason: duplicate_account/)
        )
    })

    it('a duplicate prefills that case for support', () => {
        mockRejectLabels = ['DUPLICATE']
        render(<ActivationCTAs onboarding={FAILED} />)
        fireEvent.click(screen.getByText('Contact support'))
        expect(mockOpenSupport).toHaveBeenCalledWith(
            expect.stringMatching(/documents are already on another Peanut account[\s\S]*reason: duplicate_account/)
        )
    })

    it('a cause only support can review is not named', () => {
        mockRejectLabels = ['FORGERY']
        render(<ActivationCTAs onboarding={FAILED} />)
        expect(screen.getByText('If you think this is a mistake, message support.')).toBeInTheDocument()
        expect(screen.queryByText(/forg|altered/i)).toBeNull()
    })

    // TASK-24046: the import Bridge rejected is named, and support learns which case it is
    it('a rejected imported identity prefills its case for support', () => {
        mockIdentityReason = {
            code: 'imported_identity_rejected',
            userMessage: "Our banking partner couldn't verify the ID from your earlier verification.",
        }
        render(<ActivationCTAs onboarding={FAILED} />)
        fireEvent.click(screen.getByText('Contact support'))
        expect(mockOpenSupport).toHaveBeenCalledWith(
            expect.stringMatching(/^Hi! My bank transfers are blocked[\s\S]*reason: imported_identity_rejected/)
        )
        expect(mockInitiateKyc).not.toHaveBeenCalled()
        expect(mockRestartIdentity).not.toHaveBeenCalled()
    })

    it('once the manager picks the list over the hidden card, draws the list', () => {
        render(<ActivationCTAs onboarding={FAILED} showBlockedCard={false} />)
        expect(screen.getByText('getting-started-checklist')).toBeInTheDocument()
        expect(screen.queryByText('The documents were not accepted')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Hide' })).not.toBeInTheDocument()
    })

    it('can be hidden under its own key', () => {
        const onHide = jest.fn()
        render(<ActivationCTAs onboarding={FAILED} onHideBlockedCard={onHide} />)
        fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
        expect(onHide).toHaveBeenCalledWith('blocked-card:verification-issue:identity_failed')
    })

    it('the region card still outranks it', () => {
        mockRegionRestricted = true
        render(<ActivationCTAs onboarding={FAILED} />)
        expect(screen.getByText("We can't verify IDs from this country")).toBeInTheDocument()
    })
})

describe('ActivationCTAs — region-restricted outranks every funnel step', () => {
    it('replaces the verify nag, which this user can never satisfy', () => {
        mockRegionRestricted = true
        render(<ActivationCTAs onboarding={NEW_USER} />)

        expect(screen.getByText("We can't verify IDs from this country")).toBeInTheDocument()
        expect(screen.queryByText('The documents were not accepted')).not.toBeInTheDocument()
    })

    it('outranks the getting-started checklist — every listed step is a closed door', () => {
        mockRegionRestricted = true
        mockHasCardAccess = true
        render(<ActivationCTAs onboarding={FUNDED} />)

        expect(screen.getByText("We can't verify IDs from this country")).toBeInTheDocument()
        expect(screen.queryByText('getting-started-checklist')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('Send or request money'))
        expect(mockPush).toHaveBeenCalledWith('/send')
        expect(mockPush).not.toHaveBeenCalledWith('/shhhhh')
    })

    it('never opens support — support cannot lift a jurisdictional block', () => {
        mockRegionRestricted = true
        mockRails = [bankRejected]
        render(<ActivationCTAs onboarding={VERIFIED} />)

        fireEvent.click(screen.getByText('Send or request money'))
        expect(mockPush).toHaveBeenCalledWith('/send')
    })
})

describe('ActivationCTAs — a provider rejection stays on the row of its step (spec 6.1 rule 3)', () => {
    it.each([
        ['a fixable bank request', bankRejected],
        [
            'a blocked Bridge postal code',
            {
                id: 'bridge.ach_us',
                provider: 'bridge',
                channel: 'bank',
                status: 'blocked',
                reason: { code: 'invalid_bank_postal_code', userMessage: 'Postal code rejected' },
            },
        ],
    ])('%s keeps the checklist', (_label, rail) => {
        mockRails = [rail]
        render(<ActivationCTAs onboarding={VERIFIED} />)
        expect(screen.getByText('getting-started-checklist')).toBeInTheDocument()
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })
})

describe('ActivationCTAs — the checklist is the slot until the first payment', () => {
    it.each([
        ['new user', NEW_USER],
        ['ID check in review (no longer an empty slot)', IN_REVIEW],
        ['verified, $0', VERIFIED],
        ['verified and funded', FUNDED],
    ])('%s renders the checklist, never a big step card', (_label, onboarding) => {
        render(<ActivationCTAs onboarding={onboarding} />)
        expect(screen.getByText('getting-started-checklist')).toBeInTheDocument()
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })

    it('three rows done (no card, no QR) with a rejected bank rail: the list is done, no card holds Home', () => {
        mockRails = [bankRejected]
        const { container } = render(
            <ActivationCTAs onboarding={{ ...FUNDED, firstPaymentRoute: 'none', step: 'completed' }} />
        )
        expect(container.firstChild).toBeNull()
    })

    it('first payment done without rejection renders nothing', () => {
        const { container } = render(<ActivationCTAs onboarding={COMPLETED} />)
        expect(container.firstChild).toBeNull()
    })
})

describe('ActivationCTAs — activation_step_viewed reports each step once', () => {
    it('fires once per step per session, with the new step names', () => {
        const posthog = jest.requireMock('posthog-js').default as { capture: jest.Mock }
        sessionStorage.clear()
        const { rerender } = render(<ActivationCTAs onboarding={NEW_USER} />)
        rerender(<ActivationCTAs onboarding={NEW_USER} />)
        render(<ActivationCTAs onboarding={NEW_USER} />)
        rerender(<ActivationCTAs onboarding={VERIFIED} />)
        const steps = posthog.capture.mock.calls
            .filter(([event]) => event === 'activation_step_viewed')
            .map(([, props]) => props.step)
        expect(steps).toEqual(['verify', 'add_money'])
    })
})

describe('ActivationCTAs — a blocked card can be hidden', () => {
    const posthog = () => jest.requireMock('posthog-js').default as { capture: jest.Mock }

    it('the region card hides with its kind and reason in the key and the event', () => {
        mockRegionRestricted = true
        const onHide = jest.fn()
        render(<ActivationCTAs onboarding={NEW_USER} onHideBlockedCard={onHide} />)
        fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
        expect(onHide).toHaveBeenCalledWith('blocked-card:region-restricted:identity_region_restricted')
        expect(posthog().capture).toHaveBeenCalledWith('home_blocked_card_hidden', {
            card_kind: 'region-restricted',
            reason_code: 'identity_region_restricted',
        })
    })

    it('a hidden region card leaves the list too', () => {
        mockRegionRestricted = true
        render(<ActivationCTAs onboarding={NEW_USER} showBlockedCard={false} onHideBlockedCard={jest.fn()} />)
        expect(screen.getByText('getting-started-checklist')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Hide' })).not.toBeInTheDocument()
    })

    it('the checklist itself shows no blocked-card Hide', () => {
        render(<ActivationCTAs onboarding={NEW_USER} onHideBlockedCard={jest.fn()} />)
        expect(screen.queryByRole('button', { name: 'Hide' })).not.toBeInTheDocument()
    })
})

describe('ActivationCTAs — the checklist learns how the user said they would pay', () => {
    it.each([
        [{ fundingChannel: 'bank', paymentChannel: 'card' }, 'card'],
        [null, 'none'],
    ])('signup preferences %j reach the list as %s', (signupPreferences, expected) => {
        mockUser = { user: { isActivated: false, userId: 'u1' }, signupPreferences }
        render(<ActivationCTAs onboarding={NEW_USER} />)
        expect(screen.getByText('getting-started-checklist')).toHaveAttribute('data-signup-payment-channel', expected)
    })
})

describe('ActivationCTAs — the checklist rows read the verification states (spec 6.1)', () => {
    const report = (bank: object) => ({
        qr: { state: 'on' },
        // the card issuer reviews it; a `pending` report is "no answer yet" and has no word
        card: { state: 'setting_up', inReview: true },
        local: { state: 'refused', reason: 'local_residence_unsupported', offered: false, accounts: {} },
        bank: { state: 'action_required', accounts: bank },
    })
    const ADDRESS = { state: 'action_required', action: 'sumsub:address_of_residence' }

    it('a declared bank account that asks for a document reaches the Add money row, whose tap starts its step', () => {
        mockIdentityStatus = 'verified'
        mockUser = { user: { userId: 'u1' }, signupIntents: { bank: true, card: true, local: false, qr: true } }
        mockFeatures = report({ USD: ADDRESS, EUR: ADDRESS })
        render(<ActivationCTAs onboarding={VERIFIED} />)
        const list = screen.getByText('getting-started-checklist')
        expect(list).toHaveAttribute('data-add-money', 'action_needed')
        expect(list).toHaveAttribute('data-card-word', 'under_review')
        fireEvent.click(screen.getByText('account-step'))
        expect(mockAccountStep).toHaveBeenCalledWith('USD')
    })

    it('an account the user did not declare never reaches Home', () => {
        mockIdentityStatus = 'verified'
        mockUser = { user: { userId: 'u1' }, signupIntents: { bank: false, card: false, local: false, qr: true } }
        mockFeatures = report({ USD: ADDRESS, EUR: ADDRESS })
        render(<ActivationCTAs onboarding={VERIFIED} />)
        expect(screen.getByText('getting-started-checklist')).toHaveAttribute('data-add-money', 'default')
        expect(screen.getByText('getting-started-checklist')).toHaveAttribute('data-card-word', 'none')
    })

    it('a selfie reject label reaches the Verify row, even while the onboarding rule reads done', () => {
        mockIdentityStatus = 'action_required'
        mockRejectLabels = ['BAD_SELFIE']
        render(<ActivationCTAs onboarding={VERIFIED} />)
        expect(screen.getByText('getting-started-checklist')).toHaveAttribute('data-id-row', 'selfie_retake')
    })
})
