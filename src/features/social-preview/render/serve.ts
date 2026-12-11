import { captureException } from '@sentry/nextjs'
import { unreadableCard } from '../kinds/default'
import { openCard } from '../seal'
import { cardImageUrl } from '../social-preview'
import type { Audience } from '../types'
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
        const response = await renderCard(spec)
        response.headers.set('Cache-Control', CACHE_CONTROL[audience])
        return response
    } catch (error) {
        captureException(error, { tags: { feature: 'social-preview', template: spec.t } })
        // the default card itself failed: redirecting would loop
        if (`${url.pathname}${url.search}` === defaultCardUrl()) return new Response(null, { status: 500 })
        return redirectToDefault()
    }
}

const redirectToDefault = () =>
    new Response(null, { status: 302, headers: { Location: defaultCardUrl(), 'Cache-Control': 'no-store' } })
