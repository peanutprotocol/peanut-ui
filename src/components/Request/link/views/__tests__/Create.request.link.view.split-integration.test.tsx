/**
 * CreateRequestLinkView with the real hook and the real AmountInput: the split
 * count, the amount field and the url state agree through every edit
 * (TASK-25900). Only the wallet, the session and the network are mocked.
 */
import { IntlWrapper } from '@/test-utils/intl'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'

jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/PeanutActionCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Request/useRequestBack', () => ({ useRequestBack: () => jest.fn() }))
jest.mock('@/hooks/useGetDeviceType', () => ({
    DeviceType: { IOS: 'ios', ANDROID: 'android', WEB: 'web' },
    useDeviceType: () => ({ deviceType: 'ios' }),
}))
jest.mock('@/hooks/useExchangeRate', () => ({ useExchangeRate: () => ({ exchangeRate: 0 }) }))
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
jest.mock('@/services/requests', () => ({ requestsApi: {} }))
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
const count = () => screen.getByTestId('request-split-people')
const pick = async (name: string) => {
    fireEvent.click(count())
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }))
    })
}

it('keeps the count and the amount in step through typing, picking and a refused paste', async () => {
    const Url = withNuqsTestingAdapter({ searchParams: '?bill=30&people=2', hasMemory: true })
    render(
        <Url>
            <IntlWrapper>
                <CreateRequestLinkView />
            </IntlWrapper>
        </Url>
    )
    expect(field()).toHaveValue('15')
    expect(count()).toHaveTextContent('2 people')

    fireEvent.change(field(), { target: { value: '12' } })
    expect(field()).toHaveValue('12')
    expect(count()).toHaveTextContent('Choose')

    await pick('3 people')
    expect(field()).toHaveValue('20')
    expect(count()).toHaveTextContent('3 people')

    // euros in a dollar field: the field refuses them and empties
    fireEvent.change(field(), { target: { value: '€12' } })
    expect(field()).toHaveValue('')
    expect(count()).toHaveTextContent('Choose')

    await pick('2 people')
    expect(field()).toHaveValue('15')
    expect(count()).toHaveTextContent('2 people')
})
