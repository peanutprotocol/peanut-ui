/**
 * BridgeBankOnrampView — the EUR deposit fee shows before Continue.
 *
 * With the fee on, a EUR top-up must not reach the confirmation while the fee
 * quote is missing: the fee line could not show, and the transfer would carry
 * a fee the user never saw (Chip, ui#4406). The flow hook and heavy children
 * are stubbed; only the amount step's fee line and Continue gate are under test.
 */
import React from 'react'
import { render, screen } from '@testing-library/react'

let mockFlow: Record<string, any> = {}
let mockQuote = { peanutFee: 0.003, isLoading: false, isError: false, refetch: jest.fn() }
jest.mock('../../useBridgeBankFlow', () => ({ useBridgeBankFlow: () => mockFlow }))
jest.mock('@/hooks/useOnrampQuote', () => ({ useOnrampQuote: () => mockQuote }))
jest.mock('@/hooks/useBridgeProviderId', () => ({ useBridgeProviderId: () => 'bridge' }))
jest.mock('@/components/Global/AmountInput', () => ({ __esModule: true, default: () => <div>amount</div> }))
jest.mock('@/features/attention/AttentionSlot', () => ({ AttentionSlot: () => null }))
jest.mock('@/components/AddMoney/components/OnrampConfirmationModal', () => ({ OnrampConfirmationModal: () => null }))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))
jest.mock('@/components/Kyc/KycReverificationPendingModal', () => ({ KycReverificationPendingModal: () => null }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }))
jest.mock('@/components/Kyc/ProvideEmailStep', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Kyc/BridgeTosStep', () => ({ BridgeTosStep: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/limits/components/LimitsWarningCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/RateUnavailable', () => ({
    __esModule: true,
    default: () => <div>rate-unavailable</div>,
}))

import { BridgeBankOnrampView } from '../BridgeBankOnrampView'

beforeEach(() => {
    mockQuote = { peanutFee: 0.003, isLoading: false, isError: false, refetch: jest.fn() }
    mockFlow = {
        urlState: { step: 'inputAmount' },
        setUrlState: jest.fn(),
        user: {},
        selectedCountry: { id: 'DE' },
        localCurrency: 'EUR',
        onBack: jest.fn(),
        gate: { kind: 'ready' },
        t: (k: string, v?: Record<string, string>) => (v ? `${k} ${Object.values(v).join(' ')}` : k),
        tCommon: (k: string) => k,
        rawTokenAmount: '1000',
        handleTokenAmountChange: jest.fn(),
        minimumAmount: 1,
        validationError: undefined,
        limitsValidation: { isBlocking: false },
        isNonEuroSepa: false,
        isUK: false,
        isRateLoading: false,
        isRateError: false,
        refetchRate: jest.fn(),
        error: { showError: false, errorMessage: '' },
        isCreatingOnramp: false,
        handleAmountContinue: jest.fn(),
        sumsubFlow: {},
        pendingModal: {},
    }
})

const continueButton = () => screen.getByRole('button', { name: /continue/ })

it('states the fee for the typed amount before Continue', () => {
    render(<BridgeBankOnrampView />)
    expect(screen.getByTestId('onramp-deposit-fee').textContent).toBe('eurDepositFeeAmount 0.3% (€3)')
    expect(continueButton()).not.toBeDisabled()
})

it('holds Continue while the EUR fee quote loads', () => {
    mockQuote = { ...mockQuote, peanutFee: 0, isLoading: true }
    render(<BridgeBankOnrampView />)
    expect(continueButton()).toBeDisabled()
})

it('holds Continue and offers a retry when the EUR fee quote fails', () => {
    mockQuote = { ...mockQuote, peanutFee: 0, isError: true }
    render(<BridgeBankOnrampView />)
    expect(continueButton()).toBeDisabled()
    expect(screen.getByText('rate-unavailable')).toBeTruthy()
})

it('shows no fee line while the fee is off', () => {
    mockQuote = { ...mockQuote, peanutFee: 0 }
    render(<BridgeBankOnrampView />)
    expect(screen.queryByTestId('onramp-deposit-fee')).toBeNull()
    expect(continueButton()).not.toBeDisabled()
})
