import { renderHook } from '@testing-library/react'
import { useReferralOfferForMe } from '../useReferralOfferForMe'

let mockLiveForEveryone = false
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    useReferralOfferLive: () => mockLiveForEveryone,
}))
let mockUser: { referralV3OfferLive?: boolean } | null | undefined
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockUser }) }))

const offered = () => renderHook(() => useReferralOfferForMe()).result.current

describe('useReferralOfferForMe', () => {
    beforeEach(() => {
        mockLiveForEveryone = false
        mockUser = undefined
    })

    it('live for everyone: offered, whatever the profile says', () => {
        mockLiveForEveryone = true
        expect(offered()).toBe(true)
        mockUser = { referralV3OfferLive: false }
        expect(offered()).toBe(true)
    })

    it('team phase: offered only to a listed user', () => {
        mockUser = { referralV3OfferLive: true }
        expect(offered()).toBe(true)
        mockUser = { referralV3OfferLive: false }
        expect(offered()).toBe(false)
    })

    it('fails closed: no profile yet, a failed read or an older api without the field is no offer', () => {
        mockUser = undefined
        expect(offered()).toBe(false)
        mockUser = null
        expect(offered()).toBe(false)
        mockUser = {}
        expect(offered()).toBe(false)
    })
})
