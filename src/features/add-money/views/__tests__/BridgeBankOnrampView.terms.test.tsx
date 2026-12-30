/**
 * Add money by bank and Bridge's terms, with the real flow hook, gate rules,
 * useTosGuard and BridgeTosStep (TASK-26370). The person has a US account that
 * works and a EUR one that still needs the terms: the page reads the EUR gate,
 * and "any bank deposit" would read the US one.
 */
import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { deriveGate, type GateScope } from '@/utils/capability-gate'
import type { NextAction, RailCapability, RailOperation } from '@/types/capabilities'

jest.mock('next/navigation', () => ({
    useParams: () => ({ country: 'germany' }),
    useRouter: () => ({ push: jest.fn() }),
}))
jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const TOS: NextAction = { key: 'accept-tos', kind: 'accept-tos', purpose: 'accept-bridge-tos' }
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
const eur: RailCapability = {
    ...bankRail('bridge.sepa_eu', 'SEPA_EU', 'EU', 'EUR'),
    status: 'requires-info',
    blockingActions: [TOS.key],
    reason: { code: 'tos_required', userMessage: 'Accept the terms to continue.' },
    resolved: {
        status: 'fixable',
        blocking: { code: 'tos_required', userMessage: 'Accept the terms to continue.', selfHealable: true },
        nextAction: TOS,
    },
}
let mockRails: RailCapability[] = []
const mockCapabilities = () => withFeatureReport({ rails: mockRails, nextActions: [TOS] })
const mockGateFor = (op: RailOperation, scope?: GateScope) =>
    deriveGate({ ...mockCapabilities(), isLoading: false, identityVerified: true }, op, scope)
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ capabilities: mockCapabilities(), nextActions: [TOS], gateFor: mockGateFor }),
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
jest.mock('@/hooks/useCurrency', () => ({
    useCurrency: () => ({ price: { buy: 1, sell: 1 }, isLoading: false, isError: false, refetch: jest.fn() }),
}))
jest.mock('@/hooks/useOnrampQuote', () => ({
    useOnrampQuote: () => ({ peanutFee: 0, isLoading: false, isError: false, refetch: jest.fn() }),
}))
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: () => ({ isBlocking: false, isWarning: false }),
}))
jest.mock('@/features/paperwork-verification/analytics', () => ({ useKycControl: () => ({ track: jest.fn() }) }))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({ DEPOSIT_ACCOUNTS_QUERY_KEY: ['accounts'] }))
jest.mock('@/app/actions/users', () => ({
    getBridgeTosLink: async () => ({ data: { tosLink: 'https://compliance.test/tos' } }),
}))

jest.mock('@/components/Global/IframeWrapper', () => ({
    __esModule: true,
    default: ({ visible, onClose }: { visible: boolean; onClose: (source: string) => void }) =>
        visible ? <button data-testid="accept-terms" onClick={() => onClose('tos_accepted')} /> : null,
}))
jest.mock('@/components/Kyc/BridgeTermsCard', () => ({ BridgeTermsCard: () => null }))
jest.mock('@/components/Global/AmountInput', () => ({ __esModule: true, default: () => null }))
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
    render(
        <NuqsTestingAdapter searchParams={{ step: 'inputAmount', amount: '100' }}>
            <BridgeBankOnrampView />
        </NuqsTestingAdapter>
    )
    fireEvent.click(screen.getByRole('button', { name: 'continue' }))
}

beforeEach(() => {
    jest.clearAllMocks()
    mockCreateOnramp.mockResolvedValue({})
})

it('Continue opens the terms, also while another bank account of the person works', () => {
    mockRails = [usd, eur]
    expect(mockGateFor('deposit', { channel: 'bank', country: 'EU' }).kind).toBe('accept-tos')
    expect(mockGateFor('deposit', { channel: 'bank' }).kind).toBe('ready')
    tapContinue()
    expect(termsStep()).toBeInTheDocument()
})

it('accepted terms start the deposit once and do not open again while the account still asks for them', async () => {
    mockRails = [eur]
    tapContinue()
    fireEvent.click(screen.getAllByRole('button', { name: 'continue' }).at(-1)!)
    fireEvent.click(await screen.findByTestId('accept-terms'))

    await waitFor(() => expect(mockCreateOnramp).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(termsStep()).toBeNull())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(termsStep()).toBeNull()
    expect(mockCreateOnramp).toHaveBeenCalledTimes(1)
})
