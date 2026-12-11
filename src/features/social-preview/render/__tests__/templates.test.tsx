import { render } from '@testing-library/react'
import { cardFor } from '../../card-for'
import { FIXTURES } from '../../fixtures'
import { resolveCardLocale } from '../../language'
import { knerdSafe } from '../../format'
import { COMPARE_LEFT } from '../../page-types'
import type { CardSpec } from '../../types'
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
        for (const line of printedLines(spec)) expect(text).toContain(line)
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

    it.each(cards.filter(([, { spec }]) => spec.t === 'headline' || spec.t === 'story'))(
        '%s draws its kicker in Knerd, or whole in Montserrat when Knerd lacks a glyph',
        (_id, { spec }) => {
            const { container } = render(cardElement(spec))
            const kicker = (spec as Extract<CardSpec, { t: 'headline' | 'story' }>).kicker
            const layers = knerdSafe(kicker) ? 2 : 1
            expect((container.textContent ?? '').split(kicker)).toHaveLength(layers + 1)
        }
    )

    it('I5 draws both kicker lines in Knerd (fill and outline)', () => {
        const [, { spec }] = cards.find(([id]) => id === 'I5')!
        const text = render(cardElement(spec)).container.textContent ?? ''

        for (const word of (spec as Extract<CardSpec, { t: 'app' }>).kicker) {
            expect(knerdSafe(word)).toBe(true)
            expect(text.split(word)).toHaveLength(3)
        }
    })

    it.each(cards)('%s draws only committed art, inlined as data URIs', (_id, { spec }) => {
        const { container } = render(cardElement(spec))
        const sources = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src') ?? '')

        expect(sources.length).toBeGreaterThan(0)
        for (const src of sources) expect(src).toMatch(/^data:image\/(svg\+xml|png|jpeg);base64,/)
    })

    it('P fits a long name to the card and keeps a short one at 150 px', () => {
        const sizeOf = (id: string) => {
            const [, { spec }] = cards.find(([cardId]) => cardId === id)!
            const { container } = render(cardElement(spec))
            return Number.parseFloat(container.querySelector('h2')!.style.fontSize)
        }

        expect(sizeOf('P.en')).toBe(150)
        expect(sizeOf('P.long-name')).toBeLessThan(150)
        expect(sizeOf('P.long-name')).toBeGreaterThan(80)
    })

    it('P keeps the scribble on the card for a long name, and as before for a short one', () => {
        const scribbleWidth = (id: string) => {
            const [, { spec }] = cards.find(([cardId]) => cardId === id)!
            const { container } = render(cardElement(spec))
            return Number(container.querySelector('h2')!.parentElement!.querySelector('img')!.getAttribute('width'))
        }

        expect(scribbleWidth('P.en')).toBe(1025)
        expect(scribbleWidth('P.long-name')).toBeLessThanOrEqual(1104)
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

/** The sentences and labels each page template prints as they are */
function printedLines(spec: CardSpec): string[] {
    switch (spec.t) {
        case 'headline':
            return [spec.chip, spec.pre, spec.line, spec.footer].filter((s): s is string => !!s)
        case 'compare':
            return [spec.chip, spec.vs, spec.right, spec.line, spec.footer, COMPARE_LEFT]
        case 'number':
            return [spec.chip, spec.number, spec.line, spec.footer]
        case 'story':
            return [spec.chip, spec.line, spec.footer]
        case 'help':
            return [spec.chip, spec.title, spec.footer]
        case 'plain':
            return [spec.title, spec.footer]
        case 'blog':
            return [spec.chip, spec.title, spec.meta, spec.kicker].filter((s): s is string => !!s)
        case 'app':
            return [spec.intro, spec.footer]
        case 'profile':
            return [spec.lead, spec.name.toUpperCase(), spec.with]
        default:
            return []
    }
}
