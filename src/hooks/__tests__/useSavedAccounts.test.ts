import { renderHook } from '@testing-library/react'
import useSavedAccounts from '@/hooks/useSavedAccounts'
import { AccountType } from '@/interfaces/interfaces'

const mockUseAuth = jest.fn()
// /users/me answered in this session unless a test says otherwise
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ isUserConfirmed: true, isUserLive: true, ...mockUseAuth() }),
}))

const readyAccounts = (result: { current: ReturnType<typeof useSavedAccounts> }) => {
    if (result.current.status !== 'ready') throw new Error(`saved accounts are ${result.current.status}`)
    return result.current.accounts
}

const acct = (type: AccountType, identifier: string) => ({ type, identifier, id: identifier })

beforeEach(() => mockUseAuth.mockReset())

describe('useSavedAccounts', () => {
    it('returns [] when there is no user', () => {
        mockUseAuth.mockReturnValue({ user: undefined })
        const { result } = renderHook(() => useSavedAccounts())
        expect(readyAccounts(result)).toEqual([])
    })

    it('includes Manteca (AR CBU/CVU, BR PIX) accounts alongside Bridge bank types', () => {
        // Regression: Manteca accounts (projected by the backend as type
        // 'manteca') were dropped, so AR/BR users saw an empty saved-accounts
        // list and had to re-enter their bank account every time.
        mockUseAuth.mockReturnValue({
            user: {
                accounts: [
                    acct(AccountType.PEANUT_WALLET, '0xabc'),
                    acct(AccountType.EVM_ADDRESS, '0xdef'),
                    acct(AccountType.IBAN, 'DE00'),
                    acct(AccountType.MANTECA, '0070075730004135153296'),
                ],
            },
        })
        const { result } = renderHook(() => useSavedAccounts())
        expect(readyAccounts(result).map((a) => a.type)).toEqual([AccountType.IBAN, AccountType.MANTECA])
    })

    it('drops an account the API switched off as not owned by the current provider customer, so it can be added again', () => {
        mockUseAuth.mockReturnValue({
            user: {
                accounts: [
                    { ...acct(AccountType.IBAN, 'DE00'), deactivationReason: 'not_owned_by_current_bridge_customer' },
                    { ...acct(AccountType.IBAN, 'DE11'), deactivationReason: null },
                ],
            },
        })
        const { result } = renderHook(() => useSavedAccounts())
        expect(readyAccounts(result).map((a) => a.identifier)).toEqual(['DE11'])
    })

    it('drops an account the API deleted at the provider to replace it, when the re-create failed', () => {
        // peanut-api-ts#1832: the old account is gone at the provider, so the
        // only fix is to add it again
        mockUseAuth.mockReturnValue({
            user: {
                accounts: [
                    { ...acct(AccountType.US, '111'), deactivationReason: 'bridge_account_replacement_pending' },
                    { ...acct(AccountType.US, '222'), deactivationReason: 'some_other_reason' },
                ],
            },
        })
        const { result } = renderHook(() => useSavedAccounts())
        expect(readyAccounts(result).map((a) => a.identifier)).toEqual(['222'])
    })

    it('drops an account support removed at the provider, so it can be added again', () => {
        mockUseAuth.mockReturnValue({
            user: {
                accounts: [
                    { ...acct(AccountType.GB, '12345678'), deactivationReason: 'removed_by_support' },
                    { ...acct(AccountType.GB, '87654321') },
                ],
            },
        })
        const { result } = renderHook(() => useSavedAccounts())
        expect(readyAccounts(result).map((a) => a.identifier)).toEqual(['87654321'])
    })

    it('excludes wallets and other non-bank account types', () => {
        mockUseAuth.mockReturnValue({
            user: { accounts: [acct(AccountType.PEANUT_WALLET, '0xabc'), acct(AccountType.EVM_ADDRESS, '0xdef')] },
        })
        const { result } = renderHook(() => useSavedAccounts())
        expect(readyAccounts(result)).toEqual([])
    })

    describe('the profile saved on the device holds only the wallet row', () => {
        const restored = { accounts: [acct(AccountType.PEANUT_WALLET, '0xabc')] }

        it('is loading, not empty, until /users/me answers', () => {
            mockUseAuth.mockReturnValue({ user: restored, isUserConfirmed: false, isUserLive: false })
            expect(renderHook(() => useSavedAccounts()).result.current).toEqual({ status: 'loading' })
        })

        it('is failed, not empty, when /users/me failed', () => {
            mockUseAuth.mockReturnValue({ user: restored, isUserConfirmed: true, isUserLive: false })
            expect(renderHook(() => useSavedAccounts()).result.current).toEqual({ status: 'failed' })
        })
    })
})
