/**
 * Add money by bank and Bridge's terms, with the real flow hook, gate rules,
 * useTosGuard and BridgeTosStep (TASK-26370). The person has a US account that
 * works and a EUR one that still needs the terms: the page reads the EUR gate,
 * and "any bank deposit" would read the US one.
 */
import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { __resetBridgeTosAcceptedForTests } from '@/hooks/useBridgeTosAccepted'
import { deriveGate, type GateScope } from '@/utils/capability-gate'
import type { NextAction, RailCapability, RailOperation } from '@/types/capabilities'

jest.mock('next/navigation', () => ({
    useParams: () => ({ country: 'germany' }),
    useRouter: () => ({ push: jest.fn() }),
}))
jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const TOS: NextAction = { key: 'accept-tos', kind: 'accept-tos', purpose: 'accept-bridge-tos' }
const SEPA_TOS: NextAction = { key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'unlock-bridge-sepa' }
const bankRail = (id: RailCapability['id'], method: string, country: string, currency: string): RailCapability => ({
    id,
    provider: 'bridge',
    method,
    channel: 'bank',
    country,
    currency,
    status: 'enabled',
})
const usd = bankRail('bridge.ach_us', 'ACH_US', 'US', 'USD')
const eurReady = bankRail('bridge.sepa_eu', 'SEPA_EU', 'EU', 'EUR')
const eurWithTerms = (action: NextAction): RailCapability => ({
    ...eurReady,
    status: 'requires-info',
    blockingActions: [action.key],
    reason: { code: 'tos_required', userMessage: 'Accept the terms to continue.' },
    resolved: {
        status: 'fixable',
        blocking: { code: 'tos_required', userMessage: 'Accept the terms to continue.', selfHealable: true },
        nextAction: action,
    },
})
const eur = eurWithTerms(TOS)
let mockRails: RailCapability[] = []
const mockCapabilities = () =>
    withFeatureReport({ rails: mockRails, nextActions: mockRails.flatMap((rail) => rail.resolved?.nextAction ?? []) })
const mockGateFor = (op: RailOperation, scope?: GateScope) =>
    deriveGate({ ...mockCapabilities(), isLoading: false, identityVerified: true }, op, scope)
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => {
        const capabilities = mockCapabilities()
        return {
            capabilities,
            nextActions: capabilities.nextActions,
            gateFor: (op: RailOperation, scope?: GateScope) => mockGateFor(op, scope),
        }
    },
}))

const mockCreateOnramp = jest.fn()
jest.mock('@/hooks/useCreateOnramp', () => ({
    GENERIC_ONRAMP_ERROR: 'generic onramp error',
    useCreateOnramp: () => ({ createOnramp: mockCreateOnramp, isLoading: false }),
}))
jest.mock('@/context/OnrampFlowContext', () => ({
    useOnrampFlow: () => ({
        error: { showError: false, errorMessage: '' },
        setError: jest.fn(),
        onrampData: null,
        setOnrampData: jest.fn(),
    }),
}))
jest.mock('@/context/authContext', () => {
    const auth = () => ({ user: { user: { userId: 'u1' } }, fetchUser: jest.fn() })
    return { useAuth: auth, useOptionalAuth: auth }
})
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({ isLoading: false, error: null, showWrapper: false }),
    // Bridge has the signature; the account still asks for the terms
    resolveBridgeTosClose: async () => 'unconfirmed',
}))
jest.mock('@/hooks/useGateActions', () => ({ useGateActions: () => ({}) }))
jest.mock('@/hooks/useWaitingOnProviderModal', () => ({ useWaitingOnProviderModal: () => ({ isOpen: false }) }))
jest.mock('@/hooks/useBankRegionIntent', () => ({ useBankRegionIntent: () => () => 'STANDARD' }))
jest.mock('@/hooks/useBridgeProviderId', () => ({ useBridgeProviderId: () => 'bridge' }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ balance: undefined }) }))
const mockRate = { price: { buy: 1, sell: 1 }, isLoading: false, isError: false, refetch: jest.fn() }
const mockQuote = { peanutFee: 0, netRate: 1.1, isLoading: false, isError: false, refetch: jest.fn() }
const mockLimits = { isBlocking: false, isWarning: false }
jest.mock('@/hooks/useCurrency', () => ({ useCurrency: () => mockRate }))
jest.mock('@/hooks/useOnrampQuote', () => ({ useOnrampQuote: () => mockQuote }))
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({ useLimitsValidation: () => mockLimits }))
jest.mock('@/features/paperwork-verification/analytics', () => ({ useKycControl: () => ({ track: jest.fn() }) }))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({ DEPOSIT_ACCOUNTS_QUERY_KEY: ['accounts'] }))
jest.mock('@/app/actions/users', () => ({
    getBridgeTosLink: async () => ({ data: { tosLink: 'https://compliance.test/tos' } }),
}))

