/**
 * Apple AdAttributionKit postback-copy receiver.
 * With `AttributionCopyEndpoint = https://peanut.me`, Apple POSTs a JSON stanza
 * containing `{ "jws-string": "<ES256 JWS>" }` to `/.well-known/appattribution/report-attribution`.
 * Source: https://developer.apple.com/documentation/adattributionkit/configuring-an-advertised-app
 */
import { handleAttributionPostback } from '@/utils/skan-postback-receiver'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
    return handleAttributionPostback(request, 'adattributionkit')
}
