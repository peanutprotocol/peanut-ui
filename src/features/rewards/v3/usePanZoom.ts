'use client'

import {
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type DragEvent,
    type MouseEvent,
    type PointerEvent,
} from 'react'

export const ZOOM_MIN = 1
export const ZOOM_MAX = 3

/** the layer's css transform: `translate(x, y) scale(scale)` about its centre */
export type Zoom = { scale: number; x: number; y: number }
type Size = { width: number; height: number }
type Point = { x: number; y: number }

const REST: Zoom = { scale: 1, x: 0, y: 0 }
// a drag shorter than this is still a tap on what is under the finger
const TAP_SLOP_PX = 4
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** the scale inside its limits, and the pan held so the layer always covers the viewport (no pan at 1x) */
export function clampZoom({ scale, x, y }: Zoom, { width, height }: Size): Zoom {
    const s = clamp(scale, ZOOM_MIN, ZOOM_MAX)
    const maxX = ((s - 1) * width) / 2
    const maxY = ((s - 1) * height) / 2
    // `|| 0`: at 1x the limits are 0 and -0, and the pan must read plain 0
    return { scale: s, x: clamp(x, -maxX, maxX) || 0, y: clamp(y, -maxY, maxY) || 0 }
}

/**
 * zooms by `factor` and keeps what is under `point` (from the viewport's centre) in its place, or moves it to `to`
 * when the fingers moved there
 */
export function zoomAbout(zoom: Zoom, factor: number, point: Point, size: Size, to: Point = point): Zoom {
    const scale = clamp(zoom.scale * factor, ZOOM_MIN, ZOOM_MAX)
    const k = scale / zoom.scale
    return clampZoom({ scale, x: to.x - (point.x - zoom.x) * k, y: to.y - (point.y - zoom.y) * k }, size)
}

/**
 * pinch to zoom and drag to pan a layer inside a clipped viewport, 1x to 3x. the trackpad pinch and ctrl + wheel
 * zoom on desktop. at 1x a one-finger drag and a plain wheel stay with the page, so the viewport never traps
 * the scroll. no library: react-force-graph's zoom is for its canvas, and this layer is plain DOM.
 * spread `viewport` on the clipping element and `layerStyle` on the element inside it
 */
export function usePanZoom() {
    const [el, setEl] = useState<HTMLElement | null>(null)
    const [zoom, setZoom] = useState(REST)
    // handlers read the live value: several pointer moves can come between two renders
    const live = useRef(REST)
    const pointers = useRef(new Map<number, Point>())
    const dragged = useRef(0)

    const set = (next: Zoom) => {
        live.current = next
        setZoom(next)
    }
    const fromCentre = (rect: DOMRect, p: Point): Point => ({
        x: p.x - rect.left - rect.width / 2,
        y: p.y - rect.top - rect.height / 2,
    })

    useEffect(() => {
        if (!el) return
        // react's onWheel is passive, and a zoom must stop the page from scrolling or zooming with it
        const onWheel = (e: WheelEvent) => {
            // the trackpad pinch arrives as ctrl + wheel. a plain wheel zooms only once zoomed in
            if (!e.ctrlKey && !e.metaKey && live.current.scale === ZOOM_MIN) return
            e.preventDefault()
            const rect = el.getBoundingClientRect()
            set(
                zoomAbout(
                    live.current,
                    Math.exp(-e.deltaY * 0.01),
                    fromCentre(rect, { x: e.clientX, y: e.clientY }),
                    rect
                )
            )
        }
        // the browser reads touch-action once, when a gesture starts: this decides every move, so a second finger
        // or a zoom that comes mid-gesture still keeps the page from scrolling away with it
        const onTouchMove = (e: TouchEvent) => {
            if (e.cancelable && (e.touches.length > 1 || live.current.scale > ZOOM_MIN)) e.preventDefault()
        }
        el.addEventListener('wheel', onWheel, { passive: false })
        el.addEventListener('touchmove', onTouchMove, { passive: false })
        return () => {
            el.removeEventListener('wheel', onWheel)
            el.removeEventListener('touchmove', onTouchMove)
        }
    }, [el])

    const onPointerDown = (e: PointerEvent) => {
        if (pointers.current.size === 0) dragged.current = 0
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    const onPointerMove = (e: PointerEvent) => {
        const before = pointers.current.get(e.pointerId)
        if (!before || !el) return
        const now = { x: e.clientX, y: e.clientY }
        const rect = el.getBoundingClientRect()
        if (pointers.current.size === 1) {
            if (live.current.scale > ZOOM_MIN) {
                dragged.current += Math.abs(now.x - before.x) + Math.abs(now.y - before.y)
                set(
                    clampZoom(
                        { ...live.current, x: live.current.x + now.x - before.x, y: live.current.y + now.y - before.y },
                        rect
                    )
                )
            }
        } else if (pointers.current.size === 2) {
            const other = [...pointers.current].find(([id]) => id !== e.pointerId)![1]
            const spread = (p: Point) => Math.hypot(p.x - other.x, p.y - other.y)
            if (spread(before) > 0) {
                dragged.current = Infinity
                const middle = (p: Point) => fromCentre(rect, { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 })
                set(zoomAbout(live.current, spread(now) / spread(before), middle(before), rect, middle(now)))
            }
        }
        pointers.current.set(e.pointerId, now)
    }
    const onPointerEnd = (e: PointerEvent) => {
        pointers.current.delete(e.pointerId)
    }
    // the click that ends a pan or a pinch is not a tap on the friend under it
    const onClickCapture = (e: MouseEvent) => {
        if (dragged.current > TAP_SLOP_PX) {
            e.stopPropagation()
            e.preventDefault()
        }
        dragged.current = 0
    }

    return {
        viewport: {
            ref: setEl,
            onPointerDown,
            onPointerMove,
            onPointerUp: onPointerEnd,
            onPointerCancel: onPointerEnd,
            onPointerLeave: onPointerEnd,
            onClickCapture,
            // a mouse drag that starts on an avatar would drag the image: the browser then cancels the
            // pointer and the pan stops after one move
            onDragStart: (e: DragEvent) => e.preventDefault(),
            // a one-finger drag at 1x scrolls the page; onTouchMove keeps every other gesture for the layer
            style: { touchAction: 'pan-y' } satisfies CSSProperties,
        },
        layerStyle: {
            transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`,
        } satisfies CSSProperties,
        zoom,
    }
}
