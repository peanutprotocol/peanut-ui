import { CHRISTMAS_THEME_BEFORE, CHRISTMAS_THEME_FROM, isChristmasThemeActive } from '../christmas'

describe('isChristmasThemeActive', () => {
    const startMs = Date.parse(CHRISTMAS_THEME_FROM)
    const cutoffMs = Date.parse(CHRISTMAS_THEME_BEFORE)

    it('returns false before the christmas window starts', () => {
        expect(isChristmasThemeActive(Date.parse('2026-12-01T12:00:00Z'))).toBe(false)
        expect(isChristmasThemeActive(startMs - 1)).toBe(false)
    })

    it('returns true at the exact start of the window', () => {
        expect(isChristmasThemeActive(startMs)).toBe(true)
    })

    it('returns true during the window', () => {
        expect(isChristmasThemeActive(Date.parse('2026-12-25T15:00:00Z'))).toBe(true)
        expect(isChristmasThemeActive(cutoffMs - 1)).toBe(true)
    })

    it('returns false at the exact cutoff and after', () => {
        expect(isChristmasThemeActive(cutoffMs)).toBe(false)
        expect(isChristmasThemeActive(Date.parse('2027-01-10T12:00:00Z'))).toBe(false)
    })

    it('defaults to Date.now() when no timestamp is passed', () => {
        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-24T12:00:00Z'))
        try {
            expect(isChristmasThemeActive()).toBe(true)
            nowSpy.mockReturnValue(cutoffMs)
            expect(isChristmasThemeActive()).toBe(false)
        } finally {
            nowSpy.mockRestore()
        }
    })
})
