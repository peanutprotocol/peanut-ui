/** @jest-environment node */
import fs from 'node:fs'
import { join, relative } from 'node:path'
import type { Metadata } from 'next'
import { openCard } from '@/features/social-preview/seal'
import { generateMetadata as contentMetadata } from '@/app/[locale]/(marketing)/content/page'
import { generateMetadata as storiesMetadata } from '@/app/[locale]/(marketing)/stories/page'
import { generateMetadata as helpArticleMetadata } from '@/app/[locale]/(marketing)/help/[slug]/page'
import { generateMetadata as pricingMetadata } from '@/app/[locale]/(marketing)/pricing/page'
import { generateMetadata as helpMetadata } from '@/app/[locale]/(marketing)/help/page'

jest.mock('@/constants/general.consts', () => ({ BASE_URL: 'https://peanut.me' }))
jest.mock('@/components/Marketing/ContentPage', () => ({}))
jest.mock('@/components/Marketing/ContentLanding', () => ({}))
jest.mock('@/components/Marketing/ContentLinkRow', () => ({}))
jest.mock('@/components/Marketing/ContentGuideList', () => ({}))
jest.mock('@/components/Global/EmptyStates/EmptyState', () => ({}))
jest.mock('@/components/Marketing/HelpLanding', () => ({}))
jest.mock('@/components/Marketing/mdx/Hero', () => ({}))
jest.mock('@/components/0_Bruddle/ListItem', () => ({}))
jest.mock('@/components/Global/Icons/Icon', () => ({}))
jest.mock('@/lib/mdx', () => ({}))

// Use the real fallback and metadata logic without depending on the content mirror's rollout date.
const root = join(process.cwd(), 'src/content/content')
const published = '---\ntitle: 测试\ndescription: 测试\npublished: true\n---\n'
const files = new Map([
    ['help/zh-hans.md', published],
    ['pricing/zh-hans.md', published],
    ['help/example/en.md', published],
    ['help/example/zh-hans.md', published],
    ['help/draft/en.md', published],
    ['help/draft/zh-hans.md', published.replace('true', 'false')],
    ['help/missing/en.md', published],
])

beforeAll(() => {
    const read = fs.readFileSync
    jest.spyOn(fs, 'readFileSync').mockImplementation((path, options) => {
        const file = files.get(relative(root, String(path)))
        return file ?? read(path, options)
    })
})

afterAll(() => {
    jest.restoreAllMocks()
})

it.each(['en', 'zh-hans'])('emits reciprocal published alternates from %s', async (locale) => {
    const params = Promise.resolve({ locale, slug: 'example' })
    for (const [path, metadata] of [
        ['help', await helpMetadata({ params })],
        ['help/example', await helpArticleMetadata({ params })],
        ['pricing', await pricingMetadata({ params })],
    ] as const) {
        expect(metadata.robots).toBeUndefined()
        expect(metadata.alternates).toMatchObject({
            canonical: `/${locale}/${path}`,
            languages: {
                'zh-Hans': `https://peanut.me/zh-hans/${path}`,
                'x-default': `https://peanut.me/en/${path}`,
            },
        })
    }
})

it.each(['draft', 'missing'])('keeps %s translations out of hreflang and canonicalizes to English', async (slug) => {
    const metadata = await helpArticleMetadata({ params: Promise.resolve({ locale: 'zh-hans', slug }) })
    expect(metadata.alternates?.canonical).toBe(`/en/help/${slug}`)
    expect(metadata.alternates?.languages).not.toHaveProperty('zh-Hans')
    expect(metadata.openGraph?.locale).toBe('en_US')
})

it('keeps untranslated directories out of search even when reached through the language picker', async () => {
    const params = Promise.resolve({ locale: 'zh-hans' })
    for (const [path, metadata] of [
        ['content', await contentMetadata({ params })],
        ['stories', await storiesMetadata({ params })],
    ] as const) {
        expect(metadata.robots).toMatchObject({ index: false })
        expect(metadata.alternates?.canonical).toBe(`/en/${path}`)
        expect(metadata.alternates?.languages).not.toHaveProperty('zh-Hans')
    }
})

const cardOf = (metadata: Metadata) => {
    const [image] = metadata.openGraph?.images as { url: string }[]
    return openCard(new URL(image.url, 'https://peanut.me').searchParams.get('t')!, 'page')
}

// the card fonts hold no Chinese: the text stays Chinese, the picture is the site default
it('gives Chinese pages the default card, a Chinese title and a Chinese og:locale', async () => {
    const params = Promise.resolve({ locale: 'zh-hans', slug: 'example' })
    for (const metadata of [
        await helpMetadata({ params }),
        await helpArticleMetadata({ params }),
        await pricingMetadata({ params }),
        await contentMetadata({ params }),
        await storiesMetadata({ params }),
    ]) {
        expect(metadata.openGraph).toMatchObject({ locale: 'zh_CN', title: expect.stringMatching(/\p{Script=Han}/u) })
        expect(metadata.openGraph?.title).toBe(metadata.title)
        const card = cardOf(metadata)
        expect(card).toMatchObject({ t: 'default', locale: 'en' })
        // the alt text is not drawn
        expect(JSON.stringify({ ...card, alt: '' })).not.toMatch(/\p{Script=Han}/u)
    }
})
