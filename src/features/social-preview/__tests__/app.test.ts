/** @jest-environment node */
import { openCard } from '../seal'
import { socialPreview } from '../social-preview'

describe('app card (I5)', () => {
    it('gives /app its own English title, the site line as description, and the I5 card', () => {
        const preview = socialPreview({ kind: 'app' })
        const [image] = (preview.openGraph as { images: { url: string; alt: string }[] }).images
        const spec = openCard(new URL(image.url, 'https://peanut.me').searchParams.get('t')!, 'page')

        expect(preview.title).toBe('Get the Peanut app')
        expect(preview.description).toBe('Get paid globally. Spend locally.')
        expect(image.alt).toBe('Get the Peanut app')
        expect(spec).toMatchObject({
            t: 'app',
            audience: 'page',
            locale: 'en',
            intro: 'Peanut for iPhone and Android',
            kicker: ['GET THE', 'APP'],
            footer: 'Get paid globally. Spend locally.',
        })
    })
})
