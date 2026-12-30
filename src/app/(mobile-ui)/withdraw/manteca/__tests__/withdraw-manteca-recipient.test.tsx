/**
 * Bank-withdraw signing boundary (2026-09-14 Manteca entity split).
 *
 * Drives the page through amount → lock-price → review → Withdraw and pins
 * the money decision AT the signSpend boundary: the depositAddress served
 * by /withdraw/init survives the priceLock state handoff and is the exact
 * recipient signed to; an older API without the field falls back to the
 * legacy constant. Mock strategy mirrors qr-pay-states.test.tsx: mock every
 * hook/service at module level, drive the rendered page.
 */
/* eslint-disable react/display-name */
import React from 'react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// ---------- module-level mocks ----------

const mockSearchParams = new Map<string, string>()
// the amount step's add-money action (TASK-25467) reads the add-money readiness; its own tests cover it
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
jest.mock('next/navigation', () => ({
    useSearchParams: () => ({ get: (key: string) => mockSearchParams.get(key) ?? null }),
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/withdraw/manteca',
    useParams: () => ({}),
}))
jest.mock('next/image', () => (props: Record<string, unknown>) => {
    return React.createElement('img', props as object)
})

let mockBalance: bigint | undefined = 1_000_000_000n
let mockLayoutTap: (() => void) | null = null
const mockSignSpend = jest.fn()
jest.mock('@/hooks/wallet/useSignSpendBundle', () => ({
    useSignSpendBundle: () => ({ signSpend: mockSignSpend }),
}))
jest.mock('@/hooks/wallet/useSmartSpendPreparation', () => ({
    useSmartSpendPreparation: () => ({ takePreparedSmartSpend: () => null }),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ spendableBalance: mockBalance, formattedSpendableBalance: '1000.00' }),
}))
jest.mock('@/hooks/wallet/useStaleSessionGuard', () => ({
    useStaleSessionGuard: () => jest.fn(async () => false),
}))
jest.mock('@/hooks/wallet/spendPreflight', () => ({
    SessionKeyGrantRequiredError: class SessionKeyGrantRequiredError extends Error {},
}))
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({ overview: null }),
}))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn(), useReturnTo: () => jest.fn() }))
jest.mock('@/hooks/useFriendlyError', () => ({
    useFriendlyError: () => (e: unknown) => ({ kind: 'message', message: String(e) }),
}))
jest.mock('@/hooks/wallet/usePendingTransactions', () => ({
    usePendingTransactions: () => ({ hasPendingTransactions: false }),
}))
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({}) }))
jest.mock('@/hooks/useVerification', () => ({
    useVerification: () => ({ identityVerified: true, canUse: () => true }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ rails: [], nextActions: [], capabilities: { routes: [] } }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: 'user-1' }, accounts: [{ id: 'qa-ar-1', type: 'manteca', identifier: 'qa.account' }] },
        isAuthed: true,
        // /users/me answered in this session: the profile holds the saved accounts
        isUserConfirmed: true,
        isUserLive: true,
        fetchUser: jest.fn(),
    }),
}))
jest.mock('@/utils/regions.utils', () => ({
    ...jest.requireActual('@/utils/regions.utils'),
    deriveProviderRejection: () => null,
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({
        isLoading: false,
        error: null,
        phase: null,
        start: jest.fn(),
        reset: jest.fn(),
        config: null,
        sdkToken: null,
        handleInitiateKyc: jest.fn(),
    }),
}))
jest.mock('@/hooks/useCurrency', () => ({
    useCurrency: () => ({
        code: 'ars',
        price: { sell: '1300', buy: '1300' },
        isLoading: false,
        refetch: jest.fn(),
    }),
}))
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: () => ({
        isBlocking: false,
        isWarning: false,
        currency: 'USD',
        validateAmount: () => ({ isBlocking: false }),
    }),
}))
jest.mock('@/features/limits/utils', () => ({
    ...jest.requireActual('@/features/limits/utils'),
    getLimitsWarningCardProps: () => null,
    isBrUserEligibleForLimitIncrease: () => false,
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => undefined,
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn(), openSupportWithMessage: jest.fn() }),
}))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({ SumsubKycWrapper: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/RateUnavailable/RateGateScreen', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/SoundPlayer', () => ({ SoundPlayer: () => null }))
// the Brazil pause reads the signed-in user; it is off here (amount-guard covers it)
jest.mock('@/features/pix/usePixPayBlock', () => ({ usePixPayBlock: () => null }))
jest.mock('@/features/withdraw/views/PixKeySendView', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Banner/MantecaTransfersMaintenanceView', () => ({
    MantecaTransfersMaintenanceView: () => null,
}))
jest.mock('@/features/kill-switches/kill-switches-store', () => {
    const killSwitches = { disabledMantecaCurrencies: [] }
    return { getKillSwitches: () => killSwitches, subscribeKillSwitches: () => () => {} }
})
jest.mock('@/utils/network-triage', () => ({
    captureNetworkTriagedFailure: jest.fn(),
    isNetworkLayerFailure: () => false,
}))
jest.mock('posthog-js', () => ({ capture: jest.fn(), default: { capture: jest.fn() } }))
jest.mock('@sentry/nextjs', () => ({
    captureException: jest.fn(),
    captureMessage: jest.fn(),
    withScope: (cb: (scope: Record<string, jest.Mock>) => void) =>
        cb(
            new Proxy({} as Record<string, jest.Mock>, {
                get: () => jest.fn(),
            })
        ),
}))

