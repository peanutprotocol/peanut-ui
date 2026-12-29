import React from 'react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { fireEvent, screen, waitFor, act } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { parseUnits } from 'viem'
import MantecaWithdrawFlow from '../page'

const mockPush = jest.fn()
let mockParams = 'country=argentina&method=bank-transfer&account=qa-ar-1'
let mockBalance: bigint | undefined = parseUnits('10', 6)
// The first-use activation has its own tests; the amount screen behind it is what these cover.
// the amount step's add-money action (TASK-25467) reads the add-money readiness; its own tests cover it
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'user-1' },
            accounts: [
                { id: 'qa-ar-1', type: 'manteca', identifier: 'qa.account' },
                { id: 'acct-qa', type: 'manteca', identifier: 'qa.account' },
            ],
        },
        isAuthed: true,
        // /users/me answered in this session: the profile holds the saved accounts
        isUserConfirmed: true,
        isUserLive: true,
        fetchUser: jest.fn(),
    }),
}))
jest.mock('@/features/paperwork-verification/KycFeatureActivationGate', () => ({
    KycFeatureActivationGate: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(mockParams),
    useRouter: () => ({ push: mockPush, replace: mockPush, back: jest.fn() }),
    usePathname: () => '/withdraw/manteca',
}))
jest.mock('@/features/kill-switches/kill-switches-store', () => {
    const killSwitches = { disabledMantecaCurrencies: [] }
    return { getKillSwitches: () => killSwitches, subscribeKillSwitches: () => () => {} }
})
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        spendableBalance: mockBalance,
        spendableBalanceDecimal: mockBalance === undefined ? undefined : Number(mockBalance) / 1e6,
        formattedSpendableBalance: '10.00',
    }),
}))
jest.mock('@/hooks/wallet/useSignSpendBundle', () => ({ useSignSpendBundle: () => ({ signSpend: jest.fn() }) }))
jest.mock('@/hooks/wallet/useSmartSpendPreparation', () => ({
    useSmartSpendPreparation: () => ({ takePreparedSmartSpend: () => null }),
}))
jest.mock('@/hooks/wallet/useStaleSessionGuard', () => ({ useStaleSessionGuard: () => jest.fn() }))
jest.mock('@/hooks/useFriendlyError', () => ({ useFriendlyError: () => jest.fn() }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn(), useReturnTo: () => jest.fn() }))
jest.mock('@/hooks/useRainCardOverview', () => ({ useRainCardOverview: () => ({ overview: null }) }))
jest.mock('@/hooks/useCurrency', () => ({
    useCurrency: () => ({ code: 'ARS', price: { sell: 1200, buy: 1200 }, isLoading: false }),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn(), openSupportWithMessage: jest.fn() }),
    useModalsContextOptional: () => null,
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ rails: [], nextActions: [], capabilities: { routes: [] } }),
}))
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({}) }))
jest.mock('@/hooks/useVerification', () => ({
    useVerification: () => ({ identityVerified: true, canUse: () => true }),
}))
jest.mock('@/hooks/wallet/usePendingTransactions', () => ({
    usePendingTransactions: () => ({ hasPendingTransactions: false }),
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({ useMultiPhaseKycFlow: () => ({}) }))
jest.mock('@/hooks/useSumsubActionFlow', () => ({ useSumsubActionFlow: () => ({}) }))
jest.mock('@/hooks/useLimits', () => ({ useLimits: () => ({}) }))
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({ useLimitsValidation: () => ({ isBlocking: false }) }))
jest.mock('@/features/limits/utils', () => ({
    overLimitAction: jest.requireActual('@/features/limits/utils').overLimitAction,
    getLimitsWarningCardProps: () => null,
    isBrUserEligibleForLimitIncrease: () => false,
}))
jest.mock('@/hooks/usePointsCalculation', () => ({ usePointsCalculation: () => ({}) }))
jest.mock('@/hooks/usePointsConfetti', () => ({ usePointsConfetti: () => {} }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({ SumsubKycWrapper: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ onPrev, title }: { onPrev: () => void; title: string }) => (
        <>
            <h1>{title}</h1>
            <button onClick={onPrev}>Back</button>
        </>
    ),
}))
jest.mock('@/features/withdraw/views/PixKeySendView', () => ({ __esModule: true, default: () => null }))
let mockPixBlock: 'paused' | 'residence' | null = null
jest.mock('@/features/pix/usePixPayBlock', () => ({ usePixPayBlock: () => mockPixBlock }))
jest.mock('@/features/brazil-pause/components/BrazilPausedScreen', () => ({
    BrazilPausedScreen: ({ block }: { block: string }) => <div data-testid="brazil-paused-screen" data-block={block} />,
}))
// the price lock Continue asks for before the review; never a withdrawal
const mockInitiateWithdraw = jest.fn()
jest.mock('@/services/manteca', () => ({
    mantecaApi: { initiateWithdraw: (...args: unknown[]) => mockInitiateWithdraw(...args) },
}))

beforeEach(() => {
    mockPixBlock = null
    mockBalance = parseUnits('10', 6)
    mockParams = 'country=argentina&method=bank-transfer&account=qa-ar-1'
})
function setup() {
    renderWithIntl(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <NuqsTestingAdapter searchParams={mockParams}>
                <MantecaWithdrawFlow />
            </NuqsTestingAdapter>
        </QueryClientProvider>
    )
    return screen.getByRole('textbox')
}

