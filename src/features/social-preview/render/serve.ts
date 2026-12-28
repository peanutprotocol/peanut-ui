import { captureException } from '@sentry/nextjs'
import { unreadableCard } from '../kinds/default'
import { openCard } from '../seal'
import { cardImageUrl } from '../social-preview'
import type { Audience, CardSpec } from '../types'
import { loadBadgeArt } from './art'
import { renderCard } from './render-card'

/*
 * The body of /api/og/[audience]. It draws only specs it can open: a token it
 * did not seal, or a card that fails to draw, gets a redirect to the sealed
 * English site default. It never draws text it cannot verify (bug 1).
 */

// page cards never change for a token; person cards are re-read daily.
// The noindex header for /api/og/card comes from the route policy.
const CACHE_CONTROL: Record<Audience, string> = {
    page: 'public, max-age=31536000, immutable',
    card: 'public, max-age=86400, s-maxage=86400',
}

const isAudience = (value: string): value is Audience => value === 'page' || value === 'card'

let fallbackUrl: string | null = null
const defaultCardUrl = () => (fallbackUrl ??= cardImageUrl(unreadableCard().spec))

export async function renderSealedCard(
    req: Request,
    { params }: { params: Promise<{ audience: string }> }
): Promise<Response> {
    const { audience } = await params
    // /api/og/marketing drew headlines from the query string until sp3. Shares
    // cached before then still point at it: give them the site default, never their text.
    if (audience === 'marketing') return redirectToDefault()
    if (!isAudience(audience)) return new Response(null, { status: 404 })

    const url = new URL(req.url)
    const spec = openCard(url.searchParams.get('t') ?? '', audience)
    if (!spec) return redirectToDefault()

    try {
        return await draw(spec, CACHE_CONTROL[audience])
    } catch (error) {
        captureException(error, { tags: { feature: 'social-preview', template: spec.t } })
        // the default card itself failed: redirecting would loop
        // (its address is absolute on PR previews)
        if (url.search === new URL(defaultCardUrl(), url).search) return new Response(null, { status: 500 })
        return redirectToDefault()
    }
}

async function draw(spec: CardSpec, cacheControl: string): Promise<Response> {
    if (spec.t === 'badge') {
        try {
            await loadBadgeArt(spec.badgeArt)
        } catch (error) {
            captureException(error, { tags: { feature: 'social-preview', template: spec.t } })
            // uncached, so the badge shows as soon as its art can be read again
            return draw(spec.fallback, 'no-store')
        }
    }
    const response = await renderCard(spec)
    response.headers.set('Cache-Control', cacheControl)
    return response
}

const redirectToDefault = () =>
    new Response(null, { status: 302, headers: { Location: defaultCardUrl(), 'Cache-Control': 'no-store' } })
