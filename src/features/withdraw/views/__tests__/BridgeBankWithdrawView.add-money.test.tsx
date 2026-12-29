/**
 * TASK-25467: a bank withdrawal (EUR, GBP, MXN, COP, USD) that the balance cannot cover adds the gap in
 * place. "Add $X" leads, "Withdraw $<balance>" follows, and nothing withdraws without the user's tap.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { AccountType } from '@/interfaces/interfaces'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ isFetchingUser: false, user: { user: { userId: 'u1' } } }),
}))
jest.mock('@/hooks/useSafeBack', () => ({ useReturnTo: () => jest.fn() }))
jest.mock('@/hooks/useGateActions', () => ({ useGateActions: () => ({}) }))
jest.mock('@/hooks/useBankRegionIntent', () => ({ useBankRegionIntent: () => () => undefined }))
jest.mock('@/hooks/useBridgeProviderId', () => ({ useBridgeProviderId: () => 'bridge-eea' }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/payments/shared/components/PaymentSuccessView', () => ({
    __esModule: true,
    default: ({
        receiptStatus,
        currencyAmount,
        points,
    }: {
        receiptStatus: string
        currencyAmount?: string
        points?: number
    }) => (
        <div data-testid="receipt" data-status={receiptStatus} data-points={points}>
            {currencyAmount}
        </div>
    ),
}))
jest.mock('@/components/Global/PeanutActionDetailsCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Provider/ProviderRow', () => ({ ProviderRow: () => null }))
jest.mock('@/features/attention/AttentionSlot', () => ({ AttentionSlot: () => null }))
jest.mock('@/components/Kyc/BridgeTosStep', () => ({ BridgeTosStep: () => null }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/KycReverificationPendingModal', () => ({ KycReverificationPendingModal: () => null }))
let lastKycModalProps: { nextActions?: unknown[] } | undefined
jest.mock('@/components/Kyc/InitiateKycModal', () => ({
    InitiateKycModal: (props: { nextActions?: unknown[] }) => {
        lastKycModalProps = props
        return null
    },
}))
jest.mock('@/components/Kyc/ProvideEmailStep', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
// the drawer's own views have their own tests; this one checks what the review hands it and gets back
type DrawerProps = {
    open: boolean
    targetUsd: number
    gapUsd?: number
    funded: boolean
    place: string
    returnTo: () => string
    onShow: (method: 'bank' | 'crypto' | null, view: string) => void
    onBankSent: (inDollars: boolean) => void
}
let drawerProps: DrawerProps | undefined
jest.mock('@/features/add-money/drawer/AddMoneyDrawer', () => ({
    AddMoneyDrawer: (props: DrawerProps) => {
        drawerProps = props
        return props.open ? <div data-testid="drawer" /> : null
    },
}))

const usdc = (dollars: number) => BigInt(Math.round(dollars * 1e6))
let mockLiveUsd: number | undefined
let mockSettled = true
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        availableSpendableBalance: mockLiveUsd === undefined ? undefined : usdc(mockLiveUsd),
        isSpendableBalanceReady: mockLiveUsd !== undefined,
        isSpendableBalanceSettled: mockLiveUsd !== undefined && mockSettled,
    }),
}))

let mockFlow: Record<string, unknown>
jest.mock('@/features/withdraw/useBridgeOfframpFlow', () => ({ useBridgeOfframpFlow: () => mockFlow }))

import BridgeBankWithdrawView from '../BridgeBankWithdrawView'

const account = {
    id: 'acct-1',
    type: AccountType.US,
    identifier: '123456789',
    routingNumber: '021000021',
    details: { countryCode: 'USA' },
}
const onSubmit = jest.fn()
const setAmountUsd = jest.fn()
// $100 to a USD account with $64.10 spendable: the gate's error is set
const flow = (overrides: Record<string, unknown> = {}) => ({
    step: 'review',
    amountToWithdraw: '100',
    bankAccount: account,
    country: 'us',
    countryFromPath: undefined,
    fromSendFlow: false,
    gate: { kind: 'ready' },
    sumsubFlow: {},
    pendingModal: {},
    bankAmount: null,
    payout: { currency: 'usd', bankConvertsTo: null, enteredInBankCurrency: false },
    isRateLoading: false,
    isLoading: false,
    isSubmitReady: true,
    error: { showError: false, errorMessage: '' },
    balanceErrorMessage: en.errors.notEnoughBalanceAddFunds,
    referenceSpec: null,
    payoutNoteKey: null,
    payoutDefaultReferenceNoteKey: null,
    reference: '',
    referenceProblem: null,
    setReference: jest.fn(),
    handleCreateAndInitiateOfframp: onSubmit,
    setAmountUsd,
    // the displayed total the gate reads; the live one (useWallet) is the same unless a test splits them
    spendableBalance: usdc(64.1),
    usdSpeed: null,
    ...overrides,
})
const funded = { balanceErrorMessage: null }

const renderView = () => {
    const view = render(<BridgeBankWithdrawView />, {
        wrapper: IntlWrapper as (p: { children: ReactNode }) => JSX.Element,
    })
    return { ...view, rerender: () => view.rerender(<BridgeBankWithdrawView />) }
}
const withdrawButton = () => screen.getByRole('button', { name: 'Withdraw' })

beforeEach(() => {
    jest.clearAllMocks()
    sessionStorage.clear()
    drawerProps = undefined
    mockLiveUsd = 64.1
    mockSettled = true
    mockFlow = flow()
    window.history.replaceState({}, '', '/withdraw/us/bank?step=review&amount=100')
})

it.each([
    { payoutCompleted: false, status: 'processing' },
    { payoutCompleted: true, status: 'completed' },
])('shows a $status bank receipt with the executed amount', ({ payoutCompleted, status }) => {
    mockFlow = flow({ step: 'success', executedAmountUsd: '50', payoutCompleted })
    renderView()
    const receipt = screen.getByTestId('receipt')
    expect(receipt).toHaveAttribute('data-status', status)
    expect(receipt).toHaveTextContent('$50')
})

it('omits estimated points on a recovered receipt with no executed amount', () => {
    mockFlow = flow({
        step: 'success',
        payoutCompleted: true,
        executedAmountUsd: null,
        pointsData: { estimatedPoints: 5000 },
    })
    renderView()
    expect(screen.getByTestId('receipt')).toHaveAttribute('data-status', 'completed')
    expect(screen.getByTestId('receipt')).not.toHaveAttribute('data-points')
})

it('keeps an unknown deposit on the confirming screen', () => {
    mockFlow = flow({ step: 'success', isPaymentStatusUnknown: true, sentTxHash: '0xtx' })
    renderView()
    expect(screen.getByRole('heading', { name: en.withdraw.bank.transferProcessing })).toBeInTheDocument()
    expect(screen.queryByTestId('receipt')).not.toBeInTheDocument()
})

it('short: "Add $X" for the gap leads, "Withdraw $<balance>" follows, and the error stays', () => {
    renderView()
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Add $35.90', 'Withdraw $64.10'])
    expect(screen.getByText(en.errors.notEnoughBalanceAddFunds)).toBeInTheDocument()
})

it('"Add $X" opens the drawer for the gap, with the way back naming the account by id', () => {
    renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add $35.90' }))
    expect(screen.getByTestId('drawer')).toBeInTheDocument()
    expect(drawerProps).toMatchObject({ place: 'withdraw_bank', targetUsd: 100, gapUsd: 35.9 })
    expect(drawerProps!.returnTo()).toBe('/withdraw/us/bank?step=review&amount=100&account=acct-1')
})

// Kush on TASK-25467: a review moves money, so the tap re-quotes it in place and the user's Withdraw sends
it('"Withdraw $<balance>" refreshes the review for the balance, Withdraw ready, and withdraws nothing', () => {
    const { rerender } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw $64.10' }))
    expect(setAmountUsd).toHaveBeenCalledWith('64.10')

    // the URL commits the amount: the same review, quoted for the balance
    mockFlow = flow({ ...funded, amountToWithdraw: '64.10' })
    rerender()
    expect(screen.queryByRole('button', { name: 'Withdraw $64.10' })).not.toBeInTheDocument()
    expect(withdrawButton()).toBeEnabled()
    expect(onSubmit).not.toHaveBeenCalled()
})

// Kush on ui#4341: the offer reads the balance the gate and the submit check read, never the live one
it('"Withdraw $<balance>" offers the displayed balance the gate reads, while the live one differs mid-refetch', () => {
    mockLiveUsd = 80
    renderView()
    expect(screen.getByRole('button', { name: 'Withdraw $64.10' })).toBeInTheDocument()
})

it('"Withdraw $<balance>" never offers more than the amount asked', () => {
    // the gate still reads short from a render before the displayed total caught up
    mockFlow = flow({ spendableBalance: usdc(150) })
    renderView()
    expect(screen.getByRole('button', { name: 'Withdraw $100' })).toBeInTheDocument()
})

it('Send → Bank names the secondary "Send $<balance>"', () => {
    mockFlow = flow({ fromSendFlow: true })
    renderView()
    expect(screen.getByRole('button', { name: 'Send $64.10' })).toBeInTheDocument()
})

it('no secondary under the $1 minimum', () => {
    mockLiveUsd = 0.5
    mockFlow = flow({ spendableBalance: usdc(0.5) })
    renderView()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Add $99.50'])
})

it('a bank amount typed in EUR asks for the USD estimate plus 1%, rounded up to the cent', () => {
    mockFlow = flow({
        amountToWithdraw: '54.30',
        bankAmount: { currency: 'eur', destinationAmount: '50', quote: {}, quoteFailed: false },
        payout: { currency: 'eur', bankConvertsTo: null, rate: '0.92', amount: '50', enteredInBankCurrency: true },
    })
    mockLiveUsd = 10
    renderView()
    // 54.30 × 1.01 = 54.843 → $54.85, less $10
    fireEvent.click(screen.getByRole('button', { name: 'Add $44.85' }))
    expect(drawerProps).toMatchObject({ targetUsd: 54.85, gapUsd: 44.85 })
})

it('once funded, the drawer closes and Withdraw turns on without withdrawing', () => {
    const { rerender } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add $35.90' }))
    act(() => drawerProps!.onShow('crypto', 'address'))

    mockLiveUsd = 120
    mockFlow = flow(funded)
    rerender()
    expect(screen.queryByTestId('drawer')).not.toBeInTheDocument()
    expect(withdrawButton()).toBeEnabled()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.WITHDRAW_BANK_ADD_MONEY_CAME_BACK_FUNDED, {
        in_drawer: true,
        method: 'crypto',
    })
})

it('a balance mid-refetch never reads as funded', () => {
    const { rerender } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add $35.90' }))
    mockLiveUsd = 120
    mockSettled = false
    rerender()
    expect(screen.getByTestId('drawer')).toBeInTheDocument()
    expect(drawerProps!.funded).toBe(false)
})

it('"I\'ve sent the transfer": the note and a waiting Withdraw replace the error and "Add $X" until it lands', () => {
    const { rerender } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add $35.90' }))
    act(() => drawerProps!.onBankSent(true))

    expect(screen.queryByTestId('drawer')).not.toBeInTheDocument()
    expect(screen.getByTestId('withdraw-bank-add-money-bank-sent')).toHaveTextContent('$35.90 transfer')
    expect(screen.queryByText(en.errors.notEnoughBalanceAddFunds)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add $35.90' })).not.toBeInTheDocument()
    expect(withdrawButton()).toBeDisabled()

    // another way reopens the drawer on this step
    fireEvent.click(screen.getByText('Add money another way'))
    expect(screen.getByTestId('drawer')).toBeInTheDocument()

    mockLiveUsd = 120
    mockFlow = flow(funded)
    rerender()
    expect(withdrawButton()).toBeEnabled()
    expect(screen.queryByTestId('withdraw-bank-add-money-bank-sent')).not.toBeInTheDocument()
})

it('forwards flow.nextActions to InitiateKycModal so Bridge withdrawal gates can offer hosted selfie', () => {
    const actions = [
        { key: 'sumsub:proof_of_address', kind: 'sumsub', levelKey: 'proof_of_address' },
        { key: 'bridge:hosted-selfie', kind: 'bridge-hosted-selfie' },
    ]
    mockFlow = { ...flow(funded), nextActions: actions }
    renderView()
    expect(lastKycModalProps?.nextActions).toEqual(actions)
})
