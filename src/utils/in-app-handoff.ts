import { APP_ENTRY_QUERY_PARAM } from '@/constants/migration.consts'
import { AD_CLICK_ID_PARAMS } from '@/utils/ad-click-id-privacy'
import { readSignupAttribution } from '@/utils/signup-attribution'

const OPEN_PEANUT_ORIGIN = 'https://open.peanut.me'
const PEANUT_ORIGIN = 'https://peanut.me'
const ANDROID_PACKAGE = 'me.peanut.wallet'
const CLICK_ID_SET: ReadonlySet<string> = new Set(AD_CLICK_ID_PARAMS)

function stripClickIdsFromParams(params: URLSearchParams): void {
    for (const key of [...params.keys()]) {
        if (CLICK_ID_SET.has(key.toLowerCase())) params.delete(key)
    }
}

function sanitizeRelativePath(path: string): string {
    const clean = path.split(/[?#]/, 1)[0]?.trim() || '/home'
    if (!clean.startsWith('/') || /^\/[\\/]/.test(clean)) return '/home'
    return clean
}

function cleanPayloadParams(payload?: string | null): URLSearchParams {
    const params = new URLSearchParams(payload ?? '')
    stripClickIdsFromParams(params)
    return params
}

/**
 * Builds the cross-host iOS Universal Link on `open.peanut.me` (Apple TN3155 + R172
 * `applinks:open.peanut.me` entitlement + Cloudflare Worker AASA requiring `?pnutdl=1`).
 * Strips all ad click IDs so no `fbclid`/`twclid` ever enters the iOS native app.
 */
export function buildIosOpenPeanutUrl(payload?: string | null, destPath = '/home'): string {
    const params = cleanPayloadParams(payload)
    params.set('pnutdl', '1')
    params.set(APP_ENTRY_QUERY_PARAM, '1')
    const safePath = sanitizeRelativePath(destPath)
    return `${OPEN_PEANUT_ORIGIN}${safePath}?${params.toString()}`
}

/**
 * Builds a package-targeted Android `intent://` URL for social in-app browsers
 * (Instagram, Facebook, X, TikTok, Telegram) so already-installed users open Peanut
 * directly with their deferred payload while non-installed users fall back cleanly to
 * the same-origin `peanut.me` handoff page (never an off-origin URL).
 */
export function buildAndroidIntentUrl(payload?: string | null, fallbackUrl?: string | null): string {
    const params = cleanPayloadParams(payload)
    params.set('pnutdl', '1')
    params.set(APP_ENTRY_QUERY_PARAM, '1')
    const query = params.toString()

    let safeFallback = `${PEANUT_ORIGIN}/app${query ? `?${query}` : ''}`
    if (fallbackUrl) {
        try {
            const parsed = new URL(fallbackUrl, PEANUT_ORIGIN)
            if (parsed.origin === PEANUT_ORIGIN) {
                stripClickIdsFromParams(parsed.searchParams)
                safeFallback = parsed.toString()
            }
        } catch {
            // Keep default same-origin fallback.
        }
    }

    return `intent://peanut.me/home?${query}#Intent;scheme=https;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(safeFallback)};end`
}

/**
 * Returns the active campaign token (`utm_campaign` from the current URL or the
 * browser's canonical `signupAttribution` cookie) for Apple App Store `ct=<campaign>` links.
 */
export function currentCampaignToken(): string | undefined {
    if (typeof window === 'undefined') return undefined
    try {
        const fromUrl = new URLSearchParams(window.location.search).get('utm_campaign')?.trim()
        if (fromUrl) return fromUrl
    } catch {
        // Fall through to cookie read.
    }
    try {
        const attribution = readSignupAttribution()
        return attribution?.lastTouch?.utmCampaign ?? attribution?.firstTouch?.utmCampaign
    } catch {
        return undefined
    }
}
