/**
 * Server-only receiver for Apple SKAdNetwork 4 and AdAttributionKit postback copies.
 *
 * Apple sends developer copies to:
 * - SKAdNetwork: `POST /.well-known/skadnetwork/report-attribution`
 *   (configured via `NSAdvertisingAttributionReportEndpoint = https://peanut.me`)
 * - AdAttributionKit: `POST /.well-known/appattribution/report-attribution`
 *   (configured via `AttributionCopyEndpoint = https://peanut.me`, JSON `{ "jws-string": "<ES256 JWS>" }`)
 *
 * Both endpoints cryptographically verify Apple's NIST P-256 signature before emitting
 * anonymous PostHog telemetry (`$process_person_profile: false`, `$geoip_disable: true`)
 * so unauthenticated internet requests cannot forge attribution counts.
 */
import crypto from 'node:crypto'
import { after, NextResponse } from 'next/server'

export type AttributionPostbackScheme = 'skadnetwork' | 'adattributionkit'

export const PEANUT_IOS_APP_ID = 6786373552
const MAX_BODY_BYTES = 4096
const INVISIBLE_SEPARATOR = '\u2063'

/**
 * Apple's official NIST P-256 SPKI public key (base64 DER) for verifying production
 * SKAdNetwork (2.1–4.x) and AdAttributionKit (`kid: apple-cas-identifier/0`) postbacks.
 * Sources:
 * - https://developer.apple.com/documentation/storekit/verifying-an-install-validation-postback
 * - https://developer.apple.com/documentation/adattributionkit/verifying-a-postback
 */
export const APPLE_PRODUCTION_P256_PUBLIC_KEY_B64 =
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEWdp8GPcGqmhgzEFj9Z2nSpQVddayaPe4FMzqM9wib1+aHaaIzoHoLN9zW4K8y4SPykE3YVK3sVqW6Af0lfx3gg=='

export interface NormalizedAttributionPostback {
    scheme: AttributionPostbackScheme
    version: string
    transactionId: string
    adNetworkId: string
    sourceIdentifier: string | null
    conversionValue: number | null
    coarseConversionValue: 'low' | 'medium' | 'high' | null
    postbackSequenceIndex: number | null
    didWin: boolean | null
    redownload: boolean | null
    fidelityType: number | null
    conversionType: string | null
    marketplaceIdentifier: string | null
}

function asNonEmptyString(v: unknown, maxLen = 128): string | null {
    if (typeof v !== 'string') return null
    const trimmed = v.trim()
    if (!trimmed || trimmed.length > maxLen) return null
    return trimmed
}

function asIntInRange(v: unknown, min: number, max: number): number | null {
    if (typeof v !== 'number' || !Number.isInteger(v)) return null
    if (v < min || v > max) return null
    return v
}

function asCoarse(v: unknown): 'low' | 'medium' | 'high' | null {
    return v === 'low' || v === 'medium' || v === 'high' ? v : null
}

function matchesPeanutAppId(v: unknown): boolean {
    if (typeof v === 'number') return v === PEANUT_IOS_APP_ID
    if (typeof v === 'string') return v.trim() === String(PEANUT_IOS_APP_ID)
    return false
}

function publicKeyFromBase64Der(keyB64: string): crypto.KeyObject {
    return crypto.createPublicKey({
        key: Buffer.from(keyB64, 'base64'),
        format: 'der',
        type: 'spki',
    })
}

let cachedApplePublicKey: crypto.KeyObject | null = null

function resolvePublicKey(overrideB64?: string): crypto.KeyObject {
    if (overrideB64) return publicKeyFromBase64Der(overrideB64)
    if (!cachedApplePublicKey) {
        cachedApplePublicKey = publicKeyFromBase64Der(APPLE_PRODUCTION_P256_PUBLIC_KEY_B64)
    }
    return cachedApplePublicKey
}

/**
 * Reconstructs Apple's UTF-8 `\u2063`-delimited string for SKAdNetwork signature verification.
 * Excludes `conversion-value`, `coarse-conversion-value`, and `attribution-signature` per Apple spec.
 */
