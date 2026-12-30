/**
 * BankFlowManager — saved-account claim path (TASK-22333).
 *
 * Only the country list used to set `selectedCountry`; a saved account skipped
 * it, so the unlock CTA derived a rest-of-world intent. The account is the
 * destination: clicking it must set the country, and the unlock CTA must send
 * the bank intent for it (Mexico → NA, not LATAM). An account whose country
 * cannot be resolved (empty countryCode/countryName — a known prod state) must
 * not clobber a country the user already picked.
 */
import React from 'react'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { BankFlowManager } from '../BankFlowManager.view'
import { getCountryFromPath } from '@/utils/bridge.utils'
import { addBankAccount } from '@/app/actions/users'

// --- stateful ClaimBankFlow context: re-renders triggered by the component's
// own useState calls read the latest values back
const mockSetSelectedCountry = jest.fn()
const ctx: Record<string, any> = {}
function resetCtx(overrides: Record<string, any> = {}) {
    Object.keys(ctx).forEach((k) => delete ctx[k])
    Object.assign(ctx, {
        flowStep: 'saved-accounts-list',
        setFlowStep: jest.fn((step: string | null) => {
            ctx.flowStep = step
        }),
        selectedCountry: null,
        setSelectedCountry: mockSetSelectedCountry,
        setClaimType: jest.fn(),
        setBankDetails: jest.fn(),
        justCompletedKyc: false,
        setJustCompletedKyc: jest.fn(),
        setShowVerificationModal: jest.fn(),
        ...overrides,
    })
}
jest.mock('@/context/ClaimBankFlowContext', () => ({
    ClaimBankFlowStep: {
        SavedAccountsList: 'saved-accounts-list',
        BankDetailsForm: 'bank-details-form',
        BankConfirmClaim: 'bank-confirm-claim',
        BankCountryList: 'bank-country-list',
    },
    useClaimBankFlow: () => ctx,
}))

// --- the account under test is injected through the saved-accounts hook
let mockSavedAccounts: any[] = []
jest.mock('@/hooks/useSavedAccounts', () => ({
    __esModule: true,
    default: () => ({ status: 'ready', accounts: mockSavedAccounts }),
}))
jest.mock('@/components/Common/SavedAccountsView', () => ({
    __esModule: true,
    default: (props: any) => (
        <div data-testid="saved-accounts">
            {props.savedAccounts.map((account: any) => (
                <button
                    key={account.id}
                    data-testid={`account-${account.id}`}
                    onClick={() => props.onAccountClick(account, '')}
                >
                    {account.id}
                </button>
            ))}
        </div>
    ),
}))

// --- KYC plumbing
const mockHandleInitiateKyc = jest.fn()
const mockGateFor = jest.fn(() => ({ kind: 'needs-enrollment' }))
let mockShowWrapper = false
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({
        handleInitiateKyc: mockHandleInitiateKyc,
        handleRestartIdentity: jest.fn(),
        handleSelfHealResubmit: jest.fn(),
        showWrapper: mockShowWrapper,
        isLoading: false,
        error: null,
    }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ gateFor: mockGateFor }),
}))
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: false }),
}))
jest.mock('@/utils/capability-gate', () => ({
    gateRemedy: (...args: [never]) => jest.requireActual('@/utils/capability-gate').gateRemedy(...args),
    isDuplicateAccountGate: () => false,
    getKycModalVariant: () => 'needs_kyc',
    getGateUserMessage: () => undefined,
    getGateReasonCode: () => undefined,
}))
jest.mock('@/hooks/useTosGuard', () => ({
    useTosGuard: () => ({ guardWithTos: jest.fn(), showBridgeTos: false, hideTos: jest.fn() }),
}))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({
    InitiateKycModal: (props: any) =>
        props.visible ? (
            <button data-testid="kyc-verify-button" onClick={props.onVerify}>
                Verify
            </button>
        ) : null,
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/KycReverificationPendingModal', () => ({
    KycReverificationPendingModal: (props: { isOpen: boolean }) =>
        props.isOpen ? <div data-testid="wait-modal" /> : null,
}))
jest.mock('@/components/Kyc/BridgeTosStep', () => ({ BridgeTosStep: () => null }))
jest.mock('@/components/Claim/Link/views/Confirm.bank-claim.view', () => ({
    ConfirmBankClaimView: (props: any) => (
        <>
            <p data-testid="confirm-owner">{props.fullName}</p>
            <button data-testid="confirm-claim" onClick={props.onConfirm}>
                Confirm
            </button>
        </>
    ),
}))

