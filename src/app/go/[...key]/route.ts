import { after } from 'next/server'
import { mergeGoDestination, resolveGoRedirectWithMeta } from '@/features/go-links/go-map'
import {
    GO_RESPONSE_HEADERS,
    captureGoLinkOpened,
    hasPrivacyOptOutHeader,
    isAutomatedGoRequest,
} from '@/features/go-links/server'
import {
    extractSupportedClickId,
    formatAdClickHintSetCookie,
    formatAdClickSetCookie,
    signAdClickCookie,
} from '@/utils/ad-click-cookie'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function buildRedirectResponse(request: Request, segments: string[], method: 'GET' | 'HEAD'): Response {
    const resolved = resolveGoRedirectWithMeta(segments)
    if (!resolved) {
        return new Response(null, { status: 404, headers: GO_RESPONSE_HEADERS })
    }

    const requestUrl = new URL(request.url)
    const destination = mergeGoDestination(resolved.destination, requestUrl.searchParams)
    const headers = new Headers(GO_RESPONSE_HEADERS)
    headers.set('Location', destination)

    if (method === 'GET' && !isAutomatedGoRequest(request.headers, 'GET') && !hasPrivacyOptOutHeader(request.headers)) {
        const requestOrigin = requestUrl.origin
        after(() =>
            captureGoLinkOpened({
                key: resolved.key,
                destination,
                contentHash: resolved.contentHash,
                requestOrigin,
            })
        )

        if (process.env.GO_CLICK_CAPTURE === 'true') {
            const secret = process.env.AD_CLICK_INTERNAL_SECRET?.trim()
            const click = secret ? extractSupportedClickId(requestUrl.searchParams) : null
            if (secret && click) {
                const landingPath = new URL(destination, 'https://peanut.me').pathname
                const signed = signAdClickCookie(
                    {
                        p: click.platform,
                        t: click.clickIdType,
                        c: click.clickId,
                        at: Date.now(),
                        path: landingPath,
                    },
                    secret
                )
                if (signed) {
                    const isSecure = requestUrl.protocol === 'https:' || process.env.NODE_ENV === 'production'
                    headers.append('Set-Cookie', formatAdClickSetCookie(signed, isSecure))
                    headers.append('Set-Cookie', formatAdClickHintSetCookie(isSecure))
                }
            }
        }
    }

    return new Response(null, { status: 307, headers })
}

export async function GET(request: Request, context: { params: Promise<{ key: string[] }> }): Promise<Response> {
    const { key } = await context.params
    return buildRedirectResponse(request, key, 'GET')
}

export async function HEAD(request: Request, context: { params: Promise<{ key: string[] }> }): Promise<Response> {
    const { key } = await context.params
    return buildRedirectResponse(request, key, 'HEAD')
}
