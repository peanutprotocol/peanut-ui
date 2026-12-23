import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { ModalsProvider, useModalsContext } from '@/context/ModalsContext'
import { encodeRecoveryKey } from '@/utils/walletRescue.utils'
import { decodeFunctionData, erc20Abi, type Hex } from 'viem'
import RecoverWalletPage from '../page'

let mockKey: string | null
const mockCreateKernelClient = jest.fn()
const mockReadContract = jest.fn()
jest.mock('next/navigation', () => ({ useSearchParams: () => ({ get: () => mockKey }) }))
jest.mock('@/context/kernelClient.context', () => ({
    createKernelClientForChain: (...args: unknown[]) => mockCreateKernelClient(...args),
}))
jest.mock('@/app/actions/clients', () => ({
    PUBLIC_CLIENTS_BY_CHAIN: new Proxy(
        {},
        { get: () => ({ client: { readContract: (...args: unknown[]) => mockReadContract(...args) }, chain: {} }) }
    ),
}))
jest.mock('@/app/actions/ens', () => ({ resolveEns: jest.fn() }))
jest.mock('@/hooks/usePrimaryNameServer', () => ({ usePrimaryNameServer: () => ({ primaryName: undefined }) }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
// jsdom has no canvas. Keep the real mascot container and exercise support
// even when its animation cannot load.
jest.mock('lottie-web/build/player/lottie_light', () => ({
    __esModule: true,
    default: {
        loadAnimation: () => {
            throw new Error('animation unavailable')
        },
    },
}))
jest.mock('@/components/Global/SupportDrawer', () => ({
    __esModule: true,
    default: function MockSupportDrawer() {
        const { isSupportModalOpen, supportPrefilledMessage } = useModalsContext()
        return isSupportModalOpen ? (
            <div role="dialog" aria-label="Support">
                <textarea aria-label="Message" defaultValue={supportPrefilledMessage} />
            </div>
        ) : null
    },
}))

function openRecoveryPage(key: string | null) {
    mockKey = key
    return render(
        <IntlWrapper>
            <ModalsProvider>
                <RecoverWalletPage />
            </ModalsProvider>
        </IntlWrapper>
    )
}

// Synthetic fixtures — not real wallets.
const WALLET = '0x1111111111111111111111111111111111111111'
const LINK_DESTINATION = '0x2222222222222222222222222222222222222222'
const TYPED_DESTINATION = '0x3333333333333333333333333333333333333333'
const BALANCE = 12_340_000n
const RECOVERY_KEY = { pubX: '0x1', pubY: '0x2', credId: 'dGVzdA', address: WALLET } as const

function linkWithDestination(to: string) {
    return Buffer.from(JSON.stringify({ ...RECOVERY_KEY, to })).toString('base64url')
}

function mockFundedWallet() {
    const sendUserOperation = jest.fn().mockResolvedValue('0xop')
    mockReadContract.mockResolvedValue(BALANCE)
    mockCreateKernelClient.mockResolvedValue({
        account: { address: WALLET, encodeCalls: async (calls: unknown) => calls },
        sendUserOperation,
        waitForUserOperationReceipt: async () => ({
            receipt: { status: 'success', logs: [], transactionHash: '0xtx' },
        }),
    })
    return sendUserOperation
}

beforeEach(() => {
    mockCreateKernelClient.mockReset()
    mockReadContract.mockReset()
})

it.each([null, 'invalid-secret-fixture'])('offers support without initializing a wallet for key %s', async (key) => {
    const { container } = openRecoveryPage(key)
    const error = await screen.findByText(/this recovery link is invalid or has expired/i)
    const heading = screen.getByRole('heading', { name: 'Recovery link unavailable' })
    const card = heading.closest('.border')
    expect(card).toContainElement(error)
    const mascot = container.querySelector<HTMLElement>('[data-mascot-pose="sad"]')
    expect(mascot).toHaveAttribute('aria-hidden', 'true')
    expect(card).not.toContainElement(mascot)
    expect(mascot?.compareDocumentPosition(error)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(mockCreateKernelClient).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
    expect(await screen.findByRole('dialog', { name: 'Support' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('')
})

it('offers the same support action when wallet initialization fails', async () => {
    const key = encodeRecoveryKey(RECOVERY_KEY)
    mockCreateKernelClient.mockRejectedValueOnce(new Error('synthetic initialization failure'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => {})
    try {
        openRecoveryPage(key)
        expect(await screen.findByText(/we could not load this wallet for recovery/i)).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: 'Wallet recovery unavailable' })).toBeInTheDocument()
        expect(mockCreateKernelClient).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole('button', { name: 'Recover funds' })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(await screen.findByRole('dialog', { name: 'Support' })).toBeInTheDocument()
        expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('')
    } finally {
        log.mockRestore()
    }
})

it.each([LINK_DESTINATION, 'not-an-address'])(
    'opens a link that carries the destination %s with an empty address field',
    async (to) => {
        mockFundedWallet()
        openRecoveryPage(linkWithDestination(to))

        const recoverButton = await screen.findByRole('button', { name: 'Recover funds' })
        expect(screen.getByPlaceholderText('Address to receive the funds')).toHaveValue('')
        expect(recoverButton).toBeDisabled()
    }
)

it('sends the whole balance to the address the user typed, not to the one in the link', async () => {
    const sendUserOperation = mockFundedWallet()
    openRecoveryPage(linkWithDestination(LINK_DESTINATION))

    const recoverButton = await screen.findByRole('button', { name: 'Recover funds' })
    fireEvent.change(screen.getByPlaceholderText('Address to receive the funds'), {
        target: { value: TYPED_DESTINATION },
    })
    await waitFor(() => expect(recoverButton).toBeEnabled(), { timeout: 3000 })
    fireEvent.click(recoverButton)

    expect(await screen.findByText(/sent to/i)).toBeInTheDocument()
    expect(sendUserOperation).toHaveBeenCalledTimes(1)
    const calls: { data: Hex }[] = sendUserOperation.mock.calls[0][0].callData
    expect(calls).toHaveLength(1)
    expect(decodeFunctionData({ abi: erc20Abi, data: calls[0].data })).toEqual({
        functionName: 'transfer',
        args: [TYPED_DESTINATION, BALANCE],
    })
})