// --- everything else the view imports but this path never exercises
jest.mock('@/features/withdraw/useUsdPayoutSpeeds', () => ({
    useUsdPayoutSpeeds: () => ({ options: [], isReady: true, applyFreshFee: jest.fn() }),
}))
jest.mock('@/hooks/useDetermineBankClaimType', () => ({
    BankClaimType: {
        GuestBankClaim: 'guest-bank-claim',
        UserBankClaim: 'user-bank-claim',
        ReceiverKycNeeded: 'receiver-kyc-needed',
        GuestKycNeeded: 'guest-kyc-needed',
    },
    useDetermineBankClaimType: () => ({ claimType: 'user-bank-claim' }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { fullName: 'Ana Perez', email: 'ana@example.com' } }, fetchUser: jest.fn() }),
    useOptionalAuth: () => null,
}))
jest.mock('@/context/loadingStates.context', () => {
    const { createContext } = jest.requireActual('react')
    return { loadingStateContext: createContext({ isLoading: false, setLoadingState: jest.fn() }) }
})
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/components/Claim/useClaimLink', () => ({ __esModule: true, default: () => ({ claimLink: jest.fn() }) }))
jest.mock('@/hooks/useFriendlyError', () => ({ useFriendlyError: () => (e: unknown) => String(e) }))
jest.mock('@/app/actions/external-accounts', () => ({ createGuestClaimExternalAccount: jest.fn() }))
jest.mock('@/app/actions/offramp', () => ({
    confirmOfframp: jest.fn(),
    createOfframp: jest.fn(),
    createOfframpForGuest: jest.fn(),
}))
jest.mock('@/app/actions/users', () => ({ addBankAccount: jest.fn(), getUserById: jest.fn() }))
jest.mock('@/utils/general.utils', () => ({ formatTokenAmount: (n: number) => String(n) }))
jest.mock('@/utils/bridge-accounts.utils', () => ({
    getBridgeChainName: () => 'arbitrum',
    getBridgeTokenName: () => 'usdc',
}))
jest.mock('@/utils/peanut-link.utils', () => ({ generateKeysFromString: jest.fn(), getParamsFromLink: jest.fn() }))
jest.mock('@/utils/peanut-claim.utils', () => ({ getContractAddress: () => '0x0' }))
jest.mock('@/utils/withdraw.utils', () => ({ getCountryCodeForWithdraw: (id: string) => id }))
jest.mock('@/components/AddWithdraw/DynamicBankAccountForm', () => ({
    DynamicBankAccountForm: (props: any) => (
        <button
            data-testid="submit-form"
            onClick={() => props.onSuccess({}, { firstName: 'Ana', lastName: 'Perez' })}
        />
    ),
}))
jest.mock('@/components/Common/CountryListRouter', () => ({ CountryListRouter: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Invites/badge-campaign-context', () => ({ badgeCampaignForLegacyWire: () => undefined }))
jest.mock('@/services/sendLinks', () => ({ sendLinksApi: {} }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: jest.fn() }),
}))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const claimLinkData: any = {
    sender: { userId: 'sender-1' },
    senderAddress: '0xsender',
    amount: 1000000n,
    tokenDecimals: 6,
    tokenSymbol: 'USDC',
    chainId: '42161',
    contractVersion: 'v4.3',
}
const clabeAccount = (details: Record<string, string>) => ({
    id: 'acc-mx',
    type: 'clabe',
    identifier: '002010077777777771',
    bridgeAccountId: 'bridge-acc-1',
    details,
})

// the view reads only claimLinkData / onCustom / setTransactionHash off IClaimScreenProps
const props: any = { claimLinkData, onCustom: jest.fn(), setTransactionHash: jest.fn() }

function renderView() {
    return render(<BankFlowManager {...props} />)
}

beforeEach(() => {
    jest.clearAllMocks()
    mockGateFor.mockReturnValue({ kind: 'needs-enrollment' })
    mockShowWrapper = false
    resetCtx()
})

test('clicking a saved Mexico CLABE account sets selectedCountry to Mexico', async () => {
    mockSavedAccounts = [clabeAccount({ countryCode: 'MEX', countryName: 'mexico', accountOwnerName: 'Ana Perez' })]
    renderView()

    await act(async () => {
        fireEvent.click(screen.getByTestId('account-acc-mx'))
    })

    expect(mockSetSelectedCountry).toHaveBeenCalledWith(expect.objectContaining({ id: 'MX', region: 'latam' }))
})

test('empty CLABE country metadata still resolves Mexico from the account type', async () => {
    resetCtx({ selectedCountry: getCountryFromPath('germany') })
    mockSavedAccounts = [clabeAccount({ countryCode: '', countryName: '', accountOwnerName: 'Ana Perez' })]
    renderView()

    await act(async () => {
        fireEvent.click(screen.getByTestId('account-acc-mx'))
    })

    expect(mockSetSelectedCountry).toHaveBeenCalledWith(expect.objectContaining({ id: 'MX', region: 'latam' }))
})