// Amount entry, simplified to a single input driving BOTH denominations.
jest.mock('@/components/Global/AmountInput', () => (props: Record<string, unknown>) => {
    const setPrimary = props.setPrimaryAmount as (v: string) => void
    const setSecondary = props.setSecondaryAmount as (v: string) => void
    return (
        <input
            data-testid="amount-input"
            onChange={(e) => {
                setSecondary(e.target.value)
                setPrimary((Number(e.target.value) * 1300).toFixed(2))
            }}
        />
    )
})

const mockInitiateWithdraw = jest.fn()
const mockWithdrawWithSignedTx = jest.fn()
jest.mock('@/services/manteca', () => ({
    ...jest.requireActual('@/services/manteca'),
    mantecaApi: {
        initiateWithdraw: (...args: unknown[]) => mockInitiateWithdraw(...args),
        withdrawWithSignedTx: (...args: unknown[]) => mockWithdrawWithSignedTx(...args),
    },
}))

import MantecaWithdrawPage from '../page'

/** These fixtures intend a LIVE quote: the flow now refuses to sign or submit
 *  against an expired price lock, so a fixed past date is a different case. */
const LIVE_QUOTE_EXPIRY = new Date(Date.now() + 10 * 60_000).toISOString()
const SERVED_ADDRESS = '0x49200bF84dC26349C86ce040019063FeCE88CB1c'
const LEGACY_ADDRESS = '0x959e088a09f61aB01cb83b0eBCc74b2CF6d62053'

function TapBeforePassiveEffects() {
    React.useLayoutEffect(() => {
        const tap = mockLayoutTap
        mockLayoutTap = null
        tap?.()
    })
    return null
}

function renderPage() {
    mockSearchParams.clear()
    mockSearchParams.set('country', 'argentina')
    mockSearchParams.set('method', 'bank')
    mockSearchParams.set('account', 'qa-ar-1')
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = () => (
        <NuqsTestingAdapter searchParams={Object.fromEntries(mockSearchParams)}>
            <IntlWrapper>
                <QueryClientProvider client={queryClient}>
                    <MantecaWithdrawPage />
                    <TapBeforePassiveEffects />
                </QueryClientProvider>
            </IntlWrapper>
        </NuqsTestingAdapter>
    )
    const result = render(view())
    return () => result.rerender(view())
}

async function driveToWithdraw(priceLock: Record<string, unknown>) {
    mockInitiateWithdraw.mockResolvedValue({ data: priceLock })
    renderPage()

    fireEvent.change(await screen.findByTestId('amount-input'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /continue/i }))
    await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))

    const withdrawButton = await screen.findByRole('button', { name: /withdraw/i })
    await act(async () => {
        fireEvent.click(withdrawButton)
    })
    await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))
}

