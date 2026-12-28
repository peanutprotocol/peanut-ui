/** @jest-environment node */
import { openCard } from '@/features/social-preview/seal'
import { getMarketingQrRegistration, parseMarketingQrQuery } from '../contract'
import { renderMarketingQrHandoff } from '../handoff'

async function metaTags(placement: string): Promise<Record<string, string>> {
    const registration = getMarketingQrRegistration(placement)!
    const attribution = parseMarketingQrQuery(registration, new URLSearchParams())
    const { html } = await renderMarketingQrHandoff(registration, attribution, false)
    const head = html.slice(0, html.indexOf('</head>'))
    return Object.fromEntries(
        [...head.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)">/g)].map(([, key, value]) => [
            key,
            value.replace(/&amp;/g, '&'),
        ])
    )
}

describe('marketing QR handoff link preview', () => {
    it.each([
        ['home-hero-en', 'en'],
        ['home-hero-es-ar', 'es-AR'],
        ['home-hero-pt-br', 'pt-BR'],
    ])('%s carries the site default card in its language, with absolute image URLs', async (placement, locale) => {
        const tags = await metaTags(placement)

        expect(tags['og:image']).toMatch(/^https:\/\//)
        expect(tags['twitter:image']).toMatch(/^https:\/\//)
        expect(tags['twitter:image']).toBe(tags['og:image'])
        expect(tags['twitter:title']).toBe(tags['og:title'])
        expect(tags['twitter:description']).toBe(tags['og:description'])
        expect(tags['twitter:card']).toBe('summary_large_image')
        expect(tags['og:title']).toBe('Peanut')
        expect(tags['og:description']).toBeTruthy()

        const url = new URL(tags['og:image'])
        expect(url.pathname).toBe('/api/og/page')
        expect(openCard(url.searchParams.get('t')!, 'page')).toMatchObject({ t: 'default', locale })
    })
})
