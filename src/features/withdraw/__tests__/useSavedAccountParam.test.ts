import { renderHook } from '@testing-library/react'
import { useSavedAccountParam } from '../useSavedAccountParam'

const WALLET = { id: 'w1', type: 'peanut-wallet', identifier: '0xwallet' }
const CBU = { id: 'acct-1', type: 'manteca', identifier: '0000003100010000000001' }
let mockAuth: { isUserConfirmed: boolean; user: { accounts: unknown[] } | null }
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))

const params = (account: string | null) => ({ get: () => account })

describe('useSavedAccountParam', () => {
    it('is unknown (undefined) while only the profile saved on the device is up: it holds no bank accounts', () => {
        mockAuth = { isUserConfirmed: false, user: { accounts: [WALLET] } }
        expect(renderHook(() => useSavedAccountParam(params('acct-1'))).result.current).toBeUndefined()
    })

    it('names the account once /users/me answered', () => {
        mockAuth = { isUserConfirmed: true, user: { accounts: [WALLET, CBU] } }
        expect(renderHook(() => useSavedAccountParam(params('acct-1'))).result.current).toEqual(CBU)
    })

    it('is null for an id the live profile does not hold, and with no id at all', () => {
        mockAuth = { isUserConfirmed: true, user: { accounts: [WALLET] } }
        expect(renderHook(() => useSavedAccountParam(params('acct-1'))).result.current).toBeNull()
        mockAuth = { isUserConfirmed: false, user: { accounts: [WALLET] } }
        expect(renderHook(() => useSavedAccountParam(params(null))).result.current).toBeNull()
    })
})