beforeEach(() => {
    mockBalance = 1_000_000_000n
    mockLayoutTap = null
    jest.clearAllMocks()
    mockSignSpend.mockResolvedValue({
        strategy: 'smart-only',
        signedUserOp: {
            signedUserOp: { sender: '0x1', nonce: '0x0', callData: '0x', signature: '0x' },
            chainId: '42161',
            entryPointAddress: '0xentry',
        },
    })
    mockWithdrawWithSignedTx.mockResolvedValue({ data: { id: 'synthetic-1' } })
})

describe('bank-withdraw recipient at the signing boundary', () => {
    test('the API-served entity depositAddress survives the priceLock handoff and reaches signSpend', async () => {
        await driveToWithdraw({
            priceLockCode: 'pl-1',
            price: '1300',
            expiresAt: LIVE_QUOTE_EXPIRY,
            usdAmount: '10',
            fiatAmount: '13000.00',
            currency: 'ars',
            depositAddress: SERVED_ADDRESS,
        })

        expect(mockSignSpend).toHaveBeenCalledWith(expect.objectContaining({ recipient: SERVED_ADDRESS }))
    })

    test('an older API without the field falls back to the legacy constant', async () => {
        await driveToWithdraw({
            priceLockCode: 'pl-1',
            price: '1300',
            expiresAt: LIVE_QUOTE_EXPIRY,
            usdAmount: '10',
            fiatAmount: '13000.00',
            currency: 'ars',
        })

        expect(mockSignSpend).toHaveBeenCalledWith(expect.objectContaining({ recipient: LEGACY_ADDRESS }))
    })
})

describe('current balance at Manteca submission boundaries', () => {
    test.each([5_000_000n, undefined])(
        'does not lock a price when the loaded balance becomes %s before its effect',
        async (balance) => {
            const rerender = renderPage()
            fireEvent.change(await screen.findByTestId('amount-input'), { target: { value: '10' } })
            expect(screen.getByRole('button', { name: /continue/i })).toBeEnabled()
            mockBalance = balance
            mockLayoutTap = () => screen.getByRole('button', { name: /continue/i }).click()
            rerender()
            expect(mockInitiateWithdraw).not.toHaveBeenCalled()
            expect(mockSignSpend).not.toHaveBeenCalled()
        }
    )

    test.each([5_000_000n, undefined])(
        'does not sign when the review balance becomes %s before its effect',
        async (balance) => {
            mockInitiateWithdraw.mockResolvedValue({
                data: {
                    priceLockCode: 'pl-drop',
                    price: '1300',
                    expiresAt: LIVE_QUOTE_EXPIRY,
                    usdAmount: '10',
                    fiatAmount: '13000.00',
                    currency: 'ars',
                    depositAddress: SERVED_ADDRESS,
                },
            })
            const rerender = renderPage()
            fireEvent.change(await screen.findByTestId('amount-input'), { target: { value: '10' } })
            fireEvent.click(screen.getByRole('button', { name: /continue/i }))
            await screen.findByRole('button', { name: /withdraw/i })
            mockBalance = balance
            mockLayoutTap = () => screen.getByRole('button', { name: /withdraw/i }).click()
            rerender()
            expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
            expect(mockSignSpend).not.toHaveBeenCalled()
            expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
        }
    )
})

it('shows localized service-unavailable guidance instead of corporate debt-limit prose', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({
        error: 'Manteca withdraw failed',
        message: 'Company has exceeded their debt limit',
        code: 'MANTECA_TEMPORARILY_UNAVAILABLE',
    })
    await driveToWithdraw({
        priceLockCode: 'pl-1',
        price: '1300',
        expiresAt: LIVE_QUOTE_EXPIRY,
        usdAmount: '10',
        fiatAmount: '13000.00',
        currency: 'ars',
        depositAddress: SERVED_ADDRESS,
    })
    expect(
        await screen.findByText('Transfers are temporarily unavailable. Please check Activity before trying again.')
    ).toBeInTheDocument()
    expect(screen.queryByText(/Company has exceeded/)).not.toBeInTheDocument()
    expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
})
