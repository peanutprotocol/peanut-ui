import { act, renderHook } from '@testing-library/react'
import type { PointerEvent } from 'react'
import { clampZoom, usePanZoom, zoomAbout, ZOOM_MAX, ZOOM_MIN } from '../usePanZoom'

const SIZE = { width: 300, height: 200 }
const REST = { scale: 1, x: 0, y: 0 }

describe('clampZoom', () => {
    it('keeps the scale between 1x and 3x', () => {
        expect(clampZoom({ ...REST, scale: 0.2 }, SIZE).scale).toBe(ZOOM_MIN)
        expect(clampZoom({ ...REST, scale: 9 }, SIZE).scale).toBe(ZOOM_MAX)
        expect(clampZoom({ ...REST, scale: 2 }, SIZE).scale).toBe(2)
    })

    it('allows no pan at 1x, so the page keeps the drag', () => {
        expect(clampZoom({ scale: 1, x: 40, y: -40 }, SIZE)).toEqual(REST)
    })

    it('stops the pan where the layer would leave the viewport', () => {
        // at 2x the layer is 600 by 400: 150 and 100 spare on each side
        expect(clampZoom({ scale: 2, x: 999, y: -999 }, SIZE)).toEqual({ scale: 2, x: 150, y: -100 })
        expect(clampZoom({ scale: 2, x: -20, y: 30 }, SIZE)).toEqual({ scale: 2, x: -20, y: 30 })
    })
})

describe('zoomAbout', () => {
    it('keeps the point under the fingers in its place', () => {
        const point = { x: 60, y: -40 }
        const zoomed = zoomAbout(REST, 2, point, SIZE)
        expect(zoomed.scale).toBe(2)
        // the layer point that was under the fingers: (point - pan) / scale, before and after
        const under = (z: typeof REST) => ({ x: (point.x - z.x) / z.scale, y: (point.y - z.y) / z.scale })
        expect(under(zoomed)).toEqual(under(REST))
    })

    it('does not pass 3x on a wide pinch, nor 1x on a pinch in, and comes back to rest', () => {
        const max = zoomAbout(REST, 10, { x: 100, y: 50 }, SIZE)
        expect(max.scale).toBe(ZOOM_MAX)
        expect(zoomAbout(max, 0.01, { x: -120, y: 80 }, SIZE)).toEqual(REST)
    })

    it('a pinch at the centre adds no pan', () => {
        expect(zoomAbout(REST, 1.5, { x: 0, y: 0 }, SIZE)).toEqual({ scale: 1.5, x: 0, y: 0 })
    })
})

// TASK-25842
describe('usePanZoom', () => {
    const viewport = () => {
        const el = document.createElement('div')
        el.getBoundingClientRect = () => ({ left: 0, top: 0, ...SIZE }) as DOMRect
        const { result } = renderHook(() => usePanZoom())
        act(() => result.current.viewport.ref(el))
        const at = (pointerId: number, clientX: number, clientY: number) =>
            ({ pointerId, clientX, clientY }) as PointerEvent
        const down = (...p: [number, number, number]) => act(() => result.current.viewport.onPointerDown(at(...p)))
        const move = (...p: [number, number, number]) => act(() => result.current.viewport.onPointerMove(at(...p)))
        /** whether the page may still scroll with this touch move */
        const scrolls = (fingers: number) =>
            el.dispatchEvent(
                Object.assign(new Event('touchmove', { cancelable: true }), { touches: Array(fingers).fill({}) })
            )
        return { result, down, move, scrolls }
    }

    it('a pinch keeps what is under each finger there, also while the fingers move', () => {
        const { result, down, move } = viewport()
        down(1, 100, 100)
        down(2, 200, 100)
        // one finger stays, the other moves away: the midpoint moves with it
        move(2, 250, 100)
        const { scale, x } = result.current.zoom
        expect(scale).toBe(1.5)
        // the viewport's centre is x = 150. the layer point under a finger: (finger - centre - pan) / scale
        const under = (finger: number) => (finger - SIZE.width / 2 - x) / scale
        expect(under(100)).toBeCloseTo(-50)
        expect(under(250)).toBeCloseTo(50)
    })

    it('leaves a one-finger drag at 1x to the page, and keeps a pinch and a zoomed-in drag from scrolling it', () => {
        const { result, down, move, scrolls } = viewport()
        expect(scrolls(1)).toBe(true)
        expect(scrolls(2)).toBe(false)
        down(1, 100, 100)
        down(2, 200, 100)
        move(2, 250, 100)
        expect(scrolls(1)).toBe(false)
        // the browser reads it once per gesture, so it never changes
        expect(result.current.viewport.style.touchAction).toBe('pan-y')
    })
})
