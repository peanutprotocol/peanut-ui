/** @jest-environment node */
import { FIXTURES } from '../fixtures'
import { openCard } from '../seal'
import { socialPreview } from '../social-preview'
import type { Audience, PreviewSubject } from '../types'

type Image = { url: string; width?: number; height?: number; alt?: string }
const images = (value: unknown) => value as Image[]

const tokenOf = (url: string) => new URL(url, 'https://peanut.me').searchParams.get('t')!

describe('socialPreview', () => {
    afterEach(() => jest.restoreAllMocks())

    it('serves PR preview images from the deployment that sealed them, for both social tags', () => {
        jest.replaceProperty(process, 'env', {
            ...process.env,
            VERCEL_ENV: 'preview',
            VERCEL_GIT_COMMIT_REF: 'feat/social-previews',
            VERCEL_URL: 'peanut-wallet-qa.vercel.app',
            NEXT_PUBLIC_BASE_URL: 'https://staging.peanut.me',
        })
        const preview = socialPreview({ kind: 'default', locale: 'en' })
        const [og] = images(preview.openGraph!.images)
        const [twitter] = images(preview.twitter!.images)
        expect(new URL(og.url).origin).toBe('https://peanut-wallet-qa.vercel.app')
        expect(twitter.url).toBe(og.url)
        expect(openCard(tokenOf(og.url), 'page')).toMatchObject({ t: 'default', locale: 'en' })
    })

    it.each([
        ['staging', 'preview', 'dev', 'peanut-wallet-staging.vercel.app'],
        ['production', 'production', 'main', 'peanut-wallet-prod.vercel.app'],
        ['local preview', 'preview', 'feat/social-previews', undefined],
    ])('leaves %s images relative to the canonical metadata base', (_name, env, branch, host) => {
        jest.replaceProperty(process, 'env', {
            ...process.env,
            VERCEL_ENV: env,
            VERCEL_GIT_COMMIT_REF: branch,
            VERCEL_URL: host,
        })
        const preview = socialPreview({ kind: 'default', locale: 'en' })
        expect(images(preview.openGraph!.images)[0].url).toMatch(/^\/api\/og\/page\?t=/)
    })

    it.each(FIXTURES.map(({ id, subject }) => [id, subject] as const))(
        '%s carries Open Graph and Twitter tags with one image',
        (_id, subject) => {
            const preview = socialPreview(subject)
            const og = preview.openGraph as Record<string, unknown>
            const twitter = preview.twitter as Record<string, unknown>
            const [ogImage] = images(og.images)
            const [twitterImage] = images(twitter.images)

            expect(preview.title).toBeTruthy()
            expect(preview.description).toBeTruthy()
            expect(og).toMatchObject({
                type: subject.kind === 'blog' ? 'article' : 'website',
                siteName: 'Peanut',
                title: preview.title,
            })
            expect(twitter).toMatchObject({
                card: 'summary_large_image',
                site: '@joinpeanut',
                creator: '@joinpeanut',
                title: preview.title,
                description: preview.description,
            })
            expect(ogImage).toMatchObject({ width: 1200, height: 630 })
            const audience = ogImage.url.match(/^\/api\/og\/(page|card)\?t=[A-Za-z0-9_-]+$/)?.[1] as Audience
            expect(audience).toBeDefined()
            expect(twitterImage.url).toBe(ogImage.url)
            expect(twitterImage.alt).toBe(ogImage.alt)
            expect(openCard(tokenOf(ogImage.url), audience)).not.toBeNull()
        }
    )

    it('draws D-A in the page language, with the localized footer as description', () => {
        const preview = socialPreview({ kind: 'default', locale: 'es-AR' })
        const spec = openCard(tokenOf(images(preview.openGraph!.images)[0].url), 'page')
        expect(preview.title).toBe('Peanut')
        expect(preview.description).toBe('Cobrá del exterior. Pagá donde vivís.')
        expect(spec).toMatchObject({
            t: 'default',
            locale: 'es-AR',
            alt: 'Peanut',
            lines: [
                { label: 'Cobrá del', word: 'EXTERIOR' },
                { label: 'Pagá donde', word: 'VIVÍS' },
            ],
        })
    })

    it('keeps a page title for search and cuts the alt text to 60 characters', () => {
        const title = 'Carreiras no Peanut: vagas abertas para engenharia, design e crescimento'
        const preview = socialPreview({ kind: 'default', locale: 'pt-BR', title, description: 'Trabalhe com a gente.' })
        const [image] = images(preview.openGraph!.images)
        expect(preview.title).toBe(title)
        expect(preview.description).toBe('Trabalhe com a gente.')
        expect([...image.alt!]).toHaveLength(60)
        expect(image.alt!.endsWith('…')).toBe(true)
    })

    it('gives an unreadable link the English site default', () => {
        const preview = socialPreview({ kind: 'unreadable' })
        const spec = openCard(tokenOf(images(preview.openGraph!.images)[0].url), 'page')
        expect(preview.description).toBe('Get paid globally. Spend locally.')
        expect(spec).toMatchObject({ t: 'default', locale: 'en' })
    })

    it('gives a kind without its own card yet the English site default', () => {
        // every real kind gets its card as the card PRs land; an unknown kind stays the default
        const subject = { kind: 'no-card-yet' } as unknown as PreviewSubject
        expect(socialPreview(subject)).toEqual(socialPreview({ kind: 'unreadable' }))
    })
})