export function buildSkanSignedString(payload: Record<string, unknown>): string | null {
    const version = asNonEmptyString(payload['version'], 16)
    const adNetworkId = asNonEmptyString(payload['ad-network-id'], 128)
    const transactionId = asNonEmptyString(payload['transaction-id'], 128)
    const redownload = payload['redownload']
    const fidelityType = asIntInRange(payload['fidelity-type'], 0, 1)
    if (!version || !adNetworkId || !transactionId || typeof redownload !== 'boolean' || fidelityType === null) {
        return null
    }
    if (!matchesPeanutAppId(payload['app-id'])) return null

    const sourceAppId = payload['source-app-id']
    const sourceDomain = payload['source-domain']
    const optionalSource: string[] = []
    if (sourceAppId !== undefined) {
        if (typeof sourceAppId !== 'number' && typeof sourceAppId !== 'string') return null
        optionalSource.push(String(sourceAppId))
    } else if (sourceDomain !== undefined) {
        const domain = asNonEmptyString(sourceDomain, 255)
        if (!domain) return null
        optionalSource.push(domain)
    }

    if (version.startsWith('4.')) {
        const sourceId = asNonEmptyString(payload['source-identifier'], 16)
        const didWin = payload['did-win']
        const seq = asIntInRange(payload['postback-sequence-index'], 0, 2)
        if (!sourceId || typeof didWin !== 'boolean' || seq === null) return null
        return [
            version,
            adNetworkId,
            sourceId,
            String(PEANUT_IOS_APP_ID),
            transactionId,
            String(redownload),
            ...optionalSource,
            String(fidelityType),
            String(didWin),
            String(seq),
        ].join(INVISIBLE_SEPARATOR)
    }

    if (version === '3.0' || version === '2.2') {
        const campaignId = asIntInRange(payload['campaign-id'], 0, 9999)
        if (campaignId === null) return null
        const parts = [
            version,
            adNetworkId,
            String(campaignId),
            String(PEANUT_IOS_APP_ID),
            transactionId,
            String(redownload),
            ...optionalSource,
            String(fidelityType),
        ]
        if (version === '3.0') {
            if (typeof payload['did-win'] !== 'boolean') return null
            parts.push(String(payload['did-win']))
        }
        return parts.join(INVISIBLE_SEPARATOR)
    }

    return null
}

/** Verifies an Apple SKAdNetwork 2.2/3.0/4.x JSON postback and its ECDSA P-256 signature. */
export function verifySkanPostback(raw: unknown, publicKeyB64?: string): NormalizedAttributionPostback | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const obj = raw as Record<string, unknown>
    const signatureB64 = asNonEmptyString(obj['attribution-signature'], 512)
    if (!signatureB64) return null

    const signedString = buildSkanSignedString(obj)
    if (!signedString) return null

    try {
        const key = resolvePublicKey(publicKeyB64)
        const signature = Buffer.from(signatureB64, 'base64')
        if (signature.length === 0) return null
        const valid = crypto.verify(
            'sha256',
            new Uint8Array(Buffer.from(signedString, 'utf8')),
            { key, dsaEncoding: 'der' },
            new Uint8Array(signature)
        )
        if (!valid) return null
    } catch {
        return null
    }

    const version = asNonEmptyString(obj['version'], 16)!
    const adNetworkId = asNonEmptyString(obj['ad-network-id'], 128)!
    const transactionId = asNonEmptyString(obj['transaction-id'], 128)!
    const sourceIdentifier =
        asNonEmptyString(obj['source-identifier'], 16) ??
        (typeof obj['campaign-id'] === 'number' ? String(obj['campaign-id']) : null)

    return {
        scheme: 'skadnetwork',
        version,
        transactionId,
        adNetworkId,
        sourceIdentifier,
        conversionValue: asIntInRange(obj['conversion-value'], 0, 63),
        coarseConversionValue: asCoarse(obj['coarse-conversion-value']),
        postbackSequenceIndex: asIntInRange(obj['postback-sequence-index'], 0, 2),
        didWin: typeof obj['did-win'] === 'boolean' ? obj['did-win'] : null,
        redownload: typeof obj['redownload'] === 'boolean' ? obj['redownload'] : null,
        fidelityType: asIntInRange(obj['fidelity-type'], 0, 1),
        conversionType: null,
        marketplaceIdentifier: null,
    }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
    try {
        const parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'))
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null
    } catch {
        return null
    }
}

/**
 * Verifies an Apple AdAttributionKit postback stanza (`{ "jws-string": "<ES256 JWS>" }`)
 * using Apple's NIST P-256 public key and validates `advertised-item-identifier`.
 */
export function verifyAdAttributionKitPostback(
    raw: unknown,
    publicKeyB64?: string
): NormalizedAttributionPostback | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const rawObj = raw as Record<string, unknown>
    const jwsString = asNonEmptyString(rawObj['jws-string'], MAX_BODY_BYTES)
    if (!jwsString) return null

    const segments = jwsString.split('.')
    if (segments.length !== 3 || segments.some((s) => !s)) return null
    const [headerB64, payloadB64, sigB64] = segments

    const header = decodeBase64UrlJson(headerB64)
    if (!header || header['alg'] !== 'ES256') return null

    try {
        const key = resolvePublicKey(publicKeyB64)
        const signature = Buffer.from(sigB64, 'base64url')
        if (signature.length !== 64) return null
        const valid = crypto.verify(
            'sha256',
            new Uint8Array(Buffer.from(`${headerB64}.${payloadB64}`, 'ascii')),
            { key, dsaEncoding: 'ieee-p1363' },
            new Uint8Array(signature)
        )
        if (!valid) return null
    } catch {
        return null
    }

    const payload = decodeBase64UrlJson(payloadB64)
    if (!payload) return null
    if (!matchesPeanutAppId(payload['advertised-item-identifier'])) return null

    const postbackId = asNonEmptyString(payload['postback-identifier'], 128)
    const adNetworkId = asNonEmptyString(payload['ad-network-identifier'], 128)
    const didWin = payload['did-win']
    if (!postbackId || !adNetworkId || typeof didWin !== 'boolean') return null

    // Per Apple AdAttributionKit spec, conversion-value and coarse-conversion-value live on
    // the outer JSON stanza (unsigned), NOT inside the JWS payload.
    return {
        scheme: 'adattributionkit',
        version: asNonEmptyString(payload['version'], 16) ?? 'aak',
        transactionId: postbackId,
        adNetworkId,
        sourceIdentifier: asNonEmptyString(payload['source-identifier'], 16),
        conversionValue: asIntInRange(rawObj['conversion-value'], 0, 63),
        coarseConversionValue: asCoarse(rawObj['coarse-conversion-value']),
        postbackSequenceIndex: asIntInRange(payload['postback-sequence-index'], 0, 2),
        didWin,
        redownload: typeof payload['redownload'] === 'boolean' ? payload['redownload'] : null,
        fidelityType: null,
        conversionType: asNonEmptyString(payload['conversion-type'], 32),
        marketplaceIdentifier: asNonEmptyString(payload['marketplace-identifier'], 128),
    }
}

