import { footprintCoversActionable } from '../helperFootprint'

const FOOTPRINT = { top: 480, right: 363, bottom: 580, left: 31 }

const place = (el: HTMLElement, rect: { top: number; left: number; width: number; height: number }) => {
    el.getBoundingClientRect = () =>
        ({
            ...rect,
            x: rect.left,
            y: rect.top,
            right: rect.left + rect.width,
            bottom: rect.top + rect.height,
            toJSON: () => ({}),
        }) as DOMRect
    return el
}

describe('footprintCoversActionable', () => {
    afterEach(() => {
        document.body.innerHTML = ''
    })

    it('finds a row button under the footprint (the Verify identity chevron on Home)', () => {
        document.body.append(place(document.createElement('button'), { top: 500, left: 0, width: 375, height: 75 }))
        expect(footprintCoversActionable(FOOTPRINT)).toBe(true)
    })

    it('finds an input under the footprint (postcode on the address step)', () => {
        document.body.append(place(document.createElement('input'), { top: 420, left: 194, width: 157, height: 64 }))
        expect(footprintCoversActionable(FOOTPRINT)).toBe(true)
    })

    it('ignores plain text, controls outside the footprint, hidden sr-only inputs and the helper itself', () => {
        document.body.append(place(document.createElement('p'), { top: 500, left: 0, width: 375, height: 40 }))
        document.body.append(place(document.createElement('button'), { top: 100, left: 0, width: 375, height: 75 }))
        document.body.append(place(document.createElement('input'), { top: 500, left: 100, width: 1, height: 1 }))
        const helper = document.createElement('aside')
        helper.setAttribute('data-stuck-ignore', 'true')
        helper.append(place(document.createElement('button'), { top: 500, left: 100, width: 200, height: 48 }))
        document.body.append(helper)
        expect(footprintCoversActionable(FOOTPRINT)).toBe(false)
    })

    it('treats touching edges as clear', () => {
        document.body.append(place(document.createElement('a'), { top: 580, left: 0, width: 375, height: 40 }))
        document.body.lastElementChild!.setAttribute('href', '/x')
        expect(footprintCoversActionable(FOOTPRINT)).toBe(false)
    })
})
