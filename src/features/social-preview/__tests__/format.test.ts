/** @jest-environment node */
import { EDGE } from '../fixtures'
import {
    cardName,
    cardNote,
    cut,
    fitPx,
    formatAmount,
    formatCardDate,
    knerdFit,
    knerdSafe,
    knerdWidth,
    textWidth,
    trunc,
} from '../format'
import { resolveCardStrings } from '../strings'
import { CARD_LOCALES } from '../types'

describe('measured widths', () => {
    // the Knerd box widths the Satori spike measured in a real render (plan sections 1.6, 2.5)
    it.each([
        ['PEANUT', 170, 664],
        ['UNLOCKED', 118, 591],
        ['USD 25', 210, 677],
        ['PARA VOS', 150, 666],
        ['DESBLOQUEADA', 118, 853],
        ['PARA VOCÊ', 150, 743],
    ])('%s at %i px is %i px wide (±2)', (word, size, width) => {
        expect(Math.abs(knerdWidth(word, size) - width)).toBeLessThanOrEqual(2)
    })

    it('measures Knerd in upper case, as it is drawn', () => {
        expect(knerdWidth('peanut', 170)).toBe(knerdWidth('PEANUT', 170))
    })

    it('fits the Knerd box to the chat-app square (600 px)', () => {
        const size = knerdFit('USD 25', 600, 210)
        expect(size).toBeLessThan(210)
        expect(knerdWidth('USD 25', size)).toBeLessThanOrEqual(600)
        expect(knerdWidth('USD 25', size + 1)).toBeGreaterThan(600)
    })

    it('keeps the largest size when the word already fits', () => {
        expect(knerdFit('PEANUT', 1000, 170)).toBe(170)
    })

    it('shrinks a five-digit amount to the receipt slip (348 px at most 84 px)', () => {
        const size = fitPx('montserrat-800', 'USD 12,345.67', 348, 84)
        expect(textWidth('montserrat-800', 'USD 12,345.67', size)).toBeLessThanOrEqual(348)
        expect(size).toBeGreaterThanOrEqual(45)
        expect(size).toBeLessThanOrEqual(52)
    })

    it('measures the bolder weight wider', () => {
        expect(textWidth('montserrat-800', 'maria', 30)).toBeGreaterThan(textWidth('montserrat-600', 'maria', 30))
    })

    it('cuts a value with "…" until it fits, keeping short ones whole', () => {
        expect(trunc('montserrat-800', 'maria', 234, 30)).toBe('maria')
        const cutName = trunc('montserrat-800', EDGE.longEns.name, 234, 30)
        expect(cutName.endsWith('…')).toBe(true)
        expect(textWidth('montserrat-800', cutName, 30)).toBeLessThanOrEqual(234)
    })
})

describe('Knerd glyph check', () => {
    it.each(['GLOBALLY', 'VIVÍS', 'PARA VOCÊ', 'CARTÃO', 'AÑO', 'usd 25'])('%s is drawn in Knerd', (word) => {
        expect(knerdSafe(word)).toBe(true)
    })

    it.each(['¿QUÉ?', '¡YA!', 'A–B', 'ESPERA…', '£5', 'A·B', '🥜'])('%s is not', (word) => {
        expect(knerdSafe(word)).toBe(false)
    })
})

describe('amounts', () => {
    it.each([
        ['25', 'USD', 'en', 'USD 25'],
        ['25.00', 'usd', 'es-419', 'USD 25'],
        ['1250.5', 'USD', 'en', 'USD 1,250.50'],
        ['1250.5', 'USD', 'es-419', 'USD 1.250,50'],
        ['1250.5', 'USD', 'es-AR', 'USD 1.250,50'],
        ['1250.5', 'USD', 'pt-BR', 'USD 1.250,50'],
        ['12345.67', 'USD', 'en', 'USD 12,345.67'],
        ['25000', 'ARS', 'es-AR', 'ARS 25.000'],
        ['100', 'EUR', 'en', 'EUR 100'],
        ['0.05', 'USD', 'en', 'USD 0.05'],
        ['999.999', 'USD', 'en', 'USD 1,000'],
        ['1234567', 'USD', 'pt-BR', 'USD 1.234.567'],
        ['9999999.99', 'USD', 'en', 'USD 9,999,999.99'],
        ['9999999.999', 'USD', 'en', 'USD 10M'],
        ['10234567', 'USD', 'en', 'USD 10.2M'],
        ['10234567', 'USD', 'es-419', 'USD 10,2 M'],
        ['10234567', 'USD', 'es-AR', 'USD 10,2 M'],
        ['10234567', 'USD', 'pt-BR', 'USD 10,2 mi'],
        ['293000000000', 'USD', 'en', 'USD 293B'],
        ['999000000000000', 'USD', 'en', 'USD 999T'],
        ['9'.repeat(25), 'USD', 'en', 'USD 999T+'],
        ['9'.repeat(400), 'USD', 'en', 'USD 999T+'],
    ] as const)('%s %s in %s is %s', (amount, currency, locale, expected) => {
        expect(formatAmount({ amount, currency }, locale)).toBe(expected)
    })
})

