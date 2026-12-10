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
        if (spec.t === 'profile') {
            for (const line of [spec.lead, spec.name.toUpperCase(), spec.with]) expect(text).toContain(line)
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
