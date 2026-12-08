import { BASE_URL, IS_DEV } from '@/constants/general.consts'
import { isProductionDomain } from '@/constants/seo-route-policy'

/**
 * Signup is app-only. The web never offers it: it shows download prompts and
 * store links instead. Existing accounts keep logging in on the web (ruled
 * 2026-10-07, hugo); the web app is a fallback, not a signup path.
 */

/**
 * Builds that are not peanut.me (staging, PR previews, local, CI) show a
 * marked test-build sign-up on the web landing, so the team can still create
 * web accounts there. Decided at build time: peanut.me never renders it.
 * `next dev` counts too, because BASE_URL falls back to peanut.me when unset.
 * isProductionDomain ignores a trailing slash, so `https://peanut.me/` is prod too.
 */
export const TEST_WEB_SIGNUP = IS_DEV || !isProductionDomain(BASE_URL)

/**
 * Marks the already-native-associated `/home` route as an app-download entry
 * point. On web, the proxy sends it to the `/app` smart-store page. In an
 * installed app, useNativeAppLinks consumes the same URL and applies any
 * deferred payload directly.
 */
export const APP_ENTRY_QUERY_PARAM = 'app_entry'

// how long "Remind me later" snoozes the download prompt modal
export const DOWNLOAD_PROMPT_SNOOZE_DAYS = 3

// how long "Not now" on the notifications pre-prompt snoozes before re-asking
export const NOTIF_PROMPT_SNOOZE_DAYS = 14

// support escape hatch for users who can't install the app: support DMs
// `/setup?keep-web=<token>`; visiting it stores a 90-day cookie that reopens
// web signup in that browser, invite and ?step=signup links included.
// ponytail: static shared token, FE-only; per-user tokens need a BE endpoint.
export const KEEP_WEB_COOKIE = 'keep-web'
export const KEEP_WEB_TOKEN = 'walnut-still-cracks'
export const KEEP_WEB_COOKIE_DAYS = 90

/** Peanut's App Store id: the store links and Safari's Smart App Banner share it. */
export const IOS_APP_STORE_ID = '6786373552'

/**
 * Write-a-review deep links for the user-initiated "Rate Peanut" row in Profile
 * → About. A prompt built out of these would breach guideline 5.6.1 (that ask is
 * the OS sheet, see utils/app-review.ts) — Apple documents this form only for a
 * review the user starts themselves, which is what the row is. It is also the
 * release valve for a user whose OS quota silently swallowed the sheet.
 */
export const REVIEW_URL = {
    ios: `https://apps.apple.com/us/app/id${IOS_APP_STORE_ID}?action=write-review`,
    android: 'https://play.google.com/store/apps/details?id=me.peanut.wallet',
} as const

/**
 * Apple campaign tokens: `pt` is the provider token from App Store Connect >
 * Analytics > Campaign links, `ct` the campaign name. App Store Connect
 * counts a campaign only when both are present, so without the provider
 * token the link stays plain.
 */
const IOS_STORE_URL = `https://apps.apple.com/us/app/id${IOS_APP_STORE_ID}`
const APP_STORE_PROVIDER_TOKEN = process.env.NEXT_PUBLIC_APP_STORE_PROVIDER_TOKEN

export const STORE_URL = {
    ios: APP_STORE_PROVIDER_TOKEN ? `${IOS_STORE_URL}?pt=${APP_STORE_PROVIDER_TOKEN}&ct=web` : IOS_STORE_URL,
    android: 'https://play.google.com/store/apps/details?id=me.peanut.wallet',
} as const

/**
 * Builds an App Store URL carrying Apple's `ct=<campaign>` campaign token when
 * `NEXT_PUBLIC_APP_STORE_PROVIDER_TOKEN` (`pt`) is configured. Apple limits `ct`
 * to 40 characters; anything outside `[A-Za-z0-9_-]` is normalized to `-`.
 */
export function iosStoreUrlWithCampaign(campaign?: string | null): string {
    if (!APP_STORE_PROVIDER_TOKEN) return IOS_STORE_URL
    const normalized = campaign
        ?.trim()
        .replace(/[^A-Za-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
    const ct = normalized || 'web'
    return `${IOS_STORE_URL}?pt=${APP_STORE_PROVIDER_TOKEN}&ct=${encodeURIComponent(ct)}&mt=8`
}

export const STORE_NAME = {
    ios: 'App Store',
    android: 'Google Play',
} as const

/** `surface` property for migration analytics events. */
export const MIGRATION_SURFACES = {
    DOWNLOAD_MODAL: 'download_modal',
    LANDING_HERO: 'landing_hero',
    HOME_BANNER: 'home_banner',
    SETUP: 'setup',
    GUEST_FLOW: 'guest_flow',
    PROFILE_UPDATE: 'profile_update',
    ATTENTION_UPDATE: 'attention_update',
    // the /app smart link itself: the store buttons a scanner lands on
    SMART_LINK: 'smart_link',
    // landing folds that get their own download CTA once the flag is on
    LANDING_APP_FOLD: 'landing_app_fold',
    LANDING_FOOTER: 'landing_footer',
    LANDING_RATES: 'landing_rates',
    LANDING_COUNTRIES: 'landing_countries',
    LANDING_DOOR: 'landing_door',
    // the six star-feature landing pages (/peanut-card, /request-links, …)
    STAR_LP: 'star_lp',
    CREATOR_PAGE: 'creator_page', // /c/<username> creator landing pages
} as const

export type MigrationSurface = (typeof MIGRATION_SURFACES)[keyof typeof MIGRATION_SURFACES]

export type StoreKind = keyof typeof STORE_URL
