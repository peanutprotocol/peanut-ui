/** @jest-environment node */
import { openCard } from '@/features/social-preview/seal'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'
import type { Metadata } from 'next'

const cardOf = (meta: Metadata) => {
    const [image] = meta.openGraph?.images as Array<{ url: string }>
    const url = new URL(image.url, 'https://peanut.me')
    return { path: url.pathname, spec: openCard(url.searchParams.get('t') ?? '', 'page') }
}

describe('starLpMetadata', () => {
    it.each(Object.values(STAR_LP_ROUTES))(
        'lets %s inherit the production indexing policy with its own sealed page card',
        (path) => {
            const meta = starLpMetadata({ title: 'T | Peanut', description: 'D', path })
            expect(meta.robots).toBeUndefined()
            expect(meta.alternates?.canonical).toBe(path)
            expect(cardOf(meta).path).toBe('/api/og/page')
            expect(cardOf(meta).spec).not.toBeNull()
        }
    )

    it('draws the page card row: chip, pre-label, Knerd kicker, line and art', () => {
        const meta = starLpMetadata({
            title: 'Peanut Card in US dollars | Peanut',
            description: 'D',
            path: '/peanut-card',
            card: {
                chip: 'Card',
                pre: 'Tap in pink.',
                kicker: 'PEANUT CARD',
                line: 'A Visa card in US dollars',
                art: 'peanut-card-hand',
            },
        })
        expect(meta.title).toBe('Peanut Card in US dollars | Peanut')
        expect(cardOf(meta).spec).toMatchObject({
            t: 'headline',
            chip: 'Card',
            pre: 'Tap in pink.',
            kicker: 'PEANUT CARD',
            line: 'A Visa card in US dollars',
            art: { kind: 'single', art: 'peanut-card-hand' },
        })
    })

    it('falls back to the plain title, without the brand suffix, when the page names no kicker', () => {
        const meta = starLpMetadata({ title: 'Send this. | Peanut', description: 'D', path: '/request-links' })
        expect(cardOf(meta).spec).toMatchObject({ t: 'plain', title: 'Send this.' })
    })
})
