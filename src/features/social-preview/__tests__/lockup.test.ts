/** @jest-environment node */
import { hasAccentedCapital, placeLockups } from '../lockup'

describe('placeLockups (ruling 7)', () => {
    // D-A en at 116 px, from the card's top 60: the numbers build_all.py stack() gives
    it('places the D-A pairs as the mock builder does', () => {
        const { labelSize, placements, bottom } = placeLockups(
            [
                { label: 'Get paid', word: 'GLOBALLY' },
                { label: 'Spend', word: 'LOCALLY' },
            ],
            60,
            116
        )
        expect(labelSize).toBe(58)
        expect(placements[0].labelTop).toBe(60)
        expect(placements[0].wordTop).toBeCloseTo(60 + 58 * 0.95)
        expect(placements[1].labelTop).toBeCloseTo(placements[0].wordTop + 0.9 * 116 + 10)
        expect(placements[1].wordTop).toBeCloseTo(placements[1].labelTop + 58 * 0.95)
        expect(bottom).toBeCloseTo(placements[1].wordTop + 0.9 * 116)
    })

    it('drops a word with an accented capital by 0.1 x the Knerd size', () => {
        const [plain] = placeLockups([{ label: 'Cobrá del', word: 'EXTERIOR' }], 0, 120).placements
        const [accented] = placeLockups([{ label: 'Pagá donde', word: 'VIVÍS' }], 0, 120).placements
        expect(accented.wordTop - plain.wordTop).toBeCloseTo(12)
    })

    it('counts Ñ and Ü, and lower-case input, as accented capitals', () => {
        expect(hasAccentedCapital('ESPAÑA')).toBe(true)
        expect(hasAccentedCapital('vivís')).toBe(true)
        expect(hasAccentedCapital('GLOBALLY')).toBe(false)
    })
})