describe('dates', () => {
    const months = (locale: (typeof CARD_LOCALES)[number]) =>
        resolveCardStrings('default', locale).strings.common.monthsShort

    it.each([
        ['en', '8 Dec 2026'],
        ['es-419', '8 dic 2026'],
        ['es-AR', '8 dic 2026'],
        ['pt-BR', '8 dez 2026'],
    ] as const)('%s prints %s', (locale, expected) => {
        expect(formatCardDate('2026-12-08T14:05:00.000Z', months(locale))).toBe(expected)
    })

    it('prints the UTC date, with no time', () => {
        expect(formatCardDate('2026-01-31T23:59:59Z', months('pt-BR'))).toBe('31 jan 2026')
    })

    it('has twelve months in every language', () => {
        for (const locale of CARD_LOCALES) expect(months(locale).split(' ')).toHaveLength(12)
    })

    it('returns null for a date it cannot read', () => {
        expect(formatCardDate('not a date', months('en'))).toBeNull()
    })
})

describe('names', () => {
    it('keeps a short name', () => {
        expect(cardName({ name: 'konrad' })).toBe('konrad')
    })

    it('drops .peanut.me', () => {
        expect(cardName(EDGE.peanutName)).toBe('konrad')
    })

    it('cuts at 16 characters with "…"', () => {
        expect(cardName(EDGE.longName)).toBe('maximilianoalej…')
        expect([...cardName(EDGE.longEns)!]).toHaveLength(16)
    })

    it('prints an address as 0x1234…abcd', () => {
        expect(cardName(EDGE.address)).toBe('0x1234…abcd')
        expect(cardName({ name: EDGE.address.address })).toBe('0x1234…abcd')
    })

    it('falls back to the address when Montserrat cannot draw the name', () => {
        expect(cardName({ name: '🥜🥜.eth', address: EDGE.address.address })).toBe('0x1234…abcd')
        expect(cardName({ name: '🥜🥜.eth' })).toBeNull()
    })

    it('returns null when nobody is known', () => {
        expect(cardName({})).toBeNull()
        expect(cardName({ name: '  ' })).toBeNull()
    })
})

describe('notes', () => {
    it('quotes a note', () => {
        expect(cardNote('Asado del sábado')).toBe('“Asado del sábado”')
    })

    it('removes emoji and collapses the space they leave', () => {
        expect(cardNote(EDGE.emojiNote)).toBe('“Asado del sábado con los pibes”')
    })

    it('removes CJK characters', () => {
        expect(cardNote(EDGE.cjkNote)).toBe('“dinner”')
    })

    it('removes bidi controls and punctuation Montserrat lacks, so nothing is fetched at render time', () => {
        expect(cardNote('pago\u202Eotsug\u202C listo‼')).toBe('“pago otsug listo”')
        expect(cardNote('café – “ok”…')).toBe('“café – “ok”…”')
    })

    it('cuts at 36 characters with "…"', () => {
        const note = cardNote(EDGE.longNote)!
        expect([...note.slice(1, -1)]).toHaveLength(36)
        expect(note.endsWith('…”')).toBe(true)
    })

    it('leaves out a note with nothing printable', () => {
        expect(cardNote('🍜🍜')).toBeUndefined()
        expect(cardNote('')).toBeUndefined()
        expect(cardNote(undefined)).toBeUndefined()
    })
})

describe('cut', () => {
    it('counts characters, not UTF-16 units', () => {
        expect(cut('ação', 4)).toBe('ação')
        expect(cut('abcdef', 4)).toBe('abc…')
    })
})
