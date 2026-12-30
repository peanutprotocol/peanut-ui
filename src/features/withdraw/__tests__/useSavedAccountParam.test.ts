import { renderHook } from '@testing-library/react'
import { useSavedAccountParam } from '../useSavedAccountParam'

const WALLET = { id: 'w1', type: 'peanut-wallet', identifier: '0xwallet' }
const CBU = { id: 'acct-1', type: 'manteca', identifier: '0000003100010000000001' }
let mockAuth: { isUserConfirmed: boolean; isUserLive: boolean; user: { accounts: unknown[] } | null }
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))

const params = (account: string | null) => ({ get: () => account })
const read = (account: string | null) => renderHook(() => useSavedAccountParam(params(account))).result.current

describe('useSavedAccountParam', () => {
    it('is loading while only the profile saved on the device is up: it holds no bank accounts', () => {
        mockAuth = { isUserConfirmed: false, isUserLive: false, user: { accounts: [WALLET] } }
        expect(read('acct-1')).toEqual({ status: 'loading' })
    })

    it('is failed, not "no account", when /users/me failed', () => {
        mockAuth = { isUserConfirmed: true, isUserLive: false, user: { accounts: [WALLET] } }
        expect(read('acct-1')).toEqual({ status: 'failed' })
    })

    it('names the account once /users/me answered', () => {
        mockAuth = { isUserConfirmed: true, isUserLive: true, user: { accounts: [WALLET, CBU] } }
        expect(read('acct-1')).toEqual({ status: 'ready', account: CBU })
    })

    it('names none for an id the live profile does not hold, and for no id at all', () => {
        mockAuth = { isUserConfirmed: true, isUserLive: true, user: { accounts: [WALLET] } }
        expect(read('acct-1')).toEqual({ status: 'ready', account: null })
        mockAuth = { isUserConfirmed: false, isUserLive: false, user: { accounts: [WALLET] } }
        expect(read(null)).toEqual({ status: 'ready', account: null })
    })
})
