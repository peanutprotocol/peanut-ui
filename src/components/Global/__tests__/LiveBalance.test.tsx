import { act, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import { useWallet } from '@/hooks/wallet/useWallet'
import { BalanceSection } from '@/features/home/views/BalanceSection'
import { HomeMotionProvider } from '../AppShell/HomeMotionProvider'
import { SocketQueryRefresh } from '../SocketQueryRefresh'

// Drive the real socket listener, both balance queries and the number on Home.
const mockHandlers = new Map<string, (data: unknown) => void>()
const mockSocket = {
    on: (event: string, handler: (data: unknown) => void) => mockHandlers.set(event, handler),
    off: (event: string) => mockHandlers.delete(event),
    connect: jest.fn(),
    resume: jest.fn(),
    disconnect: jest.fn(),
}
const mockRead = jest.fn()
const mockCard = jest.fn()
const mockAddress = '0x1111111111111111111111111111111111111111'
jest.mock('@/services/websocket', () => ({ getWebSocketInstance: () => mockSocket }))
jest.mock('@/app/actions/clients', () => ({ peanutPublicClient: { readContract: () => mockRead() } }))
jest.mock('@/services/rain', () => ({ rainApi: { getOverview: () => mockCard() } }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'test', username: 'alice' },
            accounts: [{ type: 'peanut-wallet', identifier: mockAddress }],
        },
    }),
}))
jest.mock('@/hooks/useZeroDev', () => ({ useZeroDev: () => ({ address: mockAddress, isKernelClientReady: true }) }))
jest.mock('@/hooks/wallet/useSendMoney', () => ({ useSendMoney: () => ({}) }))
jest.mock('@/hooks/wallet/useSpendBundle', () => ({ useSpendBundle: () => ({}) }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
jest.mock('@/utils/demo-balance', () => ({ useDemoBalanceUnits: () => undefined }))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@/i18n/app/useAppTranslations', () => ({ useAppTranslations: () => (key: string) => key }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({ useDepositAccountsEnabled: () => true }))

function HomeBalance() {
    const wallet = useWallet()
    return (
        <BalanceSection
            balance={wallet.totalBalance}
            isFetching={wallet.isFetchingSpendableBalance}
            isStale={wallet.isSpendableBalanceStale}
            isSettled={wallet.isSpendableBalanceSettled}
            isHidden={false}
            onToggleVisibility={() => {}}
        />
    )
}

const card = (spendingPower: number) => ({ status: { hasApplication: true }, balance: { spendingPower } })
const advance = (ms = 20) =>
    act(async () => {
        await jest.advanceTimersByTimeAsync(ms)
    })

async function openHome() {
    jest.useFakeTimers()
    mockRead.mockResolvedValue(100_750_000n)
    mockCard.mockResolvedValue(card(300))
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } })
    const { container } = render(
        <QueryClientProvider client={client}>
            <SocketQueryRefresh />
            <HomeMotionProvider>
                <HomeBalance />
            </HomeMotionProvider>
        </QueryClientProvider>,
        { wrapper: withNuqsTestingAdapter({ searchParams: '' }) }
    )
    await advance()
    const amount = () => container.querySelector('[aria-live="polite"]')
    expect(amount()).toHaveTextContent('103.75')
    return amount
}

afterEach(() => {
    localStorage.clear()
    jest.useRealTimers()
})

it('keeps the visible total stable when the same money moves from card to wallet and the card is slow', async () => {
    const amount = await openHome()
    let finish!: (value: ReturnType<typeof card>) => void
    mockCard.mockReturnValueOnce(
        new Promise((resolve) => {
            finish = resolve
        })
    )
    mockRead.mockResolvedValue(102_750_000n)
    act(() => mockHandlers.get('rain_card_balance_changed')!({}))
    await advance()
    expect(amount()).toHaveTextContent('103.75')
    finish(card(100))
    await advance()
    expect(amount()).toHaveTextContent('103.75')
})

it('displays a deposit that posts after its notification and a later card charge without a reload', async () => {
    const amount = await openHome()
    act(() =>
        mockHandlers.get('history_entry')!({
            uuid: 'deposit',
            status: 'PAYMENT_PROCESSED',
            extraData: { kind: 'ONRAMP' },
        })
    )
    await advance()
    expect(amount()).toHaveTextContent('103.75')
    mockRead.mockResolvedValue(125_750_000n)
    await advance(1900)
    expect(amount()).toHaveTextContent('128.75')
    mockCard.mockResolvedValue(card(50))
    act(() => mockHandlers.get('rain_card_balance_changed')!({}))
    await advance()
    expect(amount()).toHaveTextContent('126.25')
})
