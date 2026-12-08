import { randomUUID } from 'node:crypto'
import { IOS_APP_STORE_ID } from '@/constants/migration.consts'

export const SKAN_POSTBACK_HEADERS: Readonly<Record<string, string>> = {
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
}

const MAX_POSTBACK_BYTES = 4096
const PEANUT_APP_ID = Number(IOS_APP_STORE_ID)

export type SkanPostbackKind = 'skadnetwork' | 'adattributionkit'

export interface ParsedSkanPostback {
    kind: SkanPostbackKind
    version: string
    adNetworkId: string | null
    sourceIdentifier: string | null
    campaignId: number | null
    transactionId: string
    fineValue: number | null
    coarseValue: 'low' | 'medium' | 'high' | null
    postbackSequenceIndex: number | null
    didWin: boolean | null
    fidelityType: number | null
    redownload: boolean | null
    sourceDomain: string | null
}

function cleanShortString(value: unknown, maxLen: number): string | null {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    if (!trimmed || trimmed.length > maxLen) return null
    return trimmed
}

function cleanBoundedInt(value: unknown, min: number, max: number): number | null {
    if (typeof value !== 'number' || !Number.isInteger(value)) return null
    return value >= min && value <= max ? value : null
}

/**
 * Parses and validates an Apple SKAdNetwork 4 or AdAttributionKit winning-postback copy.
 * Strictly validates `app-id` when present (must match Peanut's App Store ID `6786373552`)
 * and extracts only Apple's aggregate, non-PII attribution fields.
 */
export function parseSkanPostbackPayload(value: unknown, kind: SkanPostbackKind): ParsedSkanPostback | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const body = value as Record<string, unknown>

    // Apple sends numeric app-id on SKAdNetwork and marketplace-item-id/app-id on AdAttributionKit.
    if (body['app-id'] !== undefined) {
        const appId = typeof body['app-id'] === 'string' ? Number(body['app-id']) : body['app-id']
        if (appId !== PEANUT_APP_ID) return null
    }

    const version = cleanShortString(body.version, 16)
    if (!version) return null

    const transactionId = cleanShortString(body['transaction-id'] ?? body.postbackIdentifier, 128) ?? randomUUID()
    const adNetworkId = cleanShortString(body['ad-network-id'] ?? body.adNetworkIdentifier, 128)
    const sourceIdentifier = cleanShortString(
        body['source-identifier'] !== undefined ? String(body['source-identifier']) : undefined,
        16
    )
    const campaignId = cleanBoundedInt(body['campaign-id'], 0, 100)
    const fineValue = cleanBoundedInt(body['conversion-value'] ?? body.fineConversionValue, 0, 63)

    const rawCoarse = cleanShortString(body['coarse-conversion-value'] ?? body.coarseConversionValue, 16)?.toLowerCase()
    const coarseValue = rawCoarse === 'low' || rawCoarse === 'medium' || rawCoarse === 'high' ? rawCoarse : null

    const postbackSequenceIndex = cleanBoundedInt(body['postback-sequence-index'] ?? body.postbackSequenceIndex, 0, 2)
    const didWin = typeof body['did-win'] === 'boolean' ? body['did-win'] : null
    const fidelityType = cleanBoundedInt(body['fidelity-type'], 0, 1)
    const redownload = typeof body.redownload === 'boolean' ? body.redownload : null
    const sourceDomain = cleanShortString(body['source-domain'], 255)

    return {
        kind,
        version,
        adNetworkId,
        sourceIdentifier,
        campaignId,
        transactionId,
        fineValue,
        coarseValue,
        postbackSequenceIndex,
        didWin,
        fidelityType,
        redownload,
        sourceDomain,
    }
}

export async function readSkanPostbackBody(request: Request): Promise<{ status: number; value?: unknown }> {
    const contentType = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return { status: 400 }
    const declaredLen = Number(request.headers.get('content-length'))
    if (Number.isFinite(declaredLen) && declaredLen > MAX_POSTBACK_BYTES) return { status: 413 }
    const reader = request.body?.getReader()
    if (!reader) return { status: 400 }
    const chunks: Uint8Array[] = []
    let total = 0
    try {
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            total += value.byteLength
            if (total > MAX_POSTBACK_BYTES) {
                await reader.cancel()
                return { status: 413 }
            }
            chunks.push(value)
        }
        const merged = new Uint8Array(total)
        let offset = 0
        for (const chunk of chunks) {
            merged.set(chunk, offset)
            offset += chunk.byteLength
        }
        return { status: 200, value: JSON.parse(new TextDecoder().decode(merged)) }
    } catch {
        return { status: 400 }
    }
}

/**
 * Forwards an aggregate, anonymous `skan_postback_received` event to PostHog inside `after()`.
 * Never retains IP/UA or creates a PostHog person profile.
 */
export async function captureSkanPostback(
    postback: ParsedSkanPostback,
    requestOrigin: string,
    fetchImpl: typeof fetch = fetch
): Promise<void> {
    const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim()
    if (process.env.VERCEL_ENV !== 'production' || requestOrigin !== 'https://peanut.me' || !posthogKey) {
        return
    }
    try {
        await fetchImpl('https://eu.i.posthog.com/i/v0/e/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(2000),
            body: JSON.stringify({
                api_key: posthogKey,
                uuid: randomUUID(),
                timestamp: new Date().toISOString(),
                event: 'skan_postback_received',
                distinct_id: `skan:${postback.transactionId}`,
                properties: {
                    schema_version: 1,
                    skan_kind: postback.kind,
                    skan_version: postback.version,
                    ...(postback.adNetworkId ? { ad_network_id: postback.adNetworkId } : {}),
                    ...(postback.sourceIdentifier ? { source_identifier: postback.sourceIdentifier } : {}),
                    ...(postback.campaignId !== null ? { campaign_id: postback.campaignId } : {}),
                    ...(postback.fineValue !== null ? { fine_conversion_value: postback.fineValue } : {}),
                    ...(postback.coarseValue ? { coarse_conversion_value: postback.coarseValue } : {}),
                    ...(postback.postbackSequenceIndex !== null
                        ? { postback_sequence_index: postback.postbackSequenceIndex }
                        : {}),
                    ...(postback.didWin !== null ? { did_win: postback.didWin } : {}),
                    ...(postback.fidelityType !== null ? { fidelity_type: postback.fidelityType } : {}),
                    ...(postback.redownload !== null ? { redownload: postback.redownload } : {}),
                    ...(postback.sourceDomain ? { source_domain: postback.sourceDomain } : {}),
                    $process_person_profile: false,
                    $geoip_disable: true,
                },
            }),
        })
    } catch {
        // Best-effort aggregate telemetry; Apple expects 200 regardless.
    }
}
