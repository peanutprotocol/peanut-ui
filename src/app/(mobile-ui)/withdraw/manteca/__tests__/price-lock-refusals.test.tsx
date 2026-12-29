/**
 * What the amount step says when the price lock is refused: the LOCKED rate takes the amount over a
 * limit it fits at the indicative rate, or Manteca asks for proof of fund origin.
 * The limits hook, its helpers, the limits card and the amount field are real.
 */
import React from 'react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { parseUnits } from 'viem'
import { SpendRecoveryQuoteReviewError } from '@/hooks/wallet/signSpendRetry'
import en from '@/i18n/app/messages/en.json'
import type { MantecaLimit } from '@/interfaces/interfaces'
import MantecaWithdrawFlow from '../page'

const mockParams = 'country=argentina&method=bank-transfer&account=qa-ar-1'
const mockBalance = parseUnits('5000', 6)
const mockSignSpend = jest.fn()
const mockInitiateWithdraw = jest.fn()
const LIMIT: MantecaLimit = {
    exchangeCountry: 'ARG',
    type: 'EXCHANGE',
    asset: 'ARS',
    yearlyLimit: '90000000',
    availableYearlyLimit: '90000000',
    monthlyLimit: '9000000',
    availableMonthlyLimit: '9000000',
}
const mockMantecaLimits = [LIMIT]

jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'user-1' },
            accounts: [{ id: 'qa-ar-1', type: 'manteca', identifier: 'qa.account' }],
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
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
    usePathname: () => '/withdraw/manteca',
}))
jest.mock('@/features/kill-switches/kill-switches-store', () => {
    const killSwitches = { disabledMantecaCurrencies: [] }
    return { getKillSwitches: () => killSwitches, subscribeKillSwitches: () => () => {} }
})
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        spendableBalance: mockBalance,
        spendableBalanceDecimal: Number(mockBalance) / 1e6,
        formattedSpendableBalance: '5,000.00',
    }),
}))
jest.mock('@/hooks/wallet/useSignSpendBundle', () => ({ useSignSpendBundle: () => ({ signSpend: mockSignSpend }) }))
jest.mock('@/hooks/wallet/useSmartSpendPreparation', () => ({
    useSmartSpendPreparation: () => ({ takePreparedSmartSpend: () => null }),
}))
jest.mock('@/hooks/wallet/useStaleSessionGuard', () => ({ useStaleSessionGuard: () => jest.fn() }))
jest.mock('@/hooks/useFriendlyError', () => ({ useFriendlyError: () => jest.fn() }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn(), useReturnTo: () => jest.fn() }))
jest.mock('@/hooks/useRainCardOverview', () => ({ useRainCardOverview: () => ({ overview: null }) }))
jest.mock('@/hooks/useCurrency', () => ({
    useCurrency: () => ({ code: 'ARS', price: { sell: 1450.5, buy: 1450.5 }, isLoading: false }),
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
jest.mock('@/hooks/useLimits', () => ({
    useLimits: () => ({
        limits: { manteca: mockMantecaLimits, bridge: null, avenia: null },
        mantecaLimits: mockMantecaLimits,
        bridgeLimits: null,
        aveniaLimits: null,
        isLoading: false,
        hasMantecaLimits: true,
        hasBridgeLimits: false,
        refetch: jest.fn(),
    }),
}))
jest.mock('@/hooks/usePointsCalculation', () => ({ usePointsCalculation: () => ({}) }))
jest.mock('@/hooks/usePointsConfetti', () => ({ usePointsConfetti: () => {} }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({ SumsubKycWrapper: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/withdraw/views/PixKeySendView', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/pix/usePixPayBlock', () => ({ usePixPayBlock: () => null }))
jest.mock('@/services/manteca', () => ({
    mantecaApi: { initiateWithdraw: (...args: unknown[]) => mockInitiateWithdraw(...args) },
}))

const lock = (usdAmount: string, fiatAmount: string, price: string) => ({
    data: {
        priceLockCode: 'lock-1',
        price,
        usdAmount,
        fiatAmount,
        currency: 'ARS',
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
        expiresInMs: 120_000,
    },
})

const tree = () => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NuqsTestingAdapter searchParams={mockParams} hasMemory>
            <MantecaWithdrawFlow />
        </NuqsTestingAdapter>
    </QueryClientProvider>
)
const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })
const continueButton = () => screen.getByRole('button', { name: 'Continue' })
const CAP_REASON = /withdraw up to \$2,000 per transaction/i

beforeEach(() => {
    mockSignSpend.mockReset()
    mockInitiateWithdraw.mockReset()
})

test('a lock over the cap stays on the amount step with the limit reason, and is not requested again', async () => {
    mockInitiateWithdraw.mockResolvedValue(lock('2009.353889', '2900000.00', '1443.25'))
    renderWithIntl(tree())
    type('2900000')
    // $1,999.31 at the indicative rate: nothing to say yet
    expect(screen.queryByText(CAP_REASON)).not.toBeInTheDocument()
    expect(continueButton()).toBeEnabled()

    await act(async () => fireEvent.click(continueButton()))

    expect(screen.getByText(CAP_REASON)).toBeInTheDocument()
    expect(screen.getByText(/amount to withdraw/i)).toBeInTheDocument()
    // over the limit the primary is the limit action, never a second price lock (Release 174 review)
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    expect(screen.getByTestId('over-limit-action')).toBeInTheDocument()
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
})

test('once the refused quote expires, the same amount can ask for a new one', async () => {
    mockInitiateWithdraw.mockResolvedValueOnce(lock('2009.353889', '2900000.00', '1443.25'))
    renderWithIntl(tree())
    type('2900000')
    jest.useFakeTimers()
    try {
        await act(async () => fireEvent.click(continueButton()))
        await act(async () => jest.advanceTimersByTime(119_000))
        expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
        expect(screen.getByTestId('over-limit-action')).toBeInTheDocument()
        await act(async () => jest.advanceTimersByTime(1_000))
        expect(screen.queryByText(CAP_REASON)).not.toBeInTheDocument()
        expect(continueButton()).toBeEnabled()
    } finally {
        jest.useRealTimers()
    }

    mockInitiateWithdraw.mockResolvedValueOnce(lock('1999.310583', '2900000.00', '1450.5'))
    await act(async () => fireEvent.click(continueButton()))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Withdraw' })).toBeEnabled())
})

test('a lower amount clears the reason and reaches the review', async () => {
    mockInitiateWithdraw.mockResolvedValueOnce(lock('2009.353889', '2900000.00', '1443.25'))
    renderWithIntl(tree())
    type('2900000')
    await act(async () => fireEvent.click(continueButton()))
    expect(screen.getByText(CAP_REASON)).toBeInTheDocument()

    type('2880000')
    expect(screen.queryByText(CAP_REASON)).not.toBeInTheDocument()
    mockInitiateWithdraw.mockResolvedValueOnce(lock('1995.496276', '2880000.00', '1443.25'))
    await act(async () => fireEvent.click(continueButton()))
    await waitFor(() => expect(screen.queryByText(/amount to withdraw/i)).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeEnabled()
})

test('a refreshed quote over the cap returns to the amount step with the reason, and is never submitted', async () => {
    mockInitiateWithdraw.mockResolvedValueOnce(lock('1999.310583', '2900000.00', '1450.5'))
    renderWithIntl(tree())
    type('2900000')
    await act(async () => fireEvent.click(continueButton()))
    const withdraw = () => screen.getByRole('button', { name: 'Withdraw' })
    await waitFor(() => expect(withdraw()).toBeEnabled())

    // signing asks for a new quote, and the rate has moved
    mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('quote expired')))
    mockInitiateWithdraw.mockResolvedValueOnce(lock('2009.353889', '2900000.00', '1443.25'))
    await act(async () => fireEvent.click(withdraw()))
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(2)

    await act(async () => fireEvent.click(withdraw()))

    expect(await screen.findByText(CAP_REASON)).toBeInTheDocument()
    expect(screen.getByTestId('over-limit-action')).toBeInTheDocument()
    expect(mockSignSpend).toHaveBeenCalledTimes(1)
})

test.each([
    ['a refused amount, no upload', false, false, en.errors.mantecaFundOriginRequired],
    ['a refused amount, upload offered', false, true, en.errors.mantecaFundOriginRequired],
    ['a refused account, no upload', true, false, en.errors.providerRejected],
    ['a refused account, upload offered', true, true, en.limits.increaseDrawer.allOperationsBlockedError],
])('words a fund-origin refusal: %s', async (_case, allOperationsBlocked, canRequestLimitIncrease, copy) => {
    mockInitiateWithdraw.mockResolvedValue({
        error: 'MANTECA_FUND_ORIGIN_REQUIRED',
        code: 'MANTECA_FUND_ORIGIN_REQUIRED',
        geo: 'AR',
        allOperationsBlocked,
        canRequestLimitIncrease,
    })
    renderWithIntl(tree())
    type('100000')
    await act(async () => fireEvent.click(continueButton()))

    // "contact support" inside the copy is a link, so the text is split across elements
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes(copy))).toBe(true)
    expect(!!screen.queryByTestId('withdraw-manteca-increase-limits-cta')).toBe(canRequestLimitIncrease)
})
