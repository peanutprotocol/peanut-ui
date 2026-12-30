/**
 * CreateRequestLinkView with the real hook and the real AmountInput: the slider,
 * the amount field, the line below and the url state agree through every edit
 * (TASK-25900). Only the wallet, the session and the network are mocked, and the
 * currency sheet is a button.
 */
import { IntlWrapper } from '@/test-utils/intl'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'

jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/PeanutActionCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Request/useRequestBack', () => ({
    useRequestBack: () => jest.fn(),
    useRequestOrigin: () => '/home',
}))
jest.mock('@/hooks/useGetDeviceType', () => ({
    DeviceType: { IOS: 'ios', ANDROID: 'android', WEB: 'web' },
    useDeviceType: () => ({ deviceType: 'ios' }),
}))
let mockExchangeRate = 0
jest.mock('@/hooks/useExchangeRate', () => ({ useExchangeRate: () => ({ exchangeRate: mockExchangeRate }) }))
jest.mock('../RequestCurrencyPicker', () => ({
    RequestCurrencyPicker: ({ onChange }: { onChange: (currency: string) => void }) => (
        <button type="button" onClick={() => onChange('COP')}>
            pick COP
        </button>
    ),
}))
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ success: jest.fn(), error: jest.fn() }) }))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ address: '0xrecipient', isConnected: true }) }))
jest.mock('@/hooks/useNotifications', () => ({ offerPushPrompt: jest.fn() }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { username: 'tester' }, accounts: [] } }),
}))
jest.mock('@/context/tokenSelector.context', () => ({
    tokenSelectorContext: jest
        .requireActual('react')
        .createContext({ setSelectedChainID: jest.fn(), setSelectedTokenAddress: jest.fn() }),
}))
jest.mock('@/context/loadingStates.context', () => ({
    loadingStateContext: jest.requireActual('react').createContext({ setLoadingState: jest.fn() }),
}))
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }))
const mockCreate = jest.fn()
jest.mock('@/services/requests', () => ({ requestsApi: { create: (body: unknown) => mockCreate(body) } }))
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xusdc',
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
    PEANUT_WALLET_TOKEN_SYMBOL: 'USDC',
}))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({ useDepositAccountsEnabled: () => false }))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    useDepositAccounts: () => ({ accounts: {}, gates: {} }),
}))

import { CreateRequestLinkView } from '../Create.request.link.view'

const field = () => screen.getByTestId('amount-input') as HTMLInputElement
const slider = () => screen.getByRole('slider', { name: 'Split between' })
const line = () => screen.getByTestId('request-split').textContent
const type = (value: string) => fireEvent.change(field(), { target: { value } })
const press = (key: string) => fireEvent.keyDown(slider(), { key })
/** field, slider position, what the thumb says, line */
const state = () => [
    field().value,
    Math.round(Number(slider().getAttribute('aria-valuenow'))),
    slider().getAttribute('aria-valuetext'),
    line(),
]

const renderView = (searchParams: string) => {
    const Url = withNuqsTestingAdapter({ searchParams, hasMemory: true })
    render(
        <Url>
            <IntlWrapper>
                <CreateRequestLinkView />
            </IntlWrapper>
        </Url>
    )
}

beforeEach(() => {
    mockExchangeRate = 0
    mockCreate.mockReset()
})

it('opens at 2 people with a mark at each stop', () => {
    renderView('?bill=30')
    expect(state()).toEqual(['15', 50, '2 people', '$30 bill, $15 each'])
    expect(document.querySelectorAll('[data-slot="slider-stop"]')).toHaveLength(4)
})

it('the arrow keys go from stop to stop, and the ends are nothing and the whole bill', () => {
    renderView('?bill=30')
    press('ArrowRight')
    expect(state()).toEqual(['20', 67, '3 people', '$30 bill, $10 each'])
    press('ArrowRight')
    expect(state()).toEqual(['22.50', 75, '4 people', '$30 bill, $7.50 each'])
    press('ArrowRight')
    expect(state()).toEqual(['24', 80, '5 people', '$30 bill, $6 each'])
    press('ArrowRight')
    expect(state()).toEqual(['30', 100, '$30', '$30 of the $30 bill'])
    press('ArrowLeft')
    expect(state()[2]).toBe('5 people')
    press('Home')
    expect(state()).toEqual(['0', 0, '$0', '$0 of the $30 bill'])
})

