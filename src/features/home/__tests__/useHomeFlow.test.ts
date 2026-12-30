/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { BALANCE_DECREASE, SEND_MONEY } from '@/constants/query.consts'
import { useHomeFlow } from '../useHomeFlow'

const mockFetchUser = jest.fn()
const mockResetClaimBankFlow = jest.fn()
const mockDisconnect = jest.fn()

let mockUser: any = null
let mockIsFetchingUser = false
let mockWagmiConnected = false
let mockSettled = true

jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        totalBalance: 123n,
        isFetchingSpendableBalance: false,
        isSpendableBalanceSettled: mockSettled,
    }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockUser, isFetchingUser: mockIsFetchingUser, fetchUser: mockFetchUser }),
}))
jest.mock('@/hooks/useActivationStatus', () => ({
    useActivationStatus: () => ({ isActivated: true, onboarding: { step: 'completed' }, isOnboardingComplete: true }),
}))
jest.mock('@/context/ClaimBankFlowContext', () => ({
    useClaimBankFlow: () => ({ resetFlow: mockResetClaimBankFlow }),
}))
jest.mock('@/hooks/useCardInfo', () => ({
    useCardInfo: jest.fn(() => ({})),
}))
jest.mock('wagmi', () => ({
    useAccount: () => ({ isConnected: mockWagmiConnected }),
    useDisconnect: () => ({ disconnect: mockDisconnect }),
}))
jest.mock('../useBalanceVisibility', () => ({
    useBalanceVisibility: () => ({ isBalanceHidden: false, toggleBalanceVisibility: jest.fn() }),
}))

const userWith = (u: object) => ({ user: { userId: 'u1', username: 'kush', ...u } })

const renderFlow = (client = new QueryClient()) =>
    renderHook(useHomeFlow, {
        wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children),
    })

describe('useHomeFlow', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockUser = null
        mockIsFetchingUser = false
        mockWagmiConnected = false
        mockSettled = true
    })

    it('waits for both wallet reads and any pending debit before allowing balance motion', async () => {
        const client = new QueryClient()
        mockSettled = false
        const { result, rerender } = renderFlow(client)
        expect(result.current.isBalanceSettled).toBe(false)
        mockSettled = true
        rerender()
        expect(result.current.isBalanceSettled).toBe(true)

        let finish!: () => void
        const pending = new Promise<void>((resolve) => {
            finish = resolve
        })
        const spend = client.getMutationCache().build(client, {
            mutationKey: [BALANCE_DECREASE, SEND_MONEY],
            mutationFn: () => pending,
        })
        const sent = spend.execute(undefined)
        await waitFor(() => expect(result.current.isBalanceSettled).toBe(false))
        expect(result.current.totalBalance).toBe(123n)
        expect(result.current.isFetchingSpendableBalance).toBe(false)
        await act(async () => {
            finish()
            await sent
        })
        await waitFor(() => expect(result.current.isBalanceSettled).toBe(true))
    })

    it('gates the page on first user fetch only', () => {
        mockIsFetchingUser = true
        const { result } = renderFlow()
        expect(result.current.isPageLoading).toBe(true)
    })

    it('does not gate when the username is already known', () => {
        mockIsFetchingUser = true
        mockUser = userWith({})
        const { result } = renderFlow()
        expect(result.current.isPageLoading).toBe(false)
    })

    it('re-fetches the user and resets money flows on mount', () => {
        renderFlow()
        expect(mockFetchUser).toHaveBeenCalledTimes(1)
        expect(mockResetClaimBankFlow).toHaveBeenCalled()
    })

    it('disconnects an external wallet on home', () => {
        mockWagmiConnected = true
        renderFlow()
        expect(mockDisconnect).toHaveBeenCalled()
    })

    it('leaves the external wallet alone when not connected', () => {
        renderFlow()
        expect(mockDisconnect).not.toHaveBeenCalled()
    })

    it('hands down the username, never the display name', () => {
        mockUser = userWith({ showFullName: true, fullName: 'Kushagra S' })
        const flow = renderFlow().result.current
        expect(flow.username).toBe('kush')
        expect(flow).not.toHaveProperty('avatarName')
    })

    it('carries no avatar any more — home wears a menu button (TASK-22142)', () => {
        mockUser = userWith({ avatarKey: 'basic.frog' })
        expect(renderFlow().result.current).not.toHaveProperty('avatarKey')
    })

    it('reports identity verification from the backend status only', () => {
        mockUser = { ...userWith({}), identityVerification: { status: 'verified' } }
        expect(renderFlow().result.current.isIdentityVerified).toBe(true)
        mockUser = { ...userWith({}), identityVerification: { status: 'processing' } }
        expect(renderFlow().result.current.isIdentityVerified).toBe(false)
    })
})