test('keeps a positive local amount below the USD precision blocked, including a currency round trip', () => {
    const field = setup()
    // a peso field reads the Argentine way: the comma marks the cents
    fireEvent.change(field, { target: { value: '0,05' } })
    expect(screen.getByText(/withdraw amount must be at least/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /switch currency/i }))
    expect(field).toHaveValue('0')
    expect(screen.getByText(/withdraw amount must be at least/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /switch currency/i }))
    expect(field).toHaveValue('0,05')
    expect(screen.getByText(/withdraw amount must be at least/i)).toBeInTheDocument()
})

test('blocks an amount above the balance and allows an amount within it', () => {
    const field = setup()
    fireEvent.change(field, { target: { value: '24000' } })
    // TASK-25467: a short balance offers to add money in place of Continue; it withdraws nothing
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    expect(screen.getByTestId('withdraw-manteca-add-money')).toBeInTheDocument()
    expect(screen.getByText(/not enough balance/i)).toBeInTheDocument()
    fireEvent.change(field, { target: { value: '6000' } })
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
})

// Kush on TASK-25467: one tap fills the balance and runs Continue, which only locks a price for the review
test('"Withdraw $<balance>" fills the balance and continues to the price lock in one tap', async () => {
    mockInitiateWithdraw.mockReset().mockResolvedValue({ error: 'stop here' })
    const field = setup()
    fireEvent.change(field, { target: { value: '24000' } })
    await act(async () => fireEvent.click(screen.getByTestId('withdraw-manteca-add-money-spend-balance')))

    await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))
    // the balance, in USD as the user asked for everything, never the $20 typed
    expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '10', currency: 'ARS' })
})

// TASK-22589: the amount is the last step now, so this flow is entered without
// one and collects it here in the local currency.
test('a saved destination opens the amount step', () => {
    setup()
    expect(screen.getByText(/amount to withdraw/i)).toBeInTheDocument()
})

test('a saved account named by its id (links from the ui#4201 bundle) also opens the amount step', () => {
    mockParams = 'country=argentina&method=bank-transfer&account=acct-qa'
    setup()
    expect(screen.getByText(/amount to withdraw/i)).toBeInTheDocument()
})

test('a new destination opens bank details before amount', () => {
    mockParams = 'country=argentina&method=bank-transfer'
    setup()
    expect(screen.queryByText(/amount to withdraw/i)).not.toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', expect.stringMatching(/CBU|CVU|alias/i))
})

test('destination → amount → back → amount does not loop or lose the destination', async () => {
    mockParams = 'country=argentina&method=bank-transfer'
    const field = setup()
    fireEvent.change(field, { target: { value: 'qa.account' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled())
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue' })))
    expect(screen.getByText(/amount to withdraw/i)).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Back' })))
    expect(screen.getByRole('textbox')).toHaveValue('qa.account')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled())
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue' })))
    expect(screen.getByText(/amount to withdraw/i)).toBeInTheDocument()
})

it('shows Send and returns to Send after a bank-origin handoff', async () => {
    mockParams = 'country=argentina&method=bank-transfer&sendMethod=bank'
    setup()
    expect(await screen.findByRole('heading', { name: 'Send' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(mockPush).toHaveBeenCalledWith('/send')
})

// TASK-24197: the pause stops Brazil Pix sends and BRL withdrawals reached by a link or a back step
describe('the Brazil pause', () => {
    function render() {
        renderWithIntl(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <NuqsTestingAdapter searchParams={mockParams}>
                    <MantecaWithdrawFlow />
                </NuqsTestingAdapter>
            </QueryClientProvider>
        )
    }

    test('shows the paused screen for a Pix send', () => {
        mockPixBlock = 'paused'
        mockParams = 'country=brazil&method=pix'
        render()
        expect(screen.getByTestId('brazil-paused-screen')).toHaveAttribute('data-block', 'paused')
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    })

    // a BRL withdrawal to the own account lives on /withdraw/pix (features/pix/__tests__)
    test('mounts no BRL withdrawal here and goes to the neutral Pix page', () => {
        mockPush.mockClear()
        mockParams = 'country=brazil&method=bank-transfer'
        render()
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
        expect(mockPush).toHaveBeenCalledWith('/withdraw/pix')
    })

    // the pay:PIX_BR route, not the app, refuses the residence
    test('shows the residence words for a Pix send from Send the pay route refuses for the residence', () => {
        mockPixBlock = 'residence'
        mockParams = 'country=brazil&method=pix&sendMethod=bank'
        render()
        expect(screen.getByTestId('brazil-paused-screen')).toHaveAttribute('data-block', 'residence')
    })

    // live test on staging, 2026-11-12: outside Send the resident came to withdraw, and their
    // own-account Pix is open on /withdraw/pix; the block screen was a dead end in front of it
    test('sends a resident outside Send to the neutral Pix page, with no block screen', () => {
        mockPush.mockClear()
        mockPixBlock = 'residence'
        mockParams = 'country=brazil&method=pix'
        render()
        expect(screen.queryByTestId('brazil-paused-screen')).not.toBeInTheDocument()
        expect(mockPush).toHaveBeenCalledWith('/withdraw/pix')
    })

    // TASK-24724: the pay route the API sends a resident elsewhere is open, so the Pix-key send is too;
    // their BRL withdrawal goes to /withdraw/pix, whose own route carries any pause (test above)
    test('keeps a Pix-key send open while the pay route is open, whatever Brazil rails the account holds', () => {
        mockPixBlock = null
        mockParams = 'country=brazil&method=pix'
        render()
        expect(screen.queryByTestId('brazil-paused-screen')).not.toBeInTheDocument()
    })

    test('leaves Argentina open', () => {
        mockPixBlock = 'paused'
        render()
        expect(screen.queryByTestId('brazil-paused-screen')).not.toBeInTheDocument()
        expect(screen.getByRole('textbox')).toBeInTheDocument()
    })
})
