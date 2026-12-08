import { after } from 'next/server'
import {
    SKAN_POSTBACK_HEADERS,
    captureSkanPostback,
    parseSkanPostbackPayload,
    readSkanPostbackBody,
} from '@/utils/skan-postback-receiver'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: Request): Promise<Response> {
    const body = await readSkanPostbackBody(request)
    if (body.status !== 200) {
        return new Response(null, { status: body.status, headers: SKAN_POSTBACK_HEADERS })
    }
    const postback = parseSkanPostbackPayload(body.value, 'adattributionkit')
    if (!postback) {
        return new Response(null, { status: 400, headers: SKAN_POSTBACK_HEADERS })
    }
    const requestOrigin = new URL(request.url).origin
    after(() => captureSkanPostback(postback, requestOrigin))
    return new Response(null, { status: 200, headers: SKAN_POSTBACK_HEADERS })
}

function methodNotAllowed(): Response {
    return new Response(null, { status: 405, headers: { ...SKAN_POSTBACK_HEADERS, Allow: 'POST' } })
}

export {
    methodNotAllowed as GET,
    methodNotAllowed as HEAD,
    methodNotAllowed as PUT,
    methodNotAllowed as PATCH,
    methodNotAllowed as DELETE,
}
