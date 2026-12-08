/**
 * @jest-environment jsdom
 */
import { renderHook, act } from '@testing-library/react'
import { useRewardsFlow } from '../useRewardsFlow'

const mockCapture = jest.fn()

let mockUser: any = { user: { userId: 'u1', username: 'kush' } }
let mockQueries: Record<string, any> = {}
let mockQueryInputs: Array<{ queryKey: [string, ...unknown[]]; enabled?: boolean }> = []

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockUser }),
}))
jest.mock('@tanstack/react-query', () => ({
    useQuery: (input: { queryKey: [string, ...unknown[]]; enabled?: boolean }) => {
        mockQueryInputs.push(input)
        return mockQueries[input.queryKey[0]] ?? { data: undefined, isPending: false, isError: false, error: null }
    },
}))
jest.mock('@/services/invites', () => ({ invitesApi: { getInvites: jest.fn() } }))
jest.mock('@/services/points', () => ({
    pointsApi: { getUserInvitesGraph: jest.fn(), getCashStatus: jest.fn() },
}))
jest.mock('posthog-js', () => ({ capture: (...args: unknown[]) => mockCapture(...args) }))
jest.mock('framer-motion', () => ({
    useInView: () => true,
}))

describe('useRewardsFlow', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockUser = { user: { userId: 'u1', username: 'kush' } }
        mockQueries = {}
        mockQueryInputs = []
    })

    it('captures the page view without duplicating the existing user request', () => {
        renderHook(() => useRewardsFlow())
        expect(mockCapture).toHaveBeenCalledWith('points_page_viewed')
    })

    it('exposes query state and the username verbatim', () => {
        mockQueries.invites = { data: { invitees: [] }, isPending: false, isError: false, error: null }
        const { result } = renderHook(() => useRewardsFlow())
        expect(result.current.invites).toEqual({ invitees: [] })
        expect(result.current.username).toBe('kush')
        expect(result.current.inviteesInView).toBe(true)
    })

    it('defers the graph for a truly single-node user', () => {
        mockQueries.invites = { data: { invitees: [] }, isPending: false, isError: false, error: null }
        renderHook(() => useRewardsFlow())
        expect(mockQueryInputs.find((input) => input.queryKey[0] === 'myInviteGraph')?.enabled).toBe(false)
    })

    it('preserves the graph for a user who only has an upstream inviter', () => {
        mockUser = { user: { userId: 'u1', username: 'kush' }, invitedBy: 'satoshi' }
        mockQueries.invites = { data: { invitees: [] }, isPending: false, isError: false, error: null }
        renderHook(() => useRewardsFlow())
        expect(mockQueryInputs.find((input) => input.queryKey[0] === 'myInviteGraph')?.enabled).toBe(true)
    })

    it('toggles the invite modal', () => {
        const { result } = renderHook(() => useRewardsFlow())
        expect(result.current.isInviteModalOpen).toBe(false)
        act(() => result.current.setIsInviteModalOpen(true))
        expect(result.current.isInviteModalOpen).toBe(true)
    })
})
