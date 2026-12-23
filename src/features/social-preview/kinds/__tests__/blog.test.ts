/** @jest-environment node */
import { FIXTURES } from '../../fixtures'
import { openCard } from '../../seal'
import { socialPreview } from '../../social-preview'
import type { CardSpec, SubjectOf } from '../../types'
import { blogCard, blogKicker } from '../blog'

type BlogSpec = Extract<CardSpec, { t: 'blog' }>

const post = (fields: Partial<SubjectOf<'blog'>> = {}): SubjectOf<'blog'> => ({
    kind: 'blog',
    locale: 'en',
    title: 'Find and Use Peanut Rewards in Minutes',
    description: 'Open Points in Peanut.',
    canonical: '/en/blog/earn-with-peanut-3min-setup',
    date: '2026-03-27',
    author: 'konrad',
    ...fields,
})

const specOf = (subject: SubjectOf<'blog'>) => {
    const { spec } = blogCard(subject, subject.locale as 'en')
    return spec as BlogSpec
}
const fixture = (id: string) => FIXTURES.find((entry) => entry.id === id)!.subject as SubjectOf<'blog'>
const TAGS = { earn: { kicker: 'EARN' } }

describe('blog kicker', () => {
    it('prefers the og_kicker over the first tag', () => {
        expect(blogKicker(post({ kicker: 'Spend it', firstTag: 'earn' }), TAGS)).toBe('SPEND IT')
    })

    it("uses the first tag's word for the locale", () => {
        expect(blogKicker(post({ firstTag: 'Earn' }), TAGS)).toBe('EARN')
    })

    it('uses any other tag as it is, hyphens as spaces', () => {
        expect(blogKicker(post({ firstTag: 'remote-work' }), TAGS)).toBe('REMOTE WORK')
    })

    it.each([
        ['no tag', {}],
        ['a blank og_kicker and no tag', { kicker: ' ' }],
        ['a tag word over 12 characters', { firstTag: 'cross-border-payments' }],
        ['an og_kicker over 12 characters', { kicker: 'RECOMPENSAS YA' }],
    ])('is left out for %s', (_case, fields) => {
        expect(blogKicker(post(fields), TAGS)).toBeUndefined()
    })
})

describe('blog card', () => {
    it('draws the B-A mock: og_kicker, green toucan for brazil, pt-BR date and author', () => {
        const { spec, title, description, ogType, article } = blogCard(fixture('B-A'), 'pt-BR')
        expect(spec).toMatchObject({
            t: 'blog',
            audience: 'page',
            locale: 'pt-BR',
            ground: 'green',
            art: 'br-tucano',
            chip: 'Blog',
            kicker: 'SEM IOF',
            title: 'Pix sem IOF no Peanut: entenda as regras em 2026',
            meta: '23 out 2026 · Konrad',
        })
        expect(title).toBe('Pix sem IOF no Peanut: entenda as regras em 2026 | Peanut')
        expect(description).toBe('Pague com Pix sem IOF cobrado pelo Peanut.')
        expect(ogType).toBe('article')
        expect(article).toEqual({ publishedTime: '2026-10-23T00:00:00.000Z', authors: ['Konrad'] })
    })

    it.each([
        ['earn', 'yellow', 'coin-usd-face'],
        ['rewards', 'sky', 'phone-buddy'],
        ['brazil', 'green', 'br-tucano'],
        ['card', 'sky', 'peanut-card-hand'],
        ['remote-work', 'pink', 'peanut-waving-hello'],
        [undefined, 'pink', 'peanut-waving-hello'],
    ])('gives first tag %s the %s ground and %s art', (firstTag, ground, art) => {
        expect(specOf(post({ firstTag }))).toMatchObject({ ground, art })
    })

    it.each([
        ['en', 'EARN', '27 Mar 2026 · Konrad'],
        ['es-419', 'GANA', '27 mar 2026 · Konrad'],
        ['es-AR', 'GANÁ', '27 mar 2026 · Konrad'],
        ['pt-BR', 'GANHE', '27 mar 2026 · Konrad'],
    ] as const)('words the earn tag and the date in %s', (locale, kicker, meta) => {
        expect(blogCard(post({ locale, firstTag: 'earn' }), locale).spec).toMatchObject({ locale, kicker, meta })
    })

    it('prints the author alone when the date does not parse, and sends no published time', () => {
        const { spec, article } = blogCard(post({ date: '' }), 'en')
        expect((spec as BlogSpec).meta).toBe('Konrad')
        expect(article).toEqual({ authors: ['Konrad'] })
    })

    it('carries article tags and a sealed blog card in the preview', () => {
        const preview = socialPreview(post({ locale: 'pt-br', firstTag: 'rewards' }))
        const og = preview.openGraph as Record<string, unknown> & { images: { url: string }[] }
        const token = new URL(og.images[0].url, 'https://peanut.me').searchParams.get('t')!
        expect(og).toMatchObject({
            type: 'article',
            publishedTime: '2026-03-27T00:00:00.000Z',
            authors: ['Konrad'],
        })
        expect(openCard(token, 'page')).toMatchObject({ t: 'blog', locale: 'pt-BR', kicker: 'RECOMPENSAS' })
    })
})

it('gives a Chinese post the site default card and keeps its own text and article tags', () => {
    const preview = socialPreview(post({ locale: 'zh-hans', title: '用花生付款', description: '几分钟即可开始。' }))
    const [{ url }] = preview.openGraph!.images as { url: string }[]

    expect(openCard(new URL(url, 'https://peanut.me').searchParams.get('t')!, 'page')).toMatchObject({ t: 'default' })
    expect(preview).toMatchObject({
        title: '用花生付款 | Peanut',
        description: '几分钟即可开始。',
        openGraph: { type: 'article', authors: ['Konrad'] },
    })
})
