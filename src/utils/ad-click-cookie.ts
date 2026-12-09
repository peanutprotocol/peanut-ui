import { createHmac, timingSafeEqual } from 'node:crypto'

export const GO_CLICK_COOKIE_NAME = 'peanut_ad_click'
/** Non-HttpOnly 1-bit companion flag so landing pages only call /api/ad-click/commit when a click cookie exists. Holds zero click ID or PII. */
export const GO_CLICK_HINT_COOKIE_NAME = 'peanut_ad_click_hint'
export const GO_CLICK_COOKIE_TTL_SECONDS = 600
const MAX_CLOCK_SKEW_MS = 60_000
const MAX_CLICK_ID_LENGTH = 256
const MAX_LANDING_PATH_LENGTH = 512

export type SupportedAdClickPlatform = 'meta' | 'x' | 'reddit'
export type SupportedAdClickIdType = 'fbclid' | 'twclid' | 'rdt_cid'

const PLATFORM_CLICK_ID_TYPE: Readonly<Record<SupportedAdClickPlatform, SupportedAdClickIdType>> = {
    meta: 'fbclid',
    x: 'twclid',
    reddit: 'rdt_cid',
}

export interface AdClickCookiePayload {
    /** Ad platform (`meta`, `x`, or `reddit`). */
    p: SupportedAdClickPlatform
    /** Click identifier parameter name (`fbclid`, `twclid`, or `rdt_cid`). */
    t: SupportedAdClickIdType
    /** Raw click ID value (case-preserved verbatim for Meta `fbc` / X `twclid` / Reddit `rdt_cid`). */
    c: string
    /** Click timestamp in epoch milliseconds. */
    at: number
    /** Sanitized destination pathname on peanut.me (no query or hash). */
    path: string
}

const CLICK_ID_SAFE = /^[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=-]{1,256}$/

/** Extracts a supported ad click ID (`fbclid`, `twclid`, or `rdt_cid`) from query params, rejecting macros and control chars. */
export function extractSupportedClickId(
    params: URLSearchParams
): { platform: SupportedAdClickPlatform; clickIdType: SupportedAdClickIdType; clickId: string } | null {
    const candidates: readonly {
        key: SupportedAdClickIdType
        platform: SupportedAdClickPlatform
    }[] = [
        { key: 'fbclid', platform: 'meta' },
        { key: 'twclid', platform: 'x' },
        { key: 'rdt_cid', platform: 'reddit' },
    ]
    for (const { key, platform } of candidates) {
        const raw = params.get(key)?.trim()
        if (!raw || raw.length > MAX_CLICK_ID_LENGTH) continue
        // Drop unreplaced ad platform macros like {{fbclid}} or %%CLICK_ID%%.
        if (raw.includes('{') || raw.includes('}') || raw.includes('%') || !CLICK_ID_SAFE.test(raw)) continue
        return { platform, clickIdType: key, clickId: raw }
    }
    return null
}

function signBody(encodedPayload: string, secret: string): string {
    return createHmac('sha256', secret).update(encodedPayload).digest('hex')
}

export function signAdClickCookie(payload: AdClickCookiePayload, secret: string): string | null {
    const trimmedSecret = secret.trim()
    if (!trimmedSecret) return null
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
    const sig = signBody(encoded, trimmedSecret)
    return `${encoded}.${sig}`
}

export function verifyAdClickCookie(
    rawCookie: string | null | undefined,
    secret: string | null | undefined,
    nowMs = Date.now()
): AdClickCookiePayload | null {
    const trimmedSecret = secret?.trim()
    if (!rawCookie || !trimmedSecret) return null
    const dot = rawCookie.indexOf('.')
    if (dot <= 0 || dot !== rawCookie.lastIndexOf('.')) return null
    const encoded = rawCookie.slice(0, dot)
    const providedHex = rawCookie.slice(dot + 1)
    if (!/^[0-9a-f]{64}$/i.test(providedHex)) return null

    const expectedHex = signBody(encoded, trimmedSecret)
    const a = new Uint8Array(Buffer.from(providedHex.toLowerCase(), 'hex'))
    const b = new Uint8Array(Buffer.from(expectedHex, 'hex'))
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null

    try {
        const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
        const obj = parsed as Record<string, unknown>
        if (
            typeof obj.p !== 'string' ||
            !Object.prototype.hasOwnProperty.call(PLATFORM_CLICK_ID_TYPE, obj.p) ||
            obj.t !== PLATFORM_CLICK_ID_TYPE[obj.p as SupportedAdClickPlatform]
        ) {
            return null
        }
        const platform = obj.p as SupportedAdClickPlatform
        const clickIdType = PLATFORM_CLICK_ID_TYPE[platform]
        if (typeof obj.c !== 'string' || !CLICK_ID_SAFE.test(obj.c) || obj.c.length > MAX_CLICK_ID_LENGTH) return null
        if (typeof obj.at !== 'number' || !Number.isFinite(obj.at)) return null
        if (nowMs - obj.at > GO_CLICK_COOKIE_TTL_SECONDS * 1000 || obj.at > nowMs + MAX_CLOCK_SKEW_MS) return null
        if (
            typeof obj.path !== 'string' ||
            !obj.path.startsWith('/') ||
            obj.path.includes('?') ||
            obj.path.includes('#') ||
            obj.path.length > MAX_LANDING_PATH_LENGTH
        ) {
            return null
        }
        return {
            p: platform,
            t: clickIdType,
            c: obj.c,
            at: obj.at,
            path: obj.path,
        }
    } catch {
        return null
    }
}

export function formatAdClickSetCookie(signedValue: string, isSecure: boolean): string {
    const secure = isSecure ? '; Secure' : ''
    return `${GO_CLICK_COOKIE_NAME}=${signedValue}; Path=/; Max-Age=${GO_CLICK_COOKIE_TTL_SECONDS}; HttpOnly; SameSite=Lax${secure}`
}

export function formatAdClickHintSetCookie(isSecure: boolean): string {
    const secure = isSecure ? '; Secure' : ''
    return `${GO_CLICK_HINT_COOKIE_NAME}=1; Path=/; Max-Age=${GO_CLICK_COOKIE_TTL_SECONDS}; SameSite=Lax${secure}`
}

export function formatClearAdClickCookie(isSecure: boolean): string {
    const secure = isSecure ? '; Secure' : ''
    return `${GO_CLICK_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`
}

export function formatClearAdClickHintCookie(isSecure: boolean): string {
    const secure = isSecure ? '; Secure' : ''
    return `${GO_CLICK_HINT_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secure}`
}

export function readCookieValue(cookieHeader: string | null, name: string): string | null {
    if (!cookieHeader) return null
    for (const part of cookieHeader.split(';')) {
        const idx = part.indexOf('=')
        if (idx <= 0) continue
        if (part.slice(0, idx).trim() === name) {
            return part.slice(idx + 1).trim()
        }
    }
    return null
}
