/**
 * Which activation milestones the watcher hands to the AppsFlyer service, from
 * the account (/users/me) and the server attention facts. Whether one is sent
 * at all (marker, once, gate) is the service's job: appsflyer.test.ts.
 */
import { render } from '@testing-library/react'
import { AppsFlyerMilestones } from '../AppsFlyerMilestones'

const mockLogMilestone = jest.fn()
let mockUser: unknown = null
let mockServer: unknown = undefined

jest.mock('@/services/appsflyer', () => ({
    logMilestone: (...args: unknown[]) => mockLogMilestone(...args),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('@/features/attention/serverAttention', () => ({ useServerAttention: () => mockServer }))

const account = ({ verified = false, activated = false } = {}) => ({
    user: { userId: 'u1', isActivated: activated },
    identityVerification: { status: verified ? 'verified' : 'not_started' },
})
const facts = (firstDepositReceived: boolean | null | undefined) => ({ facts: { firstDepositReceived } })

beforeEach(() => {
    mockLogMilestone.mockClear()
    mockUser = null
    mockServer = undefined
})

describe('AppsFlyerMilestones', () => {
    it('sends nothing without an account', () => {
        mockServer = facts(true)
        render(<AppsFlyerMilestones />)

        expect(mockLogMilestone.mock.calls).toEqual([])
    })

    it.each([
        [true, [['account_ready', 'u1']]],
        [false, []],
        [null, []],
        [undefined, []],
    ])('first deposit fact %p sends %p', (firstDepositReceived, expected) => {
        mockUser = account()
        mockServer = facts(firstDepositReceived)
        render(<AppsFlyerMilestones />)

        expect(mockLogMilestone.mock.calls).toEqual(expected)
    })

    it('sends nothing for the deposit while the attention read failed', () => {
        mockUser = account()
        render(<AppsFlyerMilestones />)

        expect(mockLogMilestone.mock.calls).toEqual([])
    })

    it('sends verified and first spend from the account', () => {
        mockUser = account({ verified: true, activated: true })
        mockServer = facts(true)
        render(<AppsFlyerMilestones />)

        expect(mockLogMilestone.mock.calls).toEqual([
            ['identity_verified', 'u1'],
            ['account_ready', 'u1'],
            ['account_activated', 'u1'],
        ])
    })

    it('sends a milestone when it turns true later in the session', () => {
        mockUser = account()
        mockServer = facts(false)
        const { rerender } = render(<AppsFlyerMilestones />)
        expect(mockLogMilestone.mock.calls).toEqual([])

        mockUser = account({ verified: true })
        rerender(<AppsFlyerMilestones />)

        expect(mockLogMilestone.mock.calls).toEqual([['identity_verified', 'u1']])
    })
})
