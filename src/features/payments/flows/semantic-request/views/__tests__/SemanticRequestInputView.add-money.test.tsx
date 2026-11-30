import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { IntlWrapper } from '@/test-utils/intl'

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ isFetchingUser: false, user: { user: { userId: 'u1' } } }),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/AmountInput', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/User/UserCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/SupportCTA', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/payments/shared/components/PaymentMethodActionList', () => ({
    PaymentMethodActionList: () => null,
}))
jest.mock('@/features/payments/shared/components/SendWithPeanutCta', () => ({
    __esModule: true,
    default: ({ disabled, onClick }: { disabled?: boolean; onClick?: () => void }) => (
        <button disabled={disabled} onClick={onClick}>
            pay
        </button>
    ),
}))
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
// the drawer's own views have their own tests; this one checks what the request hands it and gets back
type DrawerProps = {
    open: boolean
    targetUsd: number
    gapUsd?: number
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

let mockFlow: Record<string, unknown>
jest.mock('../../useSemanticRequestFlow', () => ({ useSemanticRequestFlow: () => mockFlow }))

import { SemanticRequestInputView } from '../SemanticRequestInputView'

const ADDRESS = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'
const flow = (overrides: Record<string, unknown>) => ({
    amount: '50',
    recipient: { recipientType: 'ADDRESS', identifier: ADDRESS, resolvedAddress: ADDRESS, person: null },
    parsedUrl: null,
    charge: null,
    chargeIdFromUrl: undefined,
    isAmountFromUrl: false,
    error: { showError: false, errorMessage: '' },
    formattedBalance: '10',
    balanceFillAmount: 10,
    liveSpendableUsd: 10,
    isSpendableBalanceSettled: true,
    canProceed: true,
    hasSufficientBalance: false,
    isInsufficientBalance: true,
    isLoggedIn: true,
    isLoading: false,
    setAmount: jest.fn(),
    handlePayment: jest.fn(),
    setCurrentView: jest.fn(),
    ...overrides,
})
const funded = { balanceFillAmount: 60, liveSpendableUsd: 60, hasSufficientBalance: true, isInsufficientBalance: false }

const renderView = () => {
    const view = render(<SemanticRequestInputView />, {
        wrapper: IntlWrapper as (p: { children: ReactNode }) => JSX.Element,
    })
    return { ...view, rerender: () => view.rerender(<SemanticRequestInputView />) }
}

beforeEach(() => {
    jest.clearAllMocks()
    sessionStorage.clear()
    drawerProps = undefined
    window.history.replaceState({}, '', `/${ADDRESS}?amount=50`)
})

it('a short balance keeps the error and offers "Add $X"; the drawer comes back to this request', () => {
    mockFlow = flow({})
    renderView()
    expect(screen.getByText('Not enough balance to fulfill this payment with Peanut')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'pay' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add $40' }))
    expect(screen.getByTestId('drawer')).toBeInTheDocument()
    expect(drawerProps).toMatchObject({ targetUsd: 50, gapUsd: 40 })
    expect(drawerProps!.returnTo()).toBe(`/${ADDRESS}?amount=50`)
    expect(mockFlow.handlePayment).not.toHaveBeenCalled()
})

it('an open-amount request comes back with its charge and the amount the requestee typed', () => {
    window.history.replaceState({}, '', '/pay-request?chargeId=c1')
    mockFlow = flow({ chargeIdFromUrl: 'c1', amount: '12.5' })
    renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add $2.50' }))
    expect(drawerProps!.returnTo()).toBe('/pay-request?chargeId=c1&amount=12.5')
})

it('an amount in the path stays in the path', () => {
    window.history.replaceState({}, '', `/${ADDRESS}/50/usdc`)
    mockFlow = flow({ isAmountFromUrl: true })
    renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add $40' }))
    expect(drawerProps!.returnTo()).toBe(`/${ADDRESS}/50/usdc`)
})

it('once funded, closes the drawer and turns Pay on without paying', () => {
    mockFlow = flow({})
    const { rerender } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add $40' }))
    act(() => drawerProps!.onShow('crypto', 'address'))

    mockFlow = flow(funded)
    rerender()
    expect(screen.queryByTestId('drawer')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'pay' })).toBeEnabled()
    expect(mockFlow.handlePayment).not.toHaveBeenCalled()
    expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.REQUEST_PAY_ADD_MONEY_CAME_BACK_FUNDED, {
        in_drawer: true,
        method: 'crypto',
    })
})

it('"I\'ve sent the transfer": the note and a waiting Pay replace the error and "Add $X" until it lands', () => {
    mockFlow = flow({})
    const { rerender } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add $40' }))
    act(() => drawerProps!.onBankSent(true))
    expect(screen.queryByTestId('drawer')).not.toBeInTheDocument()
    expect(screen.getByTestId('request-pay-add-money-bank-sent')).toHaveTextContent('$40 transfer')
    expect(screen.queryByText('Not enough balance to fulfill this payment with Peanut')).not.toBeInTheDocument()
    expect(screen.queryByTestId('request-pay-add-money')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'pay' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Add money another way' }))
    expect(screen.getByTestId('drawer')).toBeInTheDocument()

    mockFlow = flow(funded)
    rerender()
    expect(screen.queryByTestId('request-pay-add-money-bank-sent')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'pay' })).toBeEnabled()
})

it('a signed-out visitor gets no "Add $X"', () => {
    mockFlow = flow({ isLoggedIn: false, isInsufficientBalance: false })
    renderView()
    expect(screen.queryByTestId('request-pay-add-money')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'pay' })).toBeEnabled()
})
