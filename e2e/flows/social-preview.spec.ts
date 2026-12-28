/**
 * Social preview cards, as a crawler fetches them. Reads every fixture image
 * from the QA gallery (/dev/social-previews) and checks what chat apps need:
 * the right type, 1200 x 630, at most 300 KB (WhatsApp drops bigger images),
 * cache headers, and noindex on person cards. A tampered address must never
 * draw: it redirects to the site default.
 *
 * Relative URLs and no API: the cards are sealed at build time from fixtures.
 * Plan: mono projects/social-previews/architecture.md, section 4.2 (E2E).
 */

import { expect, test, type APIRequestContext } from '@playwright/test'
import sharp from 'sharp'

const MAX_BYTES = 300 * 1000
// photo cards are JPEG, every other template a palette PNG (render-card.tsx CARD_FORMAT)
const PHOTO_TEMPLATES = new Set(['story', 'creator', 'merchant'])
const CACHE_CONTROL: Record<string, string> = {
    page: 'public, max-age=31536000, immutable',
    card: 'public, max-age=86400, s-maxage=86400',
}

type GalleryCard = { id: string; template: string; audience: string; src: string }

let cards: GalleryCard[] = []

test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage()
    await page.goto('/dev/social-previews')
    cards = await page.locator('img[data-id]').evaluateAll((images) =>
        images.map((img) => ({
            id: img.getAttribute('data-id') ?? '',
            template: img.getAttribute('data-template') ?? '',
            audience: img.getAttribute('data-audience') ?? '',
            src: img.getAttribute('src') ?? '',
        }))
    )
    await page.close()
})

const fetchCard = (request: APIRequestContext, src: string) => request.get(src, { maxRedirects: 0 })

test('the gallery lists every fixture with its template and audience', () => {
    expect(cards.length).toBeGreaterThan(0)
    for (const card of cards) {
        expect(card.id, 'data-id').not.toBe('')
        expect(card.template, `${card.id} data-template`).not.toBe('')
        expect(['page', 'card'], `${card.id} data-audience`).toContain(card.audience)
        expect(card.src, card.id).toMatch(new RegExp(`^/api/og/${card.audience}\\?t=[A-Za-z0-9_-]+$`))
    }
})

test('every card answers as a chat app needs it', async ({ request }) => {
    for (const card of cards) {
        const response = await fetchCard(request, card.src)
        const headers = response.headers()
        const body = await response.body()
        const format = PHOTO_TEMPLATES.has(card.template) ? 'jpeg' : 'png'

        expect(response.status(), card.id).toBe(200)
        expect(headers['content-type'], card.id).toBe(`image/${format}`)
        expect(body.length, `${card.id} bytes`).toBeLessThanOrEqual(MAX_BYTES)
        expect(await sharp(body).metadata(), card.id).toMatchObject({ format, width: 1200, height: 630 })
        // without an API the badge art cannot be read: the plain invite card answers, uncached
        const cacheControl =
            card.template === 'badge' ? [CACHE_CONTROL.card, 'no-store'] : [CACHE_CONTROL[card.audience]]
        expect(cacheControl, card.id).toContain(headers['cache-control'])
        if (card.audience === 'card') expect(headers['x-robots-tag'], card.id).toBe('noindex, nofollow')
    }
})

test('a tampered address redirects to the site default and is not cached', async ({ request }) => {
    const { src } = cards[0]
    const at = src.indexOf('t=') + 22
    const tampered = src.slice(0, at) + (src[at] === 'A' ? 'B' : 'A') + src.slice(at + 1)
    const response = await fetchCard(request, tampered)

    expect(response.status()).toBe(302)
    expect(response.headers()['location']).toMatch(/^\/api\/og\/page\?t=[A-Za-z0-9_-]+$/)
    expect(response.headers()['cache-control']).toBe('no-store')

    const fallback = await fetchCard(request, response.headers()['location'])
    expect(fallback.status()).toBe(200)
    expect(fallback.headers()['content-type']).toBe('image/png')
})

test('an unknown audience is not found', async ({ request }) => {
    const { src } = cards[0]
    const response = await fetchCard(request, src.replace(/^\/api\/og\/(page|card)/, '/api/og/other'))

    expect(response.status()).toBe(404)
})
