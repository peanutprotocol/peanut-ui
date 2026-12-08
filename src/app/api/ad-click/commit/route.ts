import { PEANUT_API_URL } from '@/constants/general.consts'
import {
    GO_CLICK_COOKIE_NAME,
    formatClearAdClickCookie,
    formatClearAdClickHintCookie,
    readCookieValue,
    verifyAdClickCookie,
} from '@/utils/ad-click-cookie'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const COMMIT_HEADERS: Readonly<Record<string, string>> = {
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ISO2_PATTERN = /^[A-Z]{2}$/
const MAX_BODY_BYTES = 512

/**
 * Uses the edge-verified client IP: prefers `x-real-ip` / `x-vercel-forwarded-for`,
 * falling back to the LAST (edge-appended) entry of `x-forwarded-for` so a caller
 * cannot spoof the first entry.
 */
function extractClientIp(headers: Headers): string | undefined {
    const direct = headers.get('x-real-ip')?.trim() || headers.get('x-vercel-forwarded-for')?.split(',').pop()?.trim()
    if (direct && direct.length <= 64) return direct
    const xff = headers.get('x-forwarded-for')
    const last = xff?.split(',').pop()?.trim()
    return last && last.length <= 64 ? last : undefined
}

function extractCountry(headers: Headers): string | null {
    const raw = (headers.get('x-vercel-ip-country') ?? headers.get('cf-ipcountry') ?? '').trim().toUpperCase()
    return ISO2_PATTERN.test(raw) ? raw : null
}

async function readJourneyId(request: Request): Promise<string | null> {
    const contentType = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return null
    const declaredLen = Number(request.headers.get('content-length'))
    if (Number.isFinite(declaredLen) && declaredLen > MAX_BODY_BYTES) return null
    const reader = request.body?.getReader()
    if (!reader) return null
    const chunks: Uint8Array[] = []
    let total = 0
    try {
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            total += value.byteLength
            if (total > MAX_BODY_BYTES) {
                await reader.cancel()
                return null
            }
            chunks.push(value)
        }
        const merged = new Uint8Array(total)
        let offset = 0
        for (const chunk of chunks) {
            merged.set(chunk, offset)
            offset += chunk.byteLength
        }
        const parsed = JSON.parse(new TextDecoder().decode(merged)) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
        const journeyId = (parsed as Record<string, unknown>).journeyId
        return typeof journeyId === 'string' && UUID_PATTERN.test(journeyId) ? journeyId : null
    } catch {
        return null
    }
}

export async function POST(request: Request): Promise<Response> {
    const requestUrl = new URL(request.url)
    const requestOrigin = request.headers.get('origin')
    const isSecure = requestUrl.protocol === 'https:' || process.env.NODE_ENV === 'production'
    const headers = new Headers(COMMIT_HEADERS)
    headers.append('Set-Cookie', formatClearAdClickCookie(isSecure))
    headers.append('Set-Cookie', formatClearAdClickHintCookie(isSecure))

    if (requestOrigin !== requestUrl.origin) {
        return new Response(null, { status: 403, headers })
    }

    if (process.env.GO_CLICK_CAPTURE !== 'true') {
        return new Response(null, { status: 204, headers })
    }

    const secret = process.env.AD_CLICK_INTERNAL_SECRET?.trim()
    if (!secret || !PEANUT_API_URL) {
        return new Response(null, { status: 204, headers })
    }

    const rawCookie = readCookieValue(request.headers.get('cookie'), GO_CLICK_COOKIE_NAME)
    const click = verifyAdClickCookie(rawCookie, secret)
    if (!click) {
        return new Response(null, { status: 204, headers })
    }

    const journeyId = await readJourneyId(request)
    if (!journeyId) {
        return new Response(null, { status: 400, headers })
    }

    const country = extractCountry(request.headers)
    const privacyOptOut = request.headers.get('dnt') === '1' || request.headers.get('sec-gpc') === '1'
    if (!country || privacyOptOut) {
        return new Response(null, { status: 204, headers })
    }

    const ipAddress = extractClientIp(request.headers)
    const userAgent = request.headers.get('user-agent')?.slice(0, 512) || undefined

    try {
        await fetch(`${PEANUT_API_URL}/app-events/click`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-internal-ad-click-secret': secret,
            },
            signal: AbortSignal.timeout(3000),
            body: JSON.stringify({
                journeyId,
                platform: click.p,
                clickIdType: click.t,
                clickId: click.c,
                clickedAt: new Date(click.at).toISOString(),
                landingPath: click.path,
                country,
                privacyOptOut: false,
                ...(ipAddress ? { ipAddress } : {}),
                ...(userAgent ? { userAgent } : {}),
            }),
        })
    } catch {
        // Best-effort commit: never surface internal API failures or secrets to the browser.
    }

    return new Response(null, { status: 204, headers })
}

function methodNotAllowed(): Response {
    return new Response(null, { status: 405, headers: { ...COMMIT_HEADERS, Allow: 'POST' } })
}

export {
    methodNotAllowed as GET,
    methodNotAllowed as HEAD,
    methodNotAllowed as PUT,
    methodNotAllowed as PATCH,
    methodNotAllowed as DELETE,
}
