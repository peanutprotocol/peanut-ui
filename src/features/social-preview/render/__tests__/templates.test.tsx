import { render } from '@testing-library/react'
import { cardFor } from '../../card-for'
import { FIXTURES } from '../../fixtures'
import { resolveCardLocale } from '../../language'
import { art } from '../art'
import { cardElement } from '../render-card'

// next/og does not run under Jest; these tests check what the templates hand to satori
jest.mock('next/og', () => ({ ImageResponse: class {} }))

const cards = FIXTURES.map(({ id, subject }) => [id, cardFor(subject, resolveCardLocale(subject))] as const)

describe('card templates', () => {
    it.each(cards)('%s draws every line of its spec', (_id, { spec, title }) => {
        const { container } = render(cardElement(spec))
        const text = container.textContent ?? ''

        expect(spec.alt).toEqual(title.length <= 60 ? title : expect.stringMatching(/…$/))
        // Knerd is two stacked texts: the white fill and the offset outline
        const expectKnerd = (word: string) => expect(text.split(word).length).toBeGreaterThanOrEqual(3)
        if (spec.t === 'default') {
            for (const { label, word } of spec.lines) {
                expect(text).toContain(label)
                expectKnerd(word)
            }
        }
        if (spec.t === 'invite') {
            expectKnerd(spec.word)
            for (const line of [spec.intro, ...spec.tagline, spec.cta]) expect(text).toContain(line)
        }
        if (spec.t === 'badge') {
            spec.kicker.forEach(expectKnerd)
            for (const line of [spec.line, spec.cta]) expect(text).toContain(line)
            // a long name is cut again to fit the card
            expect(text).toContain(spec.badgeName.slice(0, 8))
        }
        if (spec.t === 'creator') {
            for (const line of [spec.line, spec.cta]) expect(text).toContain(line)
        }
        if (spec.t === 'merchant') {
            expectKnerd(spec.word)
            for (const line of [spec.name, '×', spec.line]) expect(text).toContain(line)
        }
    })

    it.each(cards)('%s draws only committed art, inlined as data URIs', (_id, { spec }) => {
        const { container } = render(cardElement(spec))
        const sources = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src') ?? '')

        expect(sources.length).toBeGreaterThan(0)
        for (const src of sources) expect(src).toMatch(/^data:image\/(svg\+xml|png|jpeg);base64,/)
    })

    it('D-A paints the labels last, over the Knerd words and the mascot (satori has no z-index)', () => {
        const [, { spec }] = cards.find(([id]) => id === 'D-A.en')!
        const { container } = render(cardElement(spec))
        const layers = [...container.firstElementChild!.children]

        // the final child is the card frame; the two before it are the labels
        expect(layers.slice(-3, -1).map((el) => el.textContent)).toEqual(['Get paid', 'Spend'])
        expect(layers.at(-4)?.querySelector('img')).not.toBeNull()
    })

    it('I1 and I4 paint their text over the art', () => {
        for (const id of ['I1', 'I4']) {
            const [, { spec }] = cards.find(([cardId]) => cardId === id)!
            const { container } = render(cardElement(spec))
            const layers = [...container.firstElementChild!.children]
            const lastArt = layers.findLastIndex((el) => el.querySelector('img'))
            const firstKnerd = layers.findIndex((el) => el.textContent && el.querySelector('img') === null)
            expect(firstKnerd).toBeLessThan(lastArt)
            expect(layers.slice(lastArt + 1, -1).every((el) => el.querySelector('img') === null)).toBe(true)
        }
    })

    it('I2 draws the creator’s paper, wordmark and cut-out, then the logo', () => {
        const [, { spec }] = cards.find(([id]) => id === 'I2')!
        const { container } = render(cardElement(spec))
        const sources = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'))

        expect(sources).toEqual([
            art('e1-paper').src,
            art('e1-nita-wordmark').src,
            art('e1-nita-cutout').src,
            art('logo-lockup').src,
        ])
    })

    it('I3 draws the photo and the round logo; without them, the pink panel and no disc', () => {
        const [, { spec }] = cards.find(([id]) => id === 'I3')!
        const photoCard = render(cardElement(spec)).container
        const sources = [...photoCard.querySelectorAll('img')].map((img) => img.getAttribute('src'))
        expect(sources).toEqual([
            art('merchant:stain:photo').src,
            art('merchant:stain:logo').src,
            art('logo-lockup').src,
        ])

        const bare = { ...(spec as Extract<typeof spec, { t: 'merchant' }>), photo: undefined, logo: undefined }
        const bareCard = render(cardElement(bare)).container
        expect([...bareCard.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
            art('logo-lockup').src,
        ])
        expect(bareCard.textContent).toContain('Stain Coffee')
    })

    it('I4 draws the badge’s committed art', () => {
        const [, { spec }] = cards.find(([id]) => id === 'I4')!
        const { container } = render(cardElement(spec))
        const sources = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'))
        // the badge, the star and two sparkles; no logo, as mocked
        expect(sources).toHaveLength(4)
        expect(sources).toContain(art('badge:MOST_RESTAURANTS_DEVCON').src)
    })
})