/**
 * Deterministic RFC 4122 UUID derived from `(scheme, transactionId)` so Apple retries
 * of the same signed postback emit the same PostHog `uuid` for deduplication.
 */
export function deterministicPostbackUuid(scheme: AttributionPostbackScheme, transactionId: string): string {
    const hash = crypto.createHash('sha256').update(`peanut:postback:${scheme}:${transactionId}`).digest()
    hash[6] = (hash[6] & 0x0f) | 0x50 // version 5
    hash[8] = (hash[8] & 0x3f) | 0x80 // RFC 4122 variant
    const hex = hash.subarray(0, 16).toString('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

export function buildPostHogCaptureBody(
    apiKey: string,
    postback: NormalizedAttributionPostback
): Record<string, unknown> {
    return {
        api_key: apiKey,
        uuid: deterministicPostbackUuid(postback.scheme, postback.transactionId),
        event: 'skan_postback_received',
        distinct_id: `skan:${postback.transactionId}`,
        properties: {
            $process_person_profile: false,
            $geoip_disable: true,
            scheme: postback.scheme,
            postback_id: postback.transactionId,
            version: postback.version,
            ad_network_id: postback.adNetworkId,
            source_identifier: postback.sourceIdentifier,
            conversion_value: postback.conversionValue,
            coarse_conversion_value: postback.coarseConversionValue,
            // Apple excludes conversion values from both SKAN and AdAttributionKit signatures.
            conversion_value_authenticated: false,
            postback_sequence_index: postback.postbackSequenceIndex,
            did_win: postback.didWin,
            redownload: postback.redownload,
            fidelity_type: postback.fidelityType,
            conversion_type: postback.conversionType,
            marketplace_identifier: postback.marketplaceIdentifier,
        },
    }
}

async function emitPostbackToPostHog(
    postback: NormalizedAttributionPostback,
    fetchImpl: typeof fetch = fetch
): Promise<void> {
    const apiKey = process.env.NEXT_PUBLIC_POSTHOG_KEY
    const host = (process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com').replace(/\/$/, '')
    if (!apiKey) return

    try {
        await fetchImpl(`${host}/capture/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildPostHogCaptureBody(apiKey, postback)),
            signal: AbortSignal.timeout(4000),
        })
    } catch {
        // Never fail Apple's postback acknowledgement on telemetry transport errors.
    }
}

export async function handleAttributionPostback(
    request: Request,
    scheme: AttributionPostbackScheme,
    deps?: {
        publicKeyB64?: string
        emit?: (postback: NormalizedAttributionPostback) => Promise<void>
        schedule?: (fn: () => Promise<void>) => void
    }
): Promise<NextResponse> {
    let rawText: string
    try {
        rawText = await request.text()
    } catch {
        return NextResponse.json({ error: 'invalid_body' }, { status: 400 })
    }
    if (!rawText || Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
        return NextResponse.json({ error: 'invalid_body' }, { status: 400 })
    }

    let parsed: unknown
    try {
        parsed = JSON.parse(rawText)
    } catch {
        return NextResponse.json({ error: 'invalid_json' }, { status: 400 })
    }

    const postback =
        scheme === 'skadnetwork'
            ? verifySkanPostback(parsed, deps?.publicKeyB64)
            : verifyAdAttributionKitPostback(parsed, deps?.publicKeyB64)
    if (!postback) {
        return NextResponse.json({ error: 'invalid_postback' }, { status: 400 })
    }

    const emitFn = deps?.emit ?? ((p) => emitPostbackToPostHog(p))
    if (deps?.schedule) {
        deps.schedule(() => emitFn(postback))
    } else {
        try {
            after(() => emitFn(postback))
        } catch {
            // Outside Next.js request lifecycle (e.g. unit tests calling POST directly).
            await emitFn(postback)
        }
    }

    return NextResponse.json({ ok: true }, { status: 200, headers: { 'Cache-Control': 'no-store' } })
}
