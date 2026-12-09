/**
 * Apple SKAdNetwork 4 postback-copy receiver.
 * With `NSAdvertisingAttributionReportEndpoint = https://peanut.me`, Apple POSTs
 * signed install-validation postbacks to `/.well-known/skadnetwork/report-attribution`.
 */
import { handleAttributionPostback } from '@/utils/skan-postback-receiver'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
    return handleAttributionPostback(request, 'skadnetwork')
}
