import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import posthog from 'posthog-js'
import { IntlWrapper } from '@/test-utils/intl'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import VerifyRoute from '../page'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn(), setPersonProperties: jest.fn() } }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
let mockDegraded = false
let mockRestartPending = false
let mockSetStep: ((value: string | null) => void) | null = null
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => mockDegraded }))
let mockDepositGate: { required: boolean; requiredUsd: number; depositedUsd: number } | null = null
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () =>
        mockDepositGate
            ? { user: { kycDepositGate: mockDepositGate } }
            : mockRestartPending
              ? { user: { identityVerification: { status: 'verified', restartPending: true } } }
              : null,
}))
jest.mock('@/features/paperwork-verification/components/KycDepositGateScreen', () => ({
    KycDepositGateScreen: ({ gate }: { gate: { requiredUsd: number; depositedUsd: number } }) => (
        <div>
            deposit-gate-{gate.depositedUsd}-of-{gate.requiredUsd}
        </div>
    ),
}))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/paperwork-verification/PaperworkVerificationFlow', () => {
    const { useQueryState } = jest.requireActual<typeof import('nuqs')>('nuqs')
    return {
        PaperworkVerificationFlow: () => {
            const [, setStep] = useQueryState('step')
            mockSetStep = (value: string | null) => {
                void setStep(value)
            }
            return <div>paperwork-verification</div>
        },
    }
})
jest.mock('@/features/paperwork-verification/AddFeatureFlow', () => ({
    AddFeatureFlow: ({ feature }: { feature: string }) => <div>add-{feature}</div>,
}))
jest.mock('@/features/paperwork-verification/IdentityRestartFlow', () => ({
    IdentityRestartFlow: () => <div>identity-restart</div>,
}))
jest.mock('@/features/paperwork-verification/FeatureReverificationFlow', () => ({
    FeatureReverificationFlow: ({ feature }: { feature: string }) => <div>reverify-{feature}</div>,
}))

const renderAt = (search: string) =>
    render(
        <IntlWrapper>
            <NuqsTestingAdapter searchParams={search}>
                <VerifyRoute />
            </NuqsTestingAdapter>
        </IntlWrapper>
    )

beforeEach(() => {
    jest.clearAllMocks()
    mockDegraded = false
    mockRestartPending = false
    mockDepositGate = null
    mockSetStep = null
})

describe('/verify: the deposit before the first ID check', () => {
    it('shows the deposit screen while /users/me reports the gate', async () => {
        mockDepositGate = { required: true, requiredUsd: 10, depositedUsd: 4 }
        renderAt('')
        expect(await screen.findByText('deposit-gate-4-of-10')).toBeInTheDocument()
    })

    it('shows it on the API refusal before /users/me knows', async () => {
        renderAt('?reason=deposit_required')
        expect(await screen.findByText('deposit-gate-0-of-10')).toBeInTheDocument()
    })

    it('opens the ID check once /users/me reports enough in', async () => {
        mockDepositGate = { required: false, requiredUsd: 10, depositedUsd: 10 }
        renderAt('?reason=deposit_required')
        expect(await screen.findByText('paperwork-verification')).toBeInTheDocument()
    })
})

describe('/verify', () => {
    it.each([
        ['?step=id&restart=1', 'identity-restart'],
        ['?step=id', 'paperwork-verification'],
        ['?feature=bank', 'add-bank'],
        ['?mode=reverify&feature=bank&restart=1', 'reverify-bank'],
        ['?restart=yes', 'paperwork-verification'],
    ])('%s opens %s', async (search, shown) => {
        renderAt(search)
        expect(await screen.findByText(shown)).toBeInTheDocument()
    })

    it('opens the restart flow on /verify when an unsubmitted ID restart is pending', async () => {
        mockRestartPending = true
        renderAt('')
        expect(await screen.findByText('identity-restart')).toBeInTheDocument()
    })

    it.each([
        ['?step=review', 'paperwork-verification'],
        ['?feature=bank', 'add-bank'],
        ['?mode=reverify&feature=bank&restart=1', 'reverify-bank'],
    ])('does not hijack %s when an unsubmitted ID restart is pending', async (search, shown) => {
        mockRestartPending = true
        renderAt(search)
        expect(await screen.findByText(shown)).toBeInTheDocument()
    })

    it('keeps IdentityRestartFlow mounted when restartPending clears during a background auth refresh', async () => {
        mockRestartPending = true
        const { rerender } = renderAt('')
        expect(await screen.findByText('identity-restart')).toBeInTheDocument()
        mockRestartPending = false
        rerender(
            <IntlWrapper>
                <NuqsTestingAdapter searchParams="">
                    <VerifyRoute />
                </NuqsTestingAdapter>
            </IntlWrapper>
        )
        expect(screen.getByText('identity-restart')).toBeInTheDocument()
    })

    it('does not re-enter IdentityRestartFlow after step=review clears while cached restartPending is still true', async () => {
        mockRestartPending = true
        render(
            <IntlWrapper>
                <NuqsTestingAdapter searchParams="?step=review" hasMemory>
                    <VerifyRoute />
                </NuqsTestingAdapter>
            </IntlWrapper>
        )
        expect(await screen.findByText('paperwork-verification')).toBeInTheDocument()
        await act(async () => {
            mockSetStep?.(null)
        })
        await waitFor(() => expect(screen.getByText('paperwork-verification')).toBeInTheDocument())
        expect(screen.queryByText('identity-restart')).toBeNull()
    })
})

describe('/verify during a verification outage', () => {
    it.each([
        [
            '?step=id',
            {
                flow: 'paperwork_verification',
                residence: null,
                kyc_flow: 'verify-once',
                verification_purpose: 'initial',
            },
        ],
        ['?feature=card', { flow: 'add_later', residence: null, feature: 'card' }],
        ['?step=id&restart=1', { flow: 'paperwork_verification', residence: null, restart: true }],
        [
            '?mode=reverify&feature=bank&restart=1',
            {
                flow: 'paperwork_verification',
                residence: null,
                feature: 'bank',
                kyc_flow: 'verify-once',
                verification_purpose: 'feature_reverification',
            },
        ],
    ])('%s reports the outage controls as the flow it would have opened', async (search, flow) => {
        mockDegraded = true
        renderAt(search)
        fireEvent.click(await screen.findByTestId('verify-back'))
        fireEvent.click(screen.getByRole('button', { name: /notify me/i }))
        const controls = jest
            .mocked(posthog.capture)
            .mock.calls.filter(([event]) => event === ANALYTICS_EVENTS.CONTROL_USED)
            .map(([, props]) => props)
        expect(controls).toEqual([
            { ...flow, screen_id: 'outage', control: 'back', action: 'tap' },
            { ...flow, screen_id: 'outage', control: 'notify_me', action: 'tap' },
        ])
    })

    it('reports restart=true on outage when /verify opens from an unsubmitted pending restart', async () => {
        mockDegraded = true
        mockRestartPending = true
        renderAt('')
        fireEvent.click(await screen.findByTestId('verify-back'))
        const controls = jest
            .mocked(posthog.capture)
            .mock.calls.filter(([event]) => event === ANALYTICS_EVENTS.CONTROL_USED)
            .map(([, props]) => props)
        expect(controls).toEqual([
            {
                flow: 'paperwork_verification',
                residence: null,
                restart: true,
                screen_id: 'outage',
                control: 'back',
                action: 'tap',
            },
        ])
    })
})