it('a stop gives the exact shares of a bill that does not divide', () => {
    renderView('?bill=10.01')
    expect(state()).toEqual(['5', 50, '2 people', '$10.01 bill, $5 each'])
    press('ArrowRight')
    expect(state()).toEqual(['6.66', 67, '3 people', '$10.01 bill, $3.33 each'])
})

it('a typed amount moves the slider, from any position', () => {
    renderView('?bill=30')
    type('12')
    expect(state()).toEqual(['12', 40, '$12', '$12 of the $30 bill'])
    type('21')
    expect(state()).toEqual(['21', 70, '$21', '$21 of the $30 bill'])
    // a group of 10
    type('27')
    expect(state()).toEqual(['27', 90, '$27', '$27 of the $30 bill'])
    type('20')
    expect(state()[2]).toBe('3 people')
    type('45')
    expect(state()).toEqual(['45', 100, '$45', '$45 of the $30 bill'])
    press('ArrowLeft')
    expect(state()[2]).toBe('5 people')
})

it('a paste the field refuses names no group', () => {
    renderView('?bill=30')
    type('€12')
    expect(state()).toEqual(['', 0, '$0', '$0 of the $30 bill'])
    press('ArrowRight')
    expect(state()[2]).toBe('2 people')
})

it('locks the field and the slider while the request is being created', async () => {
    mockCreate.mockReturnValue(new Promise(() => {}))
    renderView('?bill=30')
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Create request' }))
    })
    expect(field()).toBeDisabled()
    expect(slider()).toHaveAttribute('data-disabled')
    press('ArrowRight')
    expect(field()).toHaveValue('15')
})

it('a request that is no split has no slider', () => {
    renderView('?amount=30')
    expect(field()).toHaveValue('30')
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
})

// TASK-25632: the field kept "12,34" in pesos and the create sent it, which the API refuses
it('a dollar amount switched to COP shows and sends whole pesos', async () => {
    mockExchangeRate = 4000
    mockCreate.mockReturnValue(new Promise(() => {}))
    renderView('?amount=12.34')
    fireEvent.click(screen.getByRole('button', { name: 'pick COP' }))
    expect(field()).toHaveValue('13')
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Create request' }))
    })
    expect(mockCreate.mock.calls[0][0].requestedAmount).toEqual({ amount: '13', currency: 'COP' })
})

// each key sends the field's own text plus one character, as a phone does; the field keeps the focus
it.each([
    ['50000,50', '50000', '50.000'],
    ['50000.50', '50000', '50.000'],
    ['50.000', '50000', '50.000'],
])('pesos typed as "%s" create a request for %s', async (keys, amount, shown) => {
    mockExchangeRate = 4000
    mockCreate.mockReturnValue(new Promise(() => {}))
    renderView('?currency=COP')
    for (const key of keys) type(field().value + key)
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Create request' }))
    })
    expect(mockCreate.mock.calls[0][0].requestedAmount).toEqual({ amount, currency: 'COP' })
    expect(field()).toHaveValue(shown)
})

it.each([
    ['?amount=12.34&currency=COP', '13'],
    // under a cent over 1500: the cut to 2 decimals must not come before the rounding
    ['?amount=1500.001&currency=COP', '1.501'],
    ['?amount=1500.001&currency=EUR', '1500'],
    // a peso amount is usually in the thousands, and the dot groups them
    ['?amount=50000.5&currency=COP', '50.001'],
    ['?amount=1500', '1500'],
])('a link with %s fills the field with %s', (search, shown) => {
    mockExchangeRate = 4000
    renderView(search)
    expect(field()).toHaveValue(shown)
})