let mockCloseIframe: (source: string) => Promise<void>
jest.mock('@/components/Global/IframeWrapper', () => ({
    __esModule: true,
    default: ({ visible, onClose }: { visible: boolean; onClose: typeof mockCloseIframe }) => {
        mockCloseIframe = onClose
        return visible ? <div data-testid="accept-terms" /> : null
    },
}))
jest.mock('@/components/Kyc/BridgeTermsCard', () => ({ BridgeTermsCard: () => null }))
let mockSetAmount: (value: string) => void
jest.mock('@/components/Global/AmountInput', () => ({
    __esModule: true,
    default: ({ setPrimaryAmount }: { setPrimaryAmount: typeof mockSetAmount }) => {
        mockSetAmount = setPrimaryAmount
        return null
    },
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/attention/AttentionSlot', () => ({ AttentionSlot: () => null }))
jest.mock('@/features/limits/components/LimitsWarningCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/RateUnavailable', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/AddMoney/components/OnrampConfirmationModal', () => ({ OnrampConfirmationModal: () => null }))
jest.mock('@/components/AddMoney/components/AddMoneyBankDetails', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))
jest.mock('@/components/Kyc/KycReverificationPendingModal', () => ({ KycReverificationPendingModal: () => null }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/ProvideEmailStep', () => ({ __esModule: true, default: () => null }))

import { BridgeBankOnrampView } from '../BridgeBankOnrampView'

const termsStep = () => screen.queryByText('bridgeTos.title')
const tapContinue = () => {
    const page = () => (
        <NuqsTestingAdapter searchParams={{ step: 'inputAmount', amount: '100' }} hasMemory>
            <BridgeBankOnrampView />
        </NuqsTestingAdapter>
    )
    const { rerender } = render(page())
    fireEvent.click(screen.getByRole('button', { name: 'continue' }))
    return () => rerender(page())
}

const acceptTerms = async (refresh?: () => void) => {
    const rerender = tapContinue()
    fireEvent.click(screen.getAllByRole('button', { name: 'continue' }).at(-1)!)
    await screen.findByTestId('accept-terms')
    if (refresh) {
        refresh()
        rerender()
    }
    await act(async () => mockCloseIframe('tos_accepted'))
    await waitFor(() => expect(termsStep()).toBeNull())
}

beforeEach(() => {
    jest.clearAllMocks()
    __resetBridgeTosAcceptedForTests()
    mockCreateOnramp.mockResolvedValue({})
    mockRails = [usd, eur]
    mockQuote.peanutFee = 0
    mockQuote.netRate = 1.1
    mockQuote.refetch = jest.fn()
    mockQuote.isLoading = false
    mockQuote.isError = false
    mockRate.isLoading = false
    mockRate.isError = false
    mockLimits.isBlocking = false
})

it('Continue opens the terms, also while another bank account of the person works', () => {
    expect(mockGateFor('deposit', { channel: 'bank', country: 'EU' }).kind).toBe('accept-tos')
    expect(mockGateFor('deposit', { channel: 'bank' }).kind).toBe('ready')
    tapContinue()
    expect(termsStep()).toBeInTheDocument()
})

it('accepted terms start the deposit once and do not open again while the account still asks for them', async () => {
    mockRails = [eur]
    await acceptTerms()

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(termsStep()).toBeNull()
    expect(mockCreateOnramp).toHaveBeenCalledTimes(1)
})

it('continues when the account is ready and the displayed fee is unchanged', async () => {
    mockQuote.peanutFee = 0.003
    await acceptTerms(() => {
        mockRails = [usd, eurReady]
    })
    expect(mockCreateOnramp).toHaveBeenCalledTimes(1)
})

it('stops for SEPA terms that replace the signed base terms on the EUR account', async () => {
    await acceptTerms(() => {
        mockRails = [usd, eurWithTerms(SEPA_TOS)]
    })
    expect(mockCreateOnramp).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'continue' }))
    expect(termsStep()).toBeInTheDocument()
})

it.each([
    [0, 0.003],
    [0.003, 0],
])('requires another tap when the fee moves from %s to %s during terms', async (shown, now) => {
    mockQuote.peanutFee = shown
    await acceptTerms(() => {
        mockQuote.peanutFee = now
    })
    expect(mockCreateOnramp).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'continue' }))
    await waitFor(() => expect(mockCreateOnramp).toHaveBeenCalledTimes(1))
    expect(termsStep()).toBeNull()
})

