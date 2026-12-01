import { act, render, renderHook, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import ExplorerStatePanel from '../ExplorerStatePanel'
import NetworkCanvas from '../NetworkCanvas'
import { reciprocityIndex } from '../selectors'
import type { ExplorerNode, ExplorerRelationship } from '../types'
import { useReducedMotion } from '../useReducedMotion'

let mockForceGraphProps: Record<string, unknown> | null = null
const mockCenterAt = jest.fn()
const mockZoom = jest.fn()

jest.mock(
    'next/dynamic',
    () => () =>
        function MockForceGraph(props: Record<string, unknown>) {
            const React = jest.requireActual<typeof import('react')>('react')
            mockForceGraphProps = props
            React.useEffect(() => {
                const assignRef = props.ref as ((instance: unknown) => void) | undefined
                assignRef?.({ centerAt: mockCenterAt, zoom: mockZoom })
                return () => assignRef?.(null)
                // The real graph owns ref lifetime; this test double intentionally mounts once.
                // eslint-disable-next-line react-hooks/exhaustive-deps
            }, [])
            return <canvas />
        }
)

function mockMatchMedia(matches: boolean) {
    window.matchMedia = jest.fn(
        () =>
            ({
                matches,
                media: '(prefers-reduced-motion: reduce)',
                onchange: null,
                addEventListener: jest.fn(),
                removeEventListener: jest.fn(),
                addListener: jest.fn(),
                removeListener: jest.fn(),
                dispatchEvent: jest.fn(),
            }) as MediaQueryList
    )
}

describe('payment explorer reduced motion', () => {
    beforeEach(() => {
        mockForceGraphProps = null
        mockCenterAt.mockReset()
        mockZoom.mockReset()
        mockMatchMedia(true)
    })

    it('reads the operating-system reduced-motion preference', () => {
        const { result } = renderHook(() => useReducedMotion())
        expect(result.current).toBe(true)
    })

    it('stops animated graph settling when reduced motion is requested', () => {
        render(
            <NetworkCanvas
                nodes={[]}
                allRelationships={[]}
                reciprocity={new Map()}
                relationships={[]}
                selected={null}
                focusNodeId={null}
                onSelectNode={jest.fn()}
                onSelectRelationship={jest.fn()}
            />
        )
        expect(mockForceGraphProps?.warmupTicks).toBe(20)
        expect(mockForceGraphProps?.cooldownTicks).toBe(0)
    })

    it('disables the loading spinner animation under reduced motion', () => {
        const { container } = renderWithIntl(<ExplorerStatePanel title="Loading" detail="Live data" busy />)
        expect(container.querySelector('.animate-spin')).toHaveClass('motion-reduce:animate-none')
    })

    it('re-aims the focus camera once the layout settles, not at the first tick', async () => {
        const focusedNode: ExplorerNode = {
            id: 'focus-node',
            username: 'focused-user',
            hasAppAccess: true,
            directPoints: 0,
            transitivePoints: 0,
            totalPoints: 1,
            createdAt: null,
            lastActiveAt: null,
            kycRegions: null,
        }
        const { container } = render(
            <NetworkCanvas
                nodes={[focusedNode]}
                allRelationships={[]}
                reciprocity={new Map()}
                relationships={[]}
                selected={null}
                focusNodeId={focusedNode.id}
                onSelectNode={jest.fn()}
                onSelectRelationship={jest.fn()}
            />
        )

        await waitFor(() => expect(mockForceGraphProps?.onEngineTick).toEqual(expect.any(Function)))
        const graphData = mockForceGraphProps?.graphData as { nodes: Array<{ x?: number; y?: number }> }
        graphData.nodes[0].x = 42
        graphData.nodes[0].y = -17
        act(() => {
            ;(mockForceGraphProps?.onEngineTick as () => void)()
        })

        // Provisional: aimed for early feedback, but the simulation is still moving
        // the node, so this must NOT be reported as the final camera.
        await waitFor(() => expect(mockCenterAt).toHaveBeenCalledWith(42, -17, 0))
        expect(container.querySelector('[data-focus-camera-applied="true"]')).not.toBeInTheDocument()

        // Further ticks must not fight the in-flight transition.
        act(() => {
            ;(mockForceGraphProps?.onEngineTick as () => void)()
        })
        expect(mockCenterAt).toHaveBeenCalledTimes(1)

        // The node drifts to its final position before the engine stops.
        graphData.nodes[0].x = 100
        graphData.nodes[0].y = 200
        act(() => {
            ;(mockForceGraphProps?.onEngineStop as () => void)()
        })

        await waitFor(() => expect(mockCenterAt).toHaveBeenCalledWith(100, 200, 0))
        expect(mockZoom).toHaveBeenLastCalledWith(3.2, 0)
        expect(container.querySelector('[data-focus-camera-applied="true"]')).toBeInTheDocument()

        // Settled aims latch — no further camera work.
        act(() => {
            ;(mockForceGraphProps?.onEngineStop as () => void)()
        })
        expect(mockCenterAt).toHaveBeenCalledTimes(2)
    })

    it('resets dense link visibility to overview when a filter response replaces the projection', () => {
        const nodes = Array.from(
            { length: 1000 },
            (_, index): ExplorerNode => ({
                id: `node-${index}`,
                username: `node-${index}`,
                hasAppAccess: true,
                directPoints: 0,
                transitivePoints: 0,
                totalPoints: 1,
                createdAt: null,
                lastActiveAt: null,
                kycRegions: null,
            })
        )
        const relationships = (prefix: string) =>
            Array.from(
                { length: 400 },
                (_, index): ExplorerRelationship => ({
                    id: `${prefix}-${index}`,
                    source: 'node-0',
                    target: 'node-1',
                    type: 'SEND_LINK',
                    count: index + 1,
                    totalUsd: index + 1,
                    bidirectional: false,
                })
            )
        const first = relationships('first')
        const { rerender } = render(
            <NetworkCanvas
                nodes={nodes}
                allRelationships={first}
                reciprocity={new Map()}
                relationships={first}
                selected={null}
                focusNodeId={null}
                onSelectNode={jest.fn()}
                onSelectRelationship={jest.fn()}
            />
        )
        const visible = () =>
            mockForceGraphProps?.linkVisibility as (link: { canonicalRelationshipId: string }) => boolean
        expect(visible()({ canonicalRelationshipId: 'first-0' })).toBe(false)
        act(() => {
            ;(mockForceGraphProps?.onZoom as (zoom: { k: number }) => void)({ k: 5 })
        })
        expect(visible()({ canonicalRelationshipId: 'first-0' })).toBe(true)

        const second = relationships('second')
        rerender(
            <NetworkCanvas
                nodes={nodes}
                allRelationships={second}
                reciprocity={new Map()}
                relationships={second}
                selected={null}
                focusNodeId={null}
                onSelectNode={jest.fn()}
                onSelectRelationship={jest.fn()}
            />
        )
        expect(visible()({ canonicalRelationshipId: 'second-0' })).toBe(false)
    })
})

describe('payment explorer graph stability', () => {
    beforeEach(() => {
        mockForceGraphProps = null
        mockMatchMedia(false)
    })

    it('keeps graphData and zoom detail across a filter-only change', () => {
        const nodes: ExplorerNode[] = Array.from({ length: 1000 }, (_, index) => ({
            id: `node-${index}`,
            username: `user${index}`,
            hasAppAccess: true,
            directPoints: 0,
            transitivePoints: 0,
            totalPoints: index,
            createdAt: null,
            lastActiveAt: null,
            kycRegions: null,
        }))
        const all: ExplorerRelationship[] = Array.from({ length: 400 }, (_, index) => ({
            id: `edge-${index}`,
            source: 'node-0',
            target: 'node-1',
            type: 'SEND_LINK',
            count: index + 1,
            totalUsd: index + 1,
            bidirectional: false,
        }))
        const props = {
            nodes,
            allRelationships: all,
            reciprocity: reciprocityIndex(all),
            selected: null,
            focusNodeId: null,
            onSelectNode: jest.fn(),
            onSelectRelationship: jest.fn(),
        }
        const { rerender } = render(<NetworkCanvas {...props} relationships={all} />)
        const graphData = mockForceGraphProps?.graphData
        const visible = () =>
            mockForceGraphProps?.linkVisibility as (link: { canonicalRelationshipId: string }) => boolean
        act(() => {
            ;(mockForceGraphProps?.onZoom as (zoom: { k: number }) => void)({ k: 5 })
        })
        expect(visible()({ canonicalRelationshipId: 'edge-0' })).toBe(true)

        // Narrowing the filter must not rebuild graphData: force-graph re-runs its
        // synchronous warmup on every graphData identity change.
        rerender(<NetworkCanvas {...props} relationships={all.slice(0, 200)} />)
        expect(mockForceGraphProps?.graphData).toBe(graphData)
        expect(visible()({ canonicalRelationshipId: 'edge-0' })).toBe(true)
        expect(visible()({ canonicalRelationshipId: 'edge-300' })).toBe(false)
    })
})
