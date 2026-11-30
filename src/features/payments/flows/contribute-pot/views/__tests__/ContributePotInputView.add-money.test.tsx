/**
 * TASK-25467: a short balance on a pot adds the gap in place. The drawer comes back to this pot with
 * the amount in the URL, and once the live balance covers it the pot's Send turns on, unsent. What the
 * action list does with the answer is in RequestPotActionList.balance-readiness.test.tsx.
 */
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
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
// the list's own behavior has its own test; this one checks what the view hands it
type ListProps = {
    balance: { isInsufficientBalance: boolean; hasSufficientBalance: boolean }
    addMoney: { gapUsd?: number; openAddMoney: () => void; bankSent?: { usd: number | null } }
    onPayWithPeanut: () => void
}
let listProps: ListProps | undefined
jest.mock('../../components/RequestPotActionList', () => ({
    RequestPotActionList: (props: ListProps) => {
        listProps = props
        return <button onClick={props.addMoney.openAddMoney}>add</button>
    },
}))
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
jest.mock('../../useContributePotFlow', () => ({ useContributePotFlow: () => mockFlow }))

import { ContributePotInputView } from '../ContributePotInputView'

const flow = (overrides: Record<string, unknown>) => ({
    amount: '10',
    lastSuggestedAmount: '',
    setLastSuggestedAmount: jest.fn(),
    request: { uuid: 'pot-1' },
    recipient: { username: 'ana', userId: 'ana' },
    error: { showError: false, errorMessage: '' },
    formattedBalance: '3.20',
    balanceFillAmount: 3.2,
    liveSpendableUsd: 3.2,
    isSpendableBalanceSettled: true,
    canProceed: true,
    hasSufficientBalance: false,
    isInsufficientBalance: true,
    isBalancePending: false,
    isLoggedIn: true,
    isLoading: false,
    totalAmount: 30,
    totalCollected: 0,
    remainingAmount: 30,
    contributors: [],
    sliderDefaults: { percentage: 0, suggestedAmount: 0 },
    setAmount: jest.fn(),
    executeContribution: jest.fn(),
    setCurrentView: jest.fn(),
    ...overrides,
})
const funded = { liveSpendableUsd: 13.2, hasSufficientBalance: true, isInsufficientBalance: false }

const renderView = () => {
    const view = render(<ContributePotInputView />, {
        wrapper: IntlWrapper as (p: { children: ReactNode }) => JSX.Element,
    })
    return { ...view, rerender: () => view.rerender(<ContributePotInputView />) }
}

beforeEach(() => {
    jest.clearAllMocks()
    sessionStorage.clear()
    drawerProps = undefined
    listProps = undefined
    window.history.replaceState({}, '', '/pay-request?id=pot-1&amount=10')
})

it('a short balance hands the list the gap; the drawer opens on this pot with a way back to it, amount kept', () => {
    mockFlow = flow({})
    renderView()
    expect(listProps!.addMoney.gapUsd).toBe(6.8)
    expect(listProps!.balance).toMatchObject({ isInsufficientBalance: true, hasSufficientBalance: false })
    expect(screen.getByText('Not enough balance to fulfill this request with Peanut')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'add' }))
    expect(screen.getByTestId('drawer')).toBeInTheDocument()
    expect(drawerProps).toMatchObject({ targetUsd: 10, gapUsd: 6.8 })
    expect(drawerProps!.returnTo()).toBe('/pay-request?id=pot-1&amount=10')
})

it('once funded, closes the drawer and hands the list a funded balance, without paying', () => {
    mockFlow = flow({})
    const { rerender } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'add' }))
    act(() => drawerProps!.onShow('crypto', 'address'))

    mockFlow = flow(funded)
    rerender()
    expect(screen.queryByTestId('drawer')).not.toBeInTheDocument()
    expect(listProps!.balance).toMatchObject({ isInsufficientBalance: false, hasSufficientBalance: true })
    expect(mockFlow.executeContribution).not.toHaveBeenCalled()
    expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.POT_ADD_MONEY_CAME_BACK_FUNDED, {
        in_drawer: true,
        method: 'crypto',
    })
})

it('"I\'ve sent the transfer": the low-balance error gives way to the note the list shows', () => {
    mockFlow = flow({})
    renderView()
    fireEvent.click(screen.getByRole('button', { name: 'add' }))
    act(() => drawerProps!.onBankSent(true))
    expect(screen.queryByTestId('drawer')).not.toBeInTheDocument()
    expect(listProps!.addMoney.bankSent).toEqual({ usd: 6.8 })
    expect(screen.queryByText('Not enough balance to fulfill this request with Peanut')).not.toBeInTheDocument()
})

it('a cached balance never reads as funded while the live one is unread', () => {
    mockFlow = flow({})
    const { rerender } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'add' }))
    mockFlow = flow({ balanceFillAmount: 100, liveSpendableUsd: undefined })
    rerender()
    expect(screen.getByTestId('drawer')).toBeInTheDocument()
    expect(mockCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.POT_ADD_MONEY_CAME_BACK_FUNDED, expect.anything())
})