it.each([
    [
        'the fee quote is loading',
        (): void => {
            mockQuote.isLoading = true
        },
    ],
    [
        'the fee quote failed',
        (): void => {
            mockQuote.isError = true
        },
    ],
    [
        'the exchange rate is loading',
        (): void => {
            mockRate.isLoading = true
        },
    ],
    [
        'the exchange rate failed',
        (): void => {
            mockRate.isError = true
        },
    ],
    [
        'limits block the amount',
        (): void => {
            mockLimits.isBlocking = true
        },
    ],
] as const)('does not create after terms when %s', async (_, refresh) => {
    await acceptTerms(() => {
        mockRails = [usd, eurReady]
        refresh()
    })
    // a loading button has another name, and it is the only one left
    expect(screen.getByRole('button')).toBeDisabled()
    expect(mockCreateOnramp).not.toHaveBeenCalled()
})

const tapAgain = () => fireEvent.click(screen.getByRole('button', { name: 'continue' }))
const created = () => mockCreateOnramp.mock.calls.map(([args]) => args.amount)

// the change is on the server only: the page learns it by reading the quote again
it('reads the quote again after terms and stops when the fee moved', async () => {
    mockQuote.refetch = jest.fn(async () => void (mockQuote.peanutFee = 0.003))
    await acceptTerms()

    expect(await screen.findByTestId('onramp-deposit-fee')).toBeInTheDocument()
    expect(mockCreateOnramp).not.toHaveBeenCalled()
    tapAgain()
    await waitFor(() => expect(mockCreateOnramp).toHaveBeenCalledTimes(1))
})

// a bank deposit converts at the rate when the money arrives
it('does not ask for another tap when only the rate moved', async () => {
    mockQuote.refetch = jest.fn(async () => void (mockQuote.netRate = 1.2))
    await acceptTerms()

    await waitFor(() => expect(mockCreateOnramp).toHaveBeenCalledTimes(1))
})

it('creates nothing when the amount changed during signing, then one deposit for the new amount', async () => {
    tapContinue()
    fireEvent.click(screen.getAllByRole('button', { name: 'continue' }).at(-1)!)
    await screen.findByTestId('accept-terms')
    await act(async () => mockSetAmount('101'))
    await act(async () => mockCloseIframe('tos_accepted'))
    await waitFor(() => expect(termsStep()).toBeNull())

    expect(mockCreateOnramp).not.toHaveBeenCalled()
    tapAgain()
    await waitFor(() => expect(created()).toEqual(['101']))
})

it('does not ask for the signed terms again after a failed deposit and an amount edit', async () => {
    mockCreateOnramp.mockRejectedValueOnce(new Error('no'))
    await acceptTerms()
    await waitFor(() => expect(mockCreateOnramp).toHaveBeenCalledTimes(1))

    await act(async () => mockSetAmount('101'))
    tapAgain()
    await waitFor(() => expect(created()).toEqual(['100', '101']))
    expect(termsStep()).toBeNull()
})