test('an account with no country or rail metadata does not clobber the country already picked', async () => {
    resetCtx({ selectedCountry: getCountryFromPath('germany') })
    mockSavedAccounts = [
        { ...clabeAccount({ countryCode: '', countryName: '', accountOwnerName: 'Ana Perez' }), type: 'unknown' },
    ]
    renderView()

    await act(async () => {
        fireEvent.click(screen.getByTestId('account-acc-mx'))
    })

    expect(mockSetSelectedCountry).not.toHaveBeenCalled()
})

test('unlock CTA after a saved Mexico account sends the NA intent, not LATAM', async () => {
    // the real context would now hold Mexico (previous test); mirror that here
    resetCtx({ selectedCountry: getCountryFromPath('mexico') })
    mockSavedAccounts = [clabeAccount({ countryCode: 'MEX', countryName: 'mexico', accountOwnerName: 'Ana Perez' })]
    renderView()

    // saved account → confirm step (localBankDetails set) → confirm → gate is
    // needs-enrollment → KYC modal → verify
    await act(async () => {
        fireEvent.click(screen.getByTestId('account-acc-mx'))
    })
    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
    await act(async () => {
        fireEvent.click(screen.getByTestId('kyc-verify-button'))
    })

    expect(mockGateFor).toHaveBeenCalledWith('withdraw', { railId: 'bridge.spei_mx' })
    expect(mockHandleInitiateKyc.mock.calls[0].slice(0, 3)).toEqual(['NA', undefined, true])
})

// TASK-24177: a saved account can belong to a company, and the money goes to its owner.
test.each([
    ['its saved owner', 'Acme GmbH', 'Acme GmbH'],
    ['the user when it was saved without an owner', '', 'Ana Perez'],
])('the confirm screen of a saved account names %s', async (_, accountOwnerName, shown) => {
    mockSavedAccounts = [clabeAccount({ countryCode: 'MEX', countryName: 'mexico', accountOwnerName })]
    renderView()

    await act(async () => {
        fireEvent.click(screen.getByTestId('account-acc-mx'))
    })

    expect(screen.getByTestId('confirm-owner')).toHaveTextContent(shown)
})

test('typing the number of a saved company account in a claim confirms the company, not the typed name', async () => {
    resetCtx({ flowStep: 'bank-details-form', selectedCountry: getCountryFromPath('mexico') })
    // the API answers a re-add with the account as it was saved
    ;(addBankAccount as jest.Mock).mockResolvedValue({
        data: clabeAccount({ countryCode: 'MEX', countryName: 'mexico', accountOwnerName: 'Acme GmbH' }),
    })
    renderView()

    await act(async () => {
        fireEvent.click(screen.getByTestId('submit-form'))
    })

    expect(screen.getByTestId('confirm-owner')).toHaveTextContent('Acme GmbH')
})

// A rail still provisioning has nothing for the user to do; the unlock modal
// offered a fresh verification instead.
test('a pending rail shows the wait, never the unlock modal', async () => {
    mockGateFor.mockReturnValue({ kind: 'pending' })
    resetCtx({ selectedCountry: getCountryFromPath('mexico') })
    mockSavedAccounts = [clabeAccount({ countryCode: 'MEX', countryName: 'mexico', accountOwnerName: 'Ana Perez' })]
    renderView()

    await act(async () => {
        fireEvent.click(screen.getByTestId('account-acc-mx'))
    })
    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })

    expect(screen.getByTestId('wait-modal')).toBeInTheDocument()
    expect(screen.queryByTestId('kyc-verify-button')).toBeNull()
    expect(mockHandleInitiateKyc).not.toHaveBeenCalled()
})

test('the KYC modal stays while nothing opened and closes once the SDK opens', async () => {
    resetCtx({ selectedCountry: getCountryFromPath('mexico') })
    mockSavedAccounts = [clabeAccount({ countryCode: 'MEX', countryName: 'mexico', accountOwnerName: 'Ana Perez' })]
    const { rerender } = renderView()
    await act(async () => {
        fireEvent.click(screen.getByTestId('account-acc-mx'))
    })
    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
    await act(async () => {
        fireEvent.click(screen.getByTestId('kyc-verify-button'))
    })
    expect(screen.getByTestId('kyc-verify-button')).toBeInTheDocument()

    mockShowWrapper = true
    rerender(<BankFlowManager {...props} />)
    expect(screen.queryByTestId('kyc-verify-button')).not.toBeInTheDocument()
})
