import { render } from '@testing-library/react'
import { cardFor } from '../../card-for'
import { FIXTURES } from '../../fixtures'
import { resolveCardLocale } from '../../language'
import { cardElement } from '../render-card'

// next/og does not run under Jest; these tests check what the templates hand to satori
jest.mock('next/og', () => ({ ImageResponse: class {} }))

const cards = FIXTURES.map(({ id, subject }) => [id, cardFor(subject, resolveCardLocale(subject))] as const)

describe('card templates', () => {
    it.each(cards)('%s draws every line of its spec', (_id, { spec, title }) => {
        const { container } = render(cardElement(spec))
        const text = container.textContent ?? ''

        expect(spec.alt).toEqual(title.length <= 60 ? title : expect.stringMatching(/…$/))
        if (spec.t === 'default') {
            for (const { label, word } of spec.lines) {
                expect(text).toContain(label)
                // Knerd is two stacked texts: the white fill and the offset outline
                expect(text.split(word)).toHaveLength(3)
            }
        }
        if (spec.t === 'blog') {
            for (const line of [spec.chip, spec.title, spec.meta]) expect(text).toContain(line)
            if (spec.kicker) expect(text).toContain(spec.kicker)
        }
    })

    it.each([
        ['B-A', ['SEM IOF']],
        ['blog.tag-word-es-AR', ['GANÁ']],
        ['blog.long-tag', []],
        ['blog.no-tag', []],
        // Knerd has no ¿ or ?, so the kicker is set in Montserrat
        ['blog.missing-glyph', []],
    ])('%s draws Knerd words %j', (id, words) => {
        const [, { spec }] = cards.find(([cardId]) => cardId === id)!
        const { container } = render(cardElement(spec))
        const knerd = [...container.querySelectorAll<HTMLElement>('div')]
            .filter((el) => el.style.fontFamily.includes('Knerd Filled'))
            .map((el) => el.textContent)
        expect(knerd).toEqual(words)
    })

    it('blog.missing-glyph still prints its kicker', () => {
        const [, { spec }] = cards.find(([id]) => id === 'blog.missing-glyph')!
        expect(render(cardElement(spec)).container.textContent).toContain('¿POR QUÉ?')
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
})
