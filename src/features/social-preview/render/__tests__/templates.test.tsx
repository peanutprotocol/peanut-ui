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
        if (spec.t === 'claim') {
            // Knerd is two stacked texts: the white fill and the offset outline
            expect(text.split(spec.kicker).length).toBeGreaterThanOrEqual(3)
            for (const line of [spec.intro, spec.amount, spec.cta]) expect(text).toContain(line)
        }
        if (spec.t === 'closed') {
            for (const line of [spec.title, spec.line, spec.cta]) expect(text).toContain(line)
        }
        if (spec.t === 'receipt') {
            for (const { label } of spec.rows) expect(text).toContain(label)
            for (const line of [spec.totalLabel, spec.total, spec.paid]) expect(text).toContain(line)
        }
        if (spec.t === 'request' || spec.t === 'pot') {
            // Knerd is two stacked texts: the white fill and the offset outline
            expect(text.split(spec.amount).length).toBeGreaterThanOrEqual(3)
            const lines =
                spec.t === 'request'
                    ? [spec.intro, spec.note, spec.cta, spec.ctaSub]
                    : [spec.intro, spec.goal, spec.payers, spec.cta]
            for (const line of lines) if (line) expect(text).toContain(line)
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

    it('M3 paints its text over the art, and fits a five-digit amount to the mock’s 340 px', () => {
        const sizeOf = (id: string) => {
            const [, { spec }] = cards.find(([cardId]) => cardId === id)!
            const { container } = render(cardElement(spec))
            const layers = [...container.firstElementChild!.children]
            const lastArt = layers.findLastIndex((el) => el.querySelector('img'))
            // the Knerd kicker first, then the coin, sparkles and star, then the text
            expect(layers[0].querySelector('img')).toBeNull()
            expect(layers.slice(lastArt + 1, -1).map((el) => el.textContent)).toEqual([
                spec.t === 'claim' && spec.intro,
                spec.t === 'claim' && spec.amount,
                spec.t === 'claim' && spec.cta,
            ])
            const amount = layers.find((el) => el.textContent === (spec.t === 'claim' && spec.amount)) as HTMLElement
            return Number.parseFloat(amount.style.fontSize)
        }

        expect(sizeOf('M3.en')).toBe(88)
        expect(sizeOf('M3.five-digit')).toBeLessThan(50)
    })

    it('M4 keeps every title on one line, fitted to the mock’s 1000 px', () => {
        const titleSize = (id: string) => {
            const [, { spec }] = cards.find(([cardId]) => cardId === id)!
            const { container } = render(cardElement(spec))
            const title = [...container.firstElementChild!.children].find(
                (el) => spec.t === 'closed' && el.textContent === spec.title
            ) as HTMLElement
            return Number.parseFloat(title.style.fontSize)
        }

        expect(titleSize('M4')).toBe(76)
        expect(titleSize('M4.en')).toBeLessThan(76)
        expect(titleSize('M4.en')).toBeGreaterThan(55)
    })

    it('T2 lays the slip out as the mock, cuts long values and fits a five-digit total to the slip', () => {
        const slipOf = (id: string) => {
            const [, { spec }] = cards.find(([cardId]) => cardId === id)!
            const { container } = render(cardElement(spec))
            const [slip, ...art] = [...container.firstElementChild!.children]
            const texts = [...slip.children].filter((el) => el.textContent).map((el) => el.textContent)
            const total = [...slip.children].find((el) => spec.t === 'receipt' && el.textContent === spec.total)
            return {
                slip: slip as HTMLElement,
                art,
                texts,
                totalSize: Number.parseFloat((total as HTMLElement).style.fontSize),
            }
        }

        const mock = slipOf('T2')
        expect(mock.slip.style.transform).toBe('rotate(-3deg)')
        expect(mock.texts).toEqual([
            'De',
            'maria',
            'Para',
            'konrad',
            'Fecha',
            '8 dic 2026',
            'Total',
            'USD 25',
            'Pagado',
        ])
        expect(mock.totalSize).toBe(84)
        // the thumb, sparkle and star after the slip, then the card frame
        expect(mock.art.slice(0, 3).every((el) => el.querySelector('img'))).toBe(true)

        const long = slipOf('T2.long-names')
        expect(long.texts.slice(0, 4)).toEqual(['De', expect.stringMatching(/…$/), 'Para', expect.stringMatching(/…$/)])
        expect(long.totalSize).toBeLessThan(50)
    })

    it('M2 draws the bar and the coin only with a goal, the fill as wide as the progress', () => {
        const barOf = (id: string) => {
            const [, { spec }] = cards.find(([cardId]) => cardId === id)!
            const { container } = render(cardElement(spec))
            // the bar is the 600 x 48 box; the fill is its only child
            const bar = [...container.querySelectorAll('div')].find(
                (el) => el.style.width === '600px' && el.style.height === '48px'
            )
            const fill = bar?.firstElementChild as HTMLElement | undefined
            // the coin is the last image; its box is centred on the fill's right edge
            const images = [...container.querySelectorAll('img')]
            const coin = images.length > 1 ? (images.at(-1)!.parentElement as HTMLElement).style.left : null
            return { images: images.length, fill: fill?.style.width ?? null, coin }
        }

        // logo and coin; the mock has the coin at 676 for 0.7
        expect(barOf('M2')).toEqual({ images: 2, fill: '420px', coin: '676px' })
        expect(barOf('M2.full')).toEqual({ images: 2, fill: '600px', coin: '856px' })
        // logo only
        expect(barOf('M2.no-goal')).toEqual({ images: 1, fill: null, coin: null })
    })
})
