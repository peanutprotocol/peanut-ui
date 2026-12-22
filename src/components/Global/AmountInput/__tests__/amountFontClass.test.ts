import { amountFontClass, amountWidthCh } from '../amountFontClass'

// Hugo, Release 174: ARS 1.000.000 ran under the swap icon. Rooms are what the row leaves at 320 and 375 px.
const ROOM_320 = 126
const ROOM_375 = 181

it('counts a separator as half a digit', () => {
    expect(amountWidthCh('1.000.000')).toBeCloseTo(8.6)
    expect(amountWidthCh('950')).toBeCloseTo(3.6)
})

it('keeps the big input before the room is measured', () => {
    expect(amountFontClass('10.000.000', null)).toBe('text-heading-big-input')
})

it.each([
    ['950', ROOM_320, 'text-heading-big-input'],
    ['950', ROOM_375, 'text-heading-big-input'],
    ['1.000.000', ROOM_375, 'text-heading-l'],
    ['1.000.000', ROOM_320, 'text-heading-s'],
    ['236.000,50', ROOM_375, 'text-heading-m'],
    ['10.000.000', ROOM_320, 'text-heading-xs'],
])('"%s" in %ipx uses %s', (text, room, token) => {
    expect(amountFontClass(text, room)).toBe(token)
})

it('never returns a token wider than the room, down to the smallest step', () => {
    const px = { 'text-heading-big-input': 52, 'text-heading-l': 36, 'text-heading-m': 30, 'text-heading-s': 24 }
    for (const text of ['1', '10.000', '1.000.000', '236.000,50', '10.000.000']) {
        for (const room of [ROOM_320, ROOM_375]) {
            const token = amountFontClass(text, room) as keyof typeof px | 'text-heading-xs'
            if (token !== 'text-heading-xs') expect(amountWidthCh(text) * 0.58 * px[token]).toBeLessThanOrEqual(room)
        }
    }
})

// Chip on ui#4778: a 20px root renders the rem tokens 25% larger. 375px at a 20px root leaves the row 159px
it('sizes by the rendered font scale, not the 16px default', () => {
    expect(amountFontClass('236.000,50', 159)).toBe('text-heading-s')
    expect(amountFontClass('236.000,50', 159, 20)).toBe('text-heading-xs')
    expect(amountWidthCh('236.000,50') * 0.58 * 1.25 * 20).toBeLessThanOrEqual(159)
})
