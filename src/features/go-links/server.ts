import { randomUUID } from 'node:crypto'

export const GO_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
    Vary: 'User-Agent',
}

/**
 * Automated crawlers, link-previewers, and headless HTTP clients.
 * Intentionally matches `telegrambot` (link previewer) rather than bare `telegram`,
 * so real visitors opening `/go/` links inside Telegram's in-app browser are counted.
 */
const AUTOMATED_UA_PATTERN =
    /bot|crawler|spider|preview|facebookexternalhit|whatsapp|telegrambot|embedly|headless|slackbot|discordbot|twitterbot|linkedinbot|applebot|bingpreview|curl\/|wget\/|python-requests|go-http-client/i

export function isAutomatedGoRequest(headers: Headers, method = 'GET'): boolean {
    if (method.toUpperCase() !== 'GET') return true
    const ua = headers.get('user-agent') ?? ''
    if (AUTOMATED_UA_PATTERN.test(ua)) return true
    const purpose = `${headers.get('purpose') ?? ''} ${headers.get('sec-purpose') ?? ''} ${headers.get('x-purpose') ?? ''}`
    if (/prefetch|prerender|preview/i.test(purpose)) return true
    if (headers.get('next-router-prefetch') !== null || headers.get('x-middleware-prefetch') !== null) return true
    return false
}

export function hasPrivacyOptOutHeader(headers: Headers): boolean {
    return headers.get('dnt') === '1' || headers.get('sec-gpc') === '1'
}

export interface GoLinkOpenedPayload {
    key: string
    destination: string
    contentHash: string
    requestOrigin: string
}

/**
 * Called only from Next's `after()`: browser 307 redirects never wait on PostHog.
 * Sends aggregate link-level properties only — zero click IDs, zero IP/UA, zero person profile.
 */
export async function captureGoLinkOpened(
    payload: GoLinkOpenedPayload,
    fetchImpl: typeof fetch = fetch
): Promise<void> {
    const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim()
    if (process.env.VERCEL_ENV !== 'production' || payload.requestOrigin !== 'https://peanut.me' || !posthogKey) {
        return
    }
    const resolved = new URL(payload.destination, 'https://peanut.me')
    const eventId = randomUUID()
    const utmSource = resolved.searchParams.get('utm_source')
    const utmMedium = resolved.searchParams.get('utm_medium')
    const utmCampaign = resolved.searchParams.get('utm_campaign')
    const utmContent = resolved.searchParams.get('utm_content')
    try {
        await fetchImpl('https://eu.i.posthog.com/i/v0/e/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(2000),
            body: JSON.stringify({
                api_key: posthogKey,
                uuid: eventId,
                timestamp: new Date().toISOString(),
                event: 'go_link_opened',
                distinct_id: `go-link:${eventId}`,
                properties: {
                    schema_version: 1,
                    go_key: payload.key,
                    destination_path: resolved.pathname,
                    content_hash: payload.contentHash,
                    ...(utmSource ? { utm_source: utmSource } : {}),
                    ...(utmMedium ? { utm_medium: utmMedium } : {}),
                    ...(utmCampaign ? { utm_campaign: utmCampaign } : {}),
                    ...(utmContent ? { utm_content: utmContent } : {}),
                    $process_person_profile: false,
                    $geoip_disable: true,
                },
            }),
        })
    } catch {
        // Best-effort aggregate telemetry; never retry or retain visitor data.
    }
}
