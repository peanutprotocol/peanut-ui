import { renderHook } from '@testing-library/react'
import { useInvitesGraphRendering } from '../useInvitesGraphRendering'
import { DEFAULT_EXTERNAL_NODES_CONFIG, DEFAULT_VISIBILITY_CONFIG, type GraphDisplaySettings } from '../types'

const activityFilter = { activityDays: 30, enabled: false, hideInactive: false }
const settings: GraphDisplaySettings = {
    showUsernames: false,
    selectedUserId: null,
    isMinimal: true,
    mode: 'user',
    activityFilter,
    visibilityConfig: DEFAULT_VISIBILITY_CONFIG,
    externalNodesConfig: DEFAULT_EXTERNAL_NODES_CONFIG,
    p2pActiveNodes: new Set(),
    inviterNodes: new Set(),
    hiddenStatuses: new Set(),
}

// a canvas that records the circle radius and whether an outline was stroked
function draw(node: Record<string, unknown>) {
    const { result } = renderHook(() =>
        useInvitesGraphRendering({ ...settings, displaySettingsRef: { current: settings } })
    )
    const drawn = { radius: 0, outlined: false }
    const ctx = {
        beginPath: () => {},
        fill: () => {},
        arc: (_x: number, _y: number, r: number) => (drawn.radius = r),
        stroke: () => (drawn.outlined = true),
    } as unknown as CanvasRenderingContext2D
    result.current.nodeCanvasObject({ x: 0, y: 0, hasAppAccess: true, ...node }, ctx, 1)
    return drawn
}

describe('user-mode node drawing', () => {
    it('keeps every node at 12 with no outline by default', () => {
        expect(draw({ id: 'a' })).toEqual({ radius: 12, outlined: false })
    })

    it('takes a radius and an outline from the node', () => {
        expect(draw({ id: 'a', radius: 16, outlined: true })).toEqual({ radius: 16, outlined: true })
        expect(draw({ id: 'b', radius: 5 })).toEqual({ radius: 5, outlined: false })
    })
})
