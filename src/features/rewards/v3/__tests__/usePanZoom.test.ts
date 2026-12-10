import { clampZoom, zoomAbout, ZOOM_MAX, ZOOM_MIN } from '../usePanZoom'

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
