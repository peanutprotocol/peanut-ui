/** @jest-environment node */
import { MERCHANT_SLUGS } from '@/data/merchants'
import { fitPx } from '../../format'
import type { CardSpec } from '../../types'
import { merchantCard } from '../merchant'

const specOf = <T extends CardSpec['t']>(spec: CardSpec, t: T) => {
    expect(spec.t).toBe(t)
    return spec as Extract<CardSpec, { t: T }>
}

describe('I3 merchant card', () => {
    it('names the merchant "× Peanut" with a capital P (bug 17), in English, with photo and logo', () => {
        const result = merchantCard({ kind: 'merchant', slug: 'stain' })
        const spec = specOf(result.spec, 'merchant')

        expect(result.title).toBe('Stain Coffee × Peanut')
        expect(result.description).toMatch(/^Your first \$10 at Stain Coffee/)
        expect(spec).toEqual({
            v: 1,
            audience: 'page',
            locale: 'en',
            alt: 'Stain Coffee × Peanut',
            t: 'merchant',
            name: 'Stain Coffee',
            word: 'PEANUT',
            photo: 'merchant:stain:photo',
            logo: 'merchant:stain:logo',
            line: 'Pay here with Peanut',
        })
    })

    it('leaves the logo disc out for a merchant without a logo file', () => {
        const spec = specOf(merchantCard({ kind: 'merchant', slug: 'badigitalnomads' }).spec, 'merchant')

        expect(spec.photo).toBe('merchant:badigitalnomads:photo')
        expect(spec).not.toHaveProperty('logo')
    })

    it.each(['nowhere', 'constructor', '__proto__'])('draws the site default for the unknown slug %s', (slug) => {
        expect(merchantCard({ kind: 'merchant', slug }).spec.t).toBe('default')
    })

    it.each(MERCHANT_SLUGS)('%s gets its own card, its name at no less than 36 px', (slug) => {
        const spec = specOf(merchantCard({ kind: 'merchant', slug }).spec, 'merchant')
        expect(fitPx('montserrat-800', spec.name, 560, 62)).toBeGreaterThanOrEqual(36)
    })
})
