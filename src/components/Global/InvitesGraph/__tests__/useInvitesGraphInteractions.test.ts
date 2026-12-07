import { act, renderHook } from '@testing-library/react'
import { useInvitesGraphInteractions } from '../useInvitesGraphInteractions'
import type { GraphNode } from '../types'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))

const sam: GraphNode = { id: 'inv-sam', username: 'sam', hasAppAccess: true, kycRegions: null }

function clickIn(minimal: { onUserNodeClick?: (node: GraphNode) => void }) {
    const { result } = renderHook(() =>
        useInvitesGraphInteractions({
            isMinimal: true,
            ...minimal,
            graphRef: { current: null },
            filteredGraphData: null,
            rawGraphData: null,
            filteredExternalNodes: [],
            externalNodesConfig: {} as never,
            setActivityFilter: jest.fn(),
            setForceConfig: jest.fn(),
            setVisibilityConfig: jest.fn(),
            setExternalNodesConfig: jest.fn(),
        })
    )
    act(() => result.current.handleNodeClick(sam))
}

beforeEach(() => mockPush.mockReset())

describe('minimal graph tap', () => {
    it("opens the user's profile by default", () => {
        clickIn({})
        expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('sam'))
    })

    it('hands the node to onNodeClick instead, and opens no profile', () => {
        const tapped: GraphNode[] = []
        clickIn({ onUserNodeClick: (node) => tapped.push(node) })
        expect(tapped).toEqual([sam])
        expect(mockPush).not.toHaveBeenCalled()
    })
})
