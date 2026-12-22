// deferred deep linking: carry context (locale, invite code, badge campaign identities,
// destination path) from mobile web through the app-store install into the
// native app. android rides the Play Install Referrer, with the clipboard as
// its fallback; iOS rides a clipboard hand-off written on the store-bounce tap
// and read when the person taps paste on the invite step: a read at launch
// raised the iOS paste alert before the person saw anything.
// TASK-20772 — the download modal (TASK-20769) is the eventual web consumer.
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS, DEFERRED_LINK_OUTCOMES, type DeferredLinkOutcome } from '@/constants/analytics.consts'
import { PLAY_STORE_URL } from '@/constants/general.consts'
import { isValidLocale } from '@/i18n/config'
import { type AppLocale, resolveLocaleOrNull } from '@/i18n/app/config'
import { pendingLocalePick } from '@/i18n/app/locale-store'
import { hasNativeSession } from './auth-token'
import { isAndroidNative, isIOSNative } from './capacitor'
import { installReferrerCapability as InstallReferrer } from './install-referrer-capability'
import { sanitizeRedirectURL } from './cookie-url.utils'
import { toInviteCode } from './invite-code.utils'
import { deepLinkToNativePath } from './native-routes'
import { stripAdClickIds } from './ad-click-id-privacy'
import {
    readInviteCode,
    readInviteIntent,
    readInviteSource,
    stashInvite,
    stashAcquisitionInvite,
} from '@/utils/invite-stash'
import { handoffInviteCode, handoffOutranks, type WrittenInviteSource } from '@/utils/invite-handoff'
import { isGoCodeContent } from '@/features/tracked-links/contract'
import { trackedLinkAnalyticsAllowed } from '@/features/tracked-links/eligibility'
import { EInviteType } from '@/services/services.types'
import {
    BADGE_CAMPAIGN_QUERY_PARAM,
    badgeCampaignIdentitiesFromDeferredSearchParams,
    getPendingBadgeCampaigns,
    parsePendingBadgeCampaigns,
    queuePendingBadgeCampaigns,
} from '@/components/Invites/badge-campaign-context'
import {
    installReferrerSignupAttribution,
    isContentAttributionPath,
    isLegacyAttributionPath,
    parseSignupAttribution,
    persistSignupAttribution,
    readSignupAttribution,
    restoreSignupAttribution,
    signupAnalyticsState,
    signupAttributionPosthogProperties,
    type SignupAttributionContext,
} from './signup-attribution'

// marker param distinguishing our payload from Play's organic referrer
// (utm_source=google-play&utm_medium=organic)
const MARKER = 'pnutdl'
// Play's placeholder for a tag the store link did not set
const PLAY_NOT_SET = '(not set)'
const ATTRIBUTION_PARAM = 'at'
// the web visitor's anonymous PostHog distinct id, so analysis can join the
// app's events to the browser journey that led to the install
const WEB_ANALYTICS_ID_PARAM = 'wid'
// posthog-js generates anonymous distinct ids as UUIDs; anything else (a user
// id, cookieless mode, a tampered payload) never crosses
const ANALYTICS_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MAX_PLAY_REFERRER_LENGTH = 512
export const CONSUMED_KEY = 'deferredLinkConsumed'
// android only: the referrer read may stay open for later launches, the clipboard read never does
export const CLIPBOARD_READ_KEY = 'deferredClipboardRead'
// android only: when the clip metadata check missed after an unmarked referrer consumed the one-shot. android hides
// the clip description until the app has input focus, so later launches retry the clipboard for the hand-off lifetime.
export const CLIPBOARD_RETRY_SINCE_KEY = 'deferredClipboardRetrySince'
// iOS only: when the first launch saw a probable url on the clipboard. the invite step offers a paste while it may
// still be the hand-off, so the content read (and its paste alert) follows a tap.
export const CLIPBOARD_URL_SEEN_KEY = 'deferredClipboardUrlSeen'

// the key the in-app i18n reads (src/i18n/app/locale-store.ts — Preferences
// on native, cookie/localStorage on web); the restored preference is persisted
// under it so it applies on the next startup resolution.
export const APP_LOCALE_KEY = 'app-locale'

function persistRestoredLocale(locale: AppLocale): void {
    try {
        localStorage.setItem(APP_LOCALE_KEY, locale)
    } catch {}
    // fire-and-forget: the plugin ships in this binary; older binaries
    // running OTA'd JS just skip native persistence
    import('@capacitor/preferences')
        .then(({ Preferences }) => Preferences.set({ key: APP_LOCALE_KEY, value: locale }))
        .catch(() => {})
}

export interface DeferredPayload {
    lang?: string
    invite?: string
    /** Passive provenance uses a new key so old apps never accept it on session startup. */
    acquisitionInvite?: string
    /** A tracked journey must recheck strict device consent before restoration. */
    trackedLink?: string
    /** Current lossless multi-badge-campaign shape. */
    badgeCampaigns?: string[]
    /** Legacy single-campaign payload accepted during app upgrade. */
    campaign?: string
    /** Durable marketing-attribution context from the web journey. */
    attribution?: SignupAttributionContext
    /** The web visitor's anonymous PostHog distinct id — a random UUID, never a user id. */
    webDistinctId?: string
    dest?: string
}

type CompactTouch = {
    t: number
    s?: string
    m?: string
    c?: string
    n?: string
    r?: string
    p?: string
    u?: string
}

type CompactAttribution = {
    v: 1
    j: string
    p: SignupAttributionContext['platform']
    f: CompactTouch
    c?: CompactTouch | 1
    l?: CompactTouch
}

function compactTouch(touch: SignupAttributionContext['firstTouch']): CompactTouch {
    return {
        t: Date.parse(touch.occurredAt),
        ...(touch.utmSource ? { s: touch.utmSource } : {}),
        ...(touch.utmMedium ? { m: touch.utmMedium } : {}),
        ...(touch.utmCampaign ? { c: touch.utmCampaign } : {}),
        ...(touch.utmContent ? { n: touch.utmContent } : {}),
        ...(touch.referrerHost ? { r: touch.referrerHost } : {}),
        // Old installed apps ignore u and keep the campaign instead of
        // rejecting a whole journey containing a newly supported public path.
        ...(touch.path ? (isLegacyAttributionPath(touch.path) ? { p: touch.path } : { u: touch.path }) : {}),
    }
}

function expandTouch(touch: CompactTouch): SignupAttributionContext['firstTouch'] | null {
    if (!Number.isFinite(touch.t)) return null
    const path = touch.u ?? touch.p
    return {
        occurredAt: new Date(touch.t).toISOString(),
        ...(touch.s ? { utmSource: touch.s } : {}),
        ...(touch.m ? { utmMedium: touch.m } : {}),
        ...(touch.c ? { utmCampaign: touch.c } : {}),
        ...(touch.n ? { utmContent: touch.n } : {}),
        ...(touch.r ? { referrerHost: touch.r } : {}),
        ...(path ? { path } : {}),
    }
}

function base64UrlEncode(value: string): string {
    return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlDecode(value: string): string {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
    return atob(padded)
}

type HandoffDetail = 'full' | 'campaign' | 'journey'
type Touch = SignupAttributionContext['firstTouch']

/** The fields reports group by, plus the short ones: the referrer host and a /go code. */
function campaignTouch({ occurredAt, utmSource, utmMedium, utmCampaign, utmContent, referrerHost }: Touch): Touch {
    return {
        occurredAt,
        utmSource,
        utmMedium,
        utmCampaign,
        ...(isGoCodeContent(utmContent) ? { utmContent } : {}),
        referrerHost,
    }
}

function reduceAttribution(context: SignupAttributionContext, detail: HandoffDetail): SignupAttributionContext {
    if (detail === 'full') return context
    if (detail === 'journey')
        return {
            ...context,
            firstTouch: { occurredAt: context.firstTouch.occurredAt },
            firstContentTouch: undefined,
            lastTouch: undefined,
        }
    const firstTouch = campaignTouch(context.firstTouch)
    const last = context.lastTouch
    // Without a campaign the reduced last touch would report blank fields; without it, the first touch counts.
    const lastTouch = last && (last.utmSource || last.utmMedium || last.utmCampaign) ? campaignTouch(last) : undefined
    const content = context.firstContentTouch
    const onlyCampaign = content?.utmCampaign && !firstTouch.utmCampaign && !lastTouch?.utmCampaign
    return { ...context, firstTouch, firstContentTouch: onlyCampaign ? campaignTouch(content) : undefined, lastTouch }
}

/** Compact ASCII-only handoff token; Play's encoded referrer is capped at 512 chars. */
function serializeAttributionHandoff(fullContext: SignupAttributionContext, detail: HandoffDetail = 'full'): string {
    const context = reduceAttribution(fullContext, detail)
    const first = compactTouch(context.firstTouch)
    const compact: CompactAttribution = {
        v: 1,
        j: context.journeyId,
        p: context.platform,
        f: first,
        ...(context.firstContentTouch
            ? {
                  c:
                      JSON.stringify(context.firstContentTouch) === JSON.stringify(context.firstTouch)
                          ? (1 as const)
                          : compactTouch(context.firstContentTouch),
              }
            : {}),
        ...(context.lastTouch && JSON.stringify(context.lastTouch) !== JSON.stringify(context.firstTouch)
            ? { l: compactTouch(context.lastTouch) }
            : {}),
    }
    return base64UrlEncode(JSON.stringify(compact))
}

function parseAttributionHandoff(value: string | null): SignupAttributionContext | null {
    if (!value) return null
    try {
        const compact = JSON.parse(base64UrlDecode(value)) as Partial<CompactAttribution>
        if (compact.v !== 1 || typeof compact.j !== 'string' || !compact.f) return null
        const firstTouch = expandTouch(compact.f)
        if (!firstTouch) return null
        // Older encoders omitted c when it matched f. A validated content
        // landing can recover that touch without mistaking legal/home visits.
        const firstContentTouch =
            compact.c === 1
                ? firstTouch
                : compact.c
                  ? expandTouch(compact.c)
                  : firstTouch.path && isContentAttributionPath(firstTouch.path)
                    ? firstTouch
                    : null
        const lastTouch = compact.l ? expandTouch(compact.l) : null
        const context: SignupAttributionContext = {
            schemaVersion: '1',
            journeyId: compact.j,
            platform: compact.p ?? 'unknown',
            analyticsState: 'enabled',
            captureMethod: 'deferred_link',
            firstTouch,
            ...(firstContentTouch ? { firstContentTouch } : {}),
            ...(lastTouch ? { lastTouch } : {}),
        }
        return parseSignupAttribution(JSON.stringify(context))
    } catch {
        return null
    }
}

/** raw play install referrer string, or null anywhere it can't be read. */
export async function readInstallReferrer(): Promise<string | null> {
    // null covers all of: older binary without the plugin, iOS/web, and the
    // referrer service being unavailable on a busy first boot.
    return (await InstallReferrer.call('getReferrer', undefined, () => ({ referrer: null }))).referrer ?? null
}

// ---------------------------------------------------------------------------
// web side — building the hand-off
// ---------------------------------------------------------------------------

/**
 * the browser's anonymous PostHog distinct id, or null. a signed-in visitor's
 * distinct id is their user id: that never rides (the app links them on login),
 * so the clipboard and the Play referrer only ever carry a random UUID.
 */
function webAnalyticsId(): string | null {
    try {
        if (posthog._isIdentified()) return null
        const id = posthog.get_distinct_id()
        return typeof id === 'string' && ANALYTICS_ID_PATTERN.test(id) ? id : null
    } catch {
        // PostHog not initialised (no key, payment explorer, tests)
        return null
    }
}

/**
 * strips a leading marketing locale segment (/es-419/claim/X → /claim/X).
 * locale-prefixed routes only exist on the web — in the native static export
 * they 404, so they must never survive into a dest. query/hash split off
 * first so /pt-br?x=1 is recognized too.
 */
function stripLocalePrefix(path: string): string {
    const suffixIndex = path.search(/[?#]/)
    const pathname = suffixIndex >= 0 ? path.slice(0, suffixIndex) : path
    const suffix = suffixIndex >= 0 ? path.slice(suffixIndex) : ''
    const [, first, ...rest] = pathname.split('/')
    return first && isValidLocale(first) ? '/' + rest.join('/') + suffix : path
}

/** removes every ad click identifier from a dest's query; path and hash stay. */
function stripClickIds(dest: string): string {
    return stripAdClickIds(dest)
}

/**
 * the latest touch that carries a utm_campaign, or whatever touch exists.
 * lastTouch is the newest by construction and firstContentTouch is never
 * older than firstTouch, so this order is recency order.
 */
function latestCampaignTouch(
    attribution: SignupAttributionContext | null
): SignupAttributionContext['firstTouch'] | undefined {
    if (!attribution) return undefined
    const { firstTouch, firstContentTouch, lastTouch } = attribution
    for (const touch of [lastTouch, firstContentTouch, firstTouch]) {
        if (touch?.utmCampaign) return touch
    }
    return lastTouch ?? firstTouch
}

/**
 * builds the payload querystring from the current web context: locale from the
 * /{locale}/ path prefix, invite from the invite stash, badge campaigns from their cookies, dest
 * from the argument (defaults to the current path + query, locale stripped).
 * `invite` overrides the stash for surfaces that know the code before anything
 * is stashed (the claim page's invite-link CTA).
 */
export function buildDeferredPayload(
    dest?: string,
    invite?: string,
    store: 'android' | 'ios' = 'android',
    options: { includeInviteAndBadgeContext?: boolean; trackedLink?: string } = {}
): string {
    const params = new URLSearchParams({ [MARKER]: '1' })

    const firstSegment = window.location.pathname.split('/').filter(Boolean)[0]
    // The public site serves English to Simplified Chinese readers. Carrying that
    // fallback through the store would save it as an explicit in-app choice.
    const englishFallback =
        firstSegment === 'en' && resolveLocaleOrNull(navigator.language) === 'zh-Hans' && pendingLocalePick() !== 'en'
    if (firstSegment && isValidLocale(firstSegment) && !englishFallback) params.set('lang', firstSegment)

    if (options.includeInviteAndBadgeContext !== false) {
        const inviteCode = invite || readInviteCode()
        if (inviteCode)
            params.set(!invite && readInviteIntent() === 'acquisition' ? 'acq_invite' : 'invite', inviteCode)

        for (const badgeCampaign of getPendingBadgeCampaigns()) {
            params.append(BADGE_CAMPAIGN_QUERY_PARAM, badgeCampaign)
        }
    }

    if (options.trackedLink) params.set('tl', options.trackedLink)

    // Tracked and passive-invite journeys travel only under the strict tracked-link consent.
    const allowed = !(params.has('tl') || params.has('acq_invite')) || trackedLinkAnalyticsAllowed()
    const attribution = allowed ? readSignupAttribution() : null
    if (attribution) params.set(ATTRIBUTION_PARAM, serializeAttributionHandoff(attribution))

    const webDistinctId = allowed ? webAnalyticsId() : null
    if (webDistinctId) params.set(WEB_ANALYTICS_ID_PARAM, webDistinctId)

    // a page whose url carries the claim secret in the fragment (#p=) must not
    // ride as a default dest: the fragment never rides (by design), so the
    // restored claim page would render unclaimable. the working path is the
    // user re-tapping the original link — a universal link with the hash intact.
    const secretOnPage = dest === undefined && window.location.hash.startsWith('#p=')
    // ad click ids on the landing url (gclid, fbclid, ...) never ride inside dest.
    const destination = stripClickIds(dest ?? stripLocalePrefix(window.location.pathname) + window.location.search)
    if (destination && destination !== '/' && !secretOnPage) params.set('dest', destination)

    // The clipboard has no Play referrer limit. Keep the full valid journey on
    // iOS, including attribution that cannot fit in Android's 512 characters.
    if (store === 'ios') return params.toString()

    // Play Console reads plain utm_* from the referrer and counts installs per
    // campaign. Only the campaign name and medium cross; ad click IDs never do
    // (TASK-23382, decision 2). A referrer-only return visit becomes lastTouch
    // without a campaign; the install still belongs to the latest touch that
    // named one, so fall back to firstTouch rather than reporting `web`.
    const touch = latestCampaignTouch(attribution)
    params.set('utm_source', 'peanut.me')
    if (touch?.utmMedium) params.set('utm_medium', touch.utmMedium)
    params.set('utm_campaign', touch?.utmCampaign ?? 'web')

    return fitPlayReferrer(params, attribution)
}

/** Drops the least important fields until the encoded payload fits the Play referrer; referral identities go last. */
function fitPlayReferrer(params: URLSearchParams, attribution: SignupAttributionContext | null): string {
    if (encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH) {
        // A destination can be reopened from the original link. Preserve
        // referral and badge identities before optional marketing evidence.
        params.delete('dest')
    }

    if (encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH) {
        // Analytics-only: the install still works and keeps its campaign.
        params.delete(WEB_ANALYTICS_ID_PARAM)
    }

    // A smaller journey still joins the install to the web visit; a new install-referrer journey would not.
    // Only a tracked link keeps the bare journey: its visit event holds every tag under that journey ID.
    // Elsewhere a bare journey joins nothing, so `at` goes and the Play utm_* below stays; with the
    // pnutdl marker only Play Console reads those, not the app's attribution.
    const reductions: HandoffDetail[] = params.has('tl') ? ['campaign', 'journey'] : ['campaign']
    for (const detail of reductions) {
        if (!attribution || encodeURIComponent(params.toString()).length <= MAX_PLAY_REFERRER_LENGTH) break
        params.set(ATTRIBUTION_PARAM, serializeAttributionHandoff(attribution, detail))
    }

    if (encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH) {
        params.delete(ATTRIBUTION_PARAM)
    }

    if (encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH) {
        for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) params.delete(key)
    }

    if (encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH) {
        params.delete('lang')
    }

    // Keep as many badge campaigns as fit, in their original priority order.
    const campaigns = params.getAll(BADGE_CAMPAIGN_QUERY_PARAM)
    while (encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH && campaigns.length > 0) {
        campaigns.pop()
        params.delete(BADGE_CAMPAIGN_QUERY_PARAM)
        for (const campaign of campaigns) params.append(BADGE_CAMPAIGN_QUERY_PARAM, campaign)
    }

    if (encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH) {
        // A malformed or unexpectedly long invite must not break the store link.
        params.delete('invite')
        params.delete('acq_invite')
    }

    if (encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH) params.delete('tl')

    return params.toString()
}

// every field buildDeferredPayload writes
const PAYLOAD_PARAMS: ReadonlySet<string> = new Set([
    MARKER,
    'lang',
    'invite',
    'acq_invite',
    BADGE_CAMPAIGN_QUERY_PARAM,
    'tl',
    ATTRIBUTION_PARAM,
    WEB_ANALYTICS_ID_PARAM,
    'dest',
    'utm_source',
    'utm_medium',
    'utm_campaign',
])

/**
 * play store listing url with the payload riding the install referrer. a payload read from a shared link can exceed
 * the limit (tags another site added, an uncapped iOS hand-off): it is trimmed, so the inviter still crosses.
 */
export function playStoreUrlWithReferrer(payload: string): string {
    let referrer = payload
    if (encodeURIComponent(payload).length > MAX_PLAY_REFERRER_LENGTH) {
        const params = new URLSearchParams(payload)
        // older links spell the badge campaign `campaign` or `campaignTag`; read it before the unknown keys go
        const badgeCampaigns = badgeCampaignIdentitiesFromDeferredSearchParams(params)
        for (const key of [...params.keys()]) if (!PAYLOAD_PARAMS.has(key)) params.delete(key)
        params.delete(BADGE_CAMPAIGN_QUERY_PARAM)
        for (const campaign of badgeCampaigns) params.append(BADGE_CAMPAIGN_QUERY_PARAM, campaign)
        referrer = fitPlayReferrer(params, parseAttributionHandoff(params.get(ATTRIBUTION_PARAM)))
    }
    return referrer ? `${PLAY_STORE_URL}&referrer=${encodeURIComponent(referrer)}` : PLAY_STORE_URL
}

// when the store tap wrote the clipboard hand-off, in epoch seconds
const ISSUED_AT_PARAM = 'iat'
/**
 * A clipboard hand-off older than this belongs to an earlier visit: the person
 * did not install then, so a later organic install must not credit that
 * inviter. One day, like the invite stash it feeds (invite-stash.ts).
 */
export const CLIPBOARD_HANDOFF_TTL_MS = 24 * 60 * 60 * 1000

/**
 * the clipboard hand-off string (iOS, and Android's fallback) — a full
 * peanut.me url so a stray paste anywhere else is still a working link.
 */
export function clipboardHandoffString(payload: string, issuedAt: number = Date.now()): string {
    return `https://peanut.me/?${payload}&${ISSUED_AT_PARAM}=${Math.floor(issuedAt / 1000)}`
}

/**
 * The Android clipboard fallback: the marker and the inviter only, or null
 * without a valid inviter. Android 12+ classifies clip text only up to 400
 * characters (ClipboardService max_classification_length), and the app reads
 * only a clip classified as a url; the referrer carries everything else.
 */
export function androidClipboardHandoff(payload: string): string | null {
    const params = handoffParams(payload)
    const invite = handoffInviteCode(params?.get('invite'))
    const acquisitionInvite = handoffInviteCode(params?.get('acq_invite'))
    if (!invite && !acquisitionInvite) return null
    return new URLSearchParams({
        [MARKER]: '1',
        ...(invite ? { invite } : { acq_invite: acquisitionInvite! }),
    }).toString()
}

/**
 * copies the hand-off to the clipboard. MUST be called from the store-bounce
 * tap handler — clipboard writes need a user gesture on the web.
 */
export async function copyClipboardHandoff(payload: string): Promise<void> {
    await navigator.clipboard.writeText(clipboardHandoffString(payload))
}

/**
 * The Android store tap's clipboard fallback, written only when the hand-off names an inviter, and only on an
 * Android phone: a desktop tap (the QR modal's Play badge) would overwrite a clipboard the app never reads.
 */
export function copyAndroidClipboardHandoff(payload: string): void {
    if (!/android/i.test(navigator.userAgent)) return
    const handoff = androidClipboardHandoff(payload)
    if (handoff) void copyClipboardHandoff(handoff).catch(() => {})
}

/** How far ahead of this phone's clock an Android hand-off's issue time may be; the same phone wrote it. */
export const CLIPBOARD_HANDOFF_CLOCK_SKEW_MS = 5 * 60 * 1000

/**
 * Android hand-offs always carry an issue time (androidClipboardHandoff shipped with it), so one without it, or
 * from the future, was not written by our store tap. This narrows a forged clip to a fresh, well-formed one.
 */
function hasPlausibleIssuedAt(raw: string): boolean {
    const issuedAt = Number(handoffParams(raw)?.get(ISSUED_AT_PARAM))
    return issuedAt > 0 && issuedAt * 1000 <= Date.now() + CLIPBOARD_HANDOFF_CLOCK_SKEW_MS
}

function isStaleClipboardHandoff(raw: string): boolean {
    const issuedAt = Number(handoffParams(raw)?.get(ISSUED_AT_PARAM))
    // older web pages wrote no issue time; their hand-offs stay valid
    return Number.isFinite(issuedAt) && issuedAt > 0 && Date.now() - issuedAt * 1000 > CLIPBOARD_HANDOFF_TTL_MS
}

// ---------------------------------------------------------------------------
// shared — parsing
// ---------------------------------------------------------------------------

function handoffParams(raw: string): URLSearchParams | null {
    const qIndex = raw.indexOf('?')
    try {
        return new URLSearchParams(qIndex >= 0 ? raw.slice(qIndex + 1) : raw)
    } catch {
        return null
    }
}

/**
 * parses a raw referrer string or a full hand-off url into a payload.
 * returns null unless the pnutdl marker is present.
 */
export function parseDeferredPayload(raw: string): DeferredPayload | null {
    const params = handoffParams(raw)
    if (!params || params.get(MARKER) !== '1') return null
    const pick = (key: string) => params.get(key) || undefined
    const badgeCampaigns = badgeCampaignIdentitiesFromDeferredSearchParams(params)
    const attribution =
        parseAttributionHandoff(params.get(ATTRIBUTION_PARAM)) ?? parseSignupAttribution(params.get('attribution'))
    const webDistinctId = pick(WEB_ANALYTICS_ID_PARAM)
    return {
        lang: pick('lang'),
        invite: pick('invite'),
        acquisitionInvite: pick('acq_invite'),
        trackedLink: pick('tl'),
        badgeCampaigns: badgeCampaigns.length > 0 ? badgeCampaigns : undefined,
        attribution: attribution ?? undefined,
        webDistinctId: webDistinctId && ANALYTICS_ID_PATTERN.test(webDistinctId) ? webDistinctId : undefined,
        dest: pick('dest'),
    }
}

/**
 * the campaign of an unmarked Play referrer: a store link with
 * `&referrer=utm_source%3D...` that skipped the website. null for Play's
 * organic referrer and for tags that fail the attribution value rules. only
 * the utm tags are read; invite, locale, badge campaigns and dest need the marker.
 */
export function parseReferrerCampaign(raw: string): SignupAttributionContext | null {
    const params = handoffParams(raw)
    if (!params || params.get(MARKER) === '1') return null
    const tag = (key: string) => {
        const value = params.get(key)?.trim()
        return value && value.toLowerCase() !== PLAY_NOT_SET ? value : undefined
    }
    const campaign = {
        utmSource: tag('utm_source'),
        utmMedium: tag('utm_medium'),
        utmCampaign: tag('utm_campaign'),
        utmContent: tag('utm_content'),
    }
    if (campaign.utmSource?.toLowerCase() === 'google-play' && campaign.utmMedium?.toLowerCase() === 'organic') {
        return null
    }
    return installReferrerSignupAttribution(campaign)
}

// ---------------------------------------------------------------------------
// native side — one-shot restore on first launch
// ---------------------------------------------------------------------------

export interface RestoredContext {
    /** sanitized in-app path to navigate to, or null */
    dest: string | null
    /** normalized app locale that was persisted, or null */
    locale: AppLocale | null
}

let restoreInFlight: Promise<RestoredContext | null> | null = null

/**
 * Records the outcome of the one-shot restore. Only booleans, the channel, the
 * web visitor's random analytics id and a store link's own utm tags leave the
 * device — never the invite code, badge campaign or destination, which would
 * put a user's inviter and intended screen into analytics.
 *
 * Swallows everything: this runs on the first-launch path, where a telemetry
 * failure must not cost the user their restored context.
 */
function captureRestore(
    channel: 'referrer' | 'clipboard' | 'none',
    outcome: DeferredLinkOutcome,
    fields?: Record<string, boolean | string>
): void {
    try {
        posthog.capture(ANALYTICS_EVENTS.DEFERRED_LINK_RESTORED, { channel, outcome, ...fields })
    } catch {}
}

/**
 * Call from the store-bounce tap handler once the hand-off has been written, to
 * give DEFERRED_LINK_RESTORED a denominator — restores alone can't distinguish
 * "the hand-off is broken" from "nobody used it". Intentionally not fired inside
 * `playStoreUrlWithReferrer`/`copyClipboardHandoff`: the first is a pure URL builder
 * invoked on render, so it would count impressions as taps.
 * Consumers: the store-bounce handlers in migration.utils (openStore /
 * onStoreAnchorClick); the download modal (TASK-20769) joins them when built.
 */
export function trackDeferredHandoffCreated(store: 'ios' | 'android'): void {
    try {
        // `store`, not `platform`: the `platform` super property is the device
        // the event came from, and an event must not overwrite it.
        posthog.capture(ANALYTICS_EVENTS.DEFERRED_LINK_HANDOFF_CREATED, { store })
    } catch {}
}

/**
 * one-shot first-launch restore. reads the android hand-off (install referrer,
 * then the clipboard when the referrer has none), applies invite + campaign
 * cookies, persists the locale preference, and returns the destination for the
 * caller to navigate to. the android clipboard is read at most once per
 * install through its own flag, because a null referrer keeps the one-shot open
 * for a later retry. iOS only checks clipboard metadata here and leaves the read
 * to the invite step's paste tap (pasteClipboardHandoff).
 */
export function restoreDeferredContext(): Promise<RestoredContext | null> {
    // in-flight guard: overlapping calls (react strict-mode double-effect,
    // effect re-runs) share one read so the android paste notice can't stack
    if (!restoreInFlight) {
        restoreInFlight = doRestore().finally(() => {
            restoreInFlight = null
        })
    }
    return restoreInFlight
}

async function doRestore(): Promise<RestoredContext | null> {
    // the referrer outcome was reported on the launch that consumed; a retry reads only the clipboard
    let clipboardRetry = false
    try {
        if (localStorage.getItem(CONSUMED_KEY)) {
            const since = Number(localStorage.getItem(CLIPBOARD_RETRY_SINCE_KEY))
            if (!since || Date.now() - since > CLIPBOARD_HANDOFF_TTL_MS || localStorage.getItem(CLIPBOARD_READ_KEY))
                return null
            clipboardRetry = true
        }
    } catch {
        return null
    }

    let channel: 'referrer' | 'clipboard' | 'none' = isAndroidNative()
        ? 'referrer'
        : isIOSNative()
          ? 'clipboard'
          : 'none'

    let consumed = false
    const markConsumed = () => {
        consumed = true
        try {
            localStorage.setItem(CONSUMED_KEY, '1')
        } catch {}
    }

    let raw: string | null = null
    let referrerCampaign: SignupAttributionContext | null = null
    let clipboardMiss: DeferredLinkOutcome | null = null
    if (isAndroidNative()) {
        raw = clipboardRetry ? null : await readInstallReferrer()
        // the android read is prompt-free and the referrer stays readable for
        // ~90 days — a transient failure (5s timeout, service unavailable on
        // a busy first boot) resolves null and must NOT burn the one-shot;
        // the next launch retries. a definitive read (incl. play's organic
        // utm string) consumes.
        if (raw !== null) markConsumed()
        // play drops the referrer when the store was reached another way (a
        // search, an in-app browser), and a timed-out read may only resolve
        // after this launch's sign-up; the web store tap also wrote the clipboard.
        // an account closes install attribution: a later clip is a friend's hand-off this signup did not come from
        if (!(raw && parseDeferredPayload(raw)) && !(await hasNativeSession())) {
            const clipboard = await readClipboardHandoff(claimAndroidClipboardRead)
            if (clipboard.raw && hasPlausibleIssuedAt(clipboard.raw) && parseDeferredPayload(clipboard.raw)) {
                // the clipboard names the inviter; a Play ad referrer keeps its campaign
                referrerCampaign = raw ? parseReferrerCampaign(raw) : null
                raw = clipboard.raw
                channel = 'clipboard'
                markConsumed()
            } else if (clipboard.read) {
                clipboardMiss =
                    clipboard.stale || (clipboard.raw && parseDeferredPayload(clipboard.raw))
                        ? DEFERRED_LINK_OUTCOMES.CLIPBOARD_REJECTED
                        : DEFERRED_LINK_OUTCOMES.CLIPBOARD_NOT_OURS
            } else if (raw !== null && !clipboard.unavailable) {
                try {
                    localStorage.setItem(CLIPBOARD_RETRY_SINCE_KEY, String(Date.now()))
                } catch {}
            }
        }
    } else if (isIOSNative()) {
        // the content read raises the iOS paste alert, so launch checks metadata only: no alert before the person
        // sees anything, and none for people who were never invited
        markConsumed()
        let urlSeen = false
        try {
            urlSeen = await clipboardMayHoldUrl()
        } catch {}
        if (urlSeen) {
            try {
                localStorage.setItem(CLIPBOARD_URL_SEEN_KEY, String(Date.now()))
            } catch {}
            // one event per install still feeds the first-open count; the read's outcome comes from the paste tap
            captureRestore('clipboard', DEFERRED_LINK_OUTCOMES.CLIPBOARD_URL_PRESENT)
            return null
        }
    } else {
        markConsumed()
    }

    const parsed = raw ? parseDeferredPayload(raw) : null
    const payload = parsed && referrerCampaign ? { ...parsed, attribution: referrerCampaign } : parsed
    const unmarkedCampaign = !payload && raw && channel === 'referrer' ? parseReferrerCampaign(raw) : null
    if (unmarkedCampaign) {
        // an ad install raises the paste notice too, so its read is counted
        if (clipboardMiss) captureRestore('clipboard', clipboardMiss)
        await restoreReferrerCampaign(unmarkedCampaign)
        return null
    }
    if (!payload) {
        // an unconsumed one-shot is a transient android referrer failure that
        // the next launch retries — counting it would both duplicate the
        // install and file a broken read as an organic one. `raw` present but
        // unparsed means the marker was absent: an organic Play referrer, or
        // unrelated clipboard text that passed the url gate. a clipboard read
        // is counted even with the one-shot open: its own flag makes it once
        // per install, and a null referrer is the case the read exists for.
        // a later launch can still send a referrer outcome for the same
        // install; referrer_pending marks this miss for the dashboard to drop.
        // a clipboard_retry miss follows the referrer outcome of an earlier launch.
        if (clipboardMiss) {
            captureRestore(
                'clipboard',
                clipboardMiss,
                clipboardRetry ? { clipboard_retry: true } : consumed ? undefined : { referrer_pending: true }
            )
        } else if (consumed) {
            captureRestore(channel, raw ? DEFERRED_LINK_OUTCOMES.MARKER_MISSING : DEFERRED_LINK_OUTCOMES.NO_HANDOFF)
        }
        return null
    }

    return restorePayload(payload, channel, clipboardRetry ? { clipboard_retry: true } : undefined)
}

/**
 * Applies a read hand-off, records the restore and takes a clipboard hand-off off the clipboard. Shared by the launch
 * restore and the iOS paste tap, so both apply and report the same way.
 */
async function restorePayload(
    payload: DeferredPayload,
    channel: 'referrer' | 'clipboard' | 'none',
    extraFields?: Record<string, boolean>
): Promise<RestoredContext> {
    const restored = applyDeferredPayload(payload, channel === 'referrer' ? 'install_referrer' : 'clipboard')
    let restoredAttribution: SignupAttributionContext | null = null
    if (payload.attribution && deferredAnalyticsAllowed(payload)) {
        // WKWebView can discard the cookie immediately. Await the native
        // write using the decoded evidence before registration or a restart.
        restoredAttribution = readSignupAttribution() ?? {
            ...payload.attribution,
            captureMethod: 'deferred_link' as const,
        }
        await persistSignupAttribution(restoredAttribution)
    }
    const restoreFields: Record<string, boolean | string> = {
        has_dest: !!restored.dest,
        has_locale: !!restored.locale,
        has_invite: !!(payload.invite || payload.acquisitionInvite),
        has_campaign: !!(payload.badgeCampaigns?.length || payload.campaign),
    }
    // Keep the legacy event shape for old payloads, while making attribution
    // presence observable for the new hand-off contract.
    if (payload.attribution) restoreFields.has_attribution = true
    Object.assign(restoreFields, extraFields)
    // The web visitor's id rides as a property, never as an alias: the
    // referrer and the clipboard can carry an id somebody else chose, and an
    // alias would merge that person into this one. A property only lets
    // analysis join this install to the web journey.
    if (payload.webDistinctId && deferredAnalyticsAllowed(payload))
        restoreFields.web_distinct_id = payload.webDistinctId
    if (!(payload.acquisitionInvite || payload.trackedLink) || deferredAnalyticsAllowed(payload)) {
        captureRestore(channel, DEFERRED_LINK_OUTCOMES.RESTORED, restoreFields)
    }

    // Register only after the privacy-preserving restore event above. The
    // journey id is useful on subsequent native events, but must not turn the
    // restore telemetry into a payload dump.
    // Not a cookie re-read: on iOS it returns null and registers nothing.
    if (restoredAttribution && typeof posthog.register === 'function') {
        try {
            posthog.register(signupAttributionPosthogProperties(restoredAttribution))
        } catch {}
    }

    registerWebDistinctId(payload)

    if (channel === 'clipboard') await clearClipboardHandoff()

    return restored
}

/** True while the url the first iOS launch saw on the clipboard may still be the hand-off: the invite step offers a paste. */
export function clipboardMayHoldHandoff(): boolean {
    try {
        const since = Number(localStorage.getItem(CLIPBOARD_URL_SEEN_KEY))
        return since > 0 && Date.now() - since <= CLIPBOARD_HANDOFF_TTL_MS
    } catch {
        return false
    }
}

export type ClipboardPasteResult =
    | { outcome: 'found'; inviter: string }
    | { outcome: 'declined' }
    | { outcome: 'no-invite' }

// tells a read after the paste tap apart from the launch reads that older app versions still send
const PASTE_TAP_FIELDS = { paste_tap: true }

/**
 * The iOS invite step's paste tap: the one place the iOS hand-off is read, so the system paste alert follows the
 * person's tap. Our hand-off is applied like the launch restore applied it (inviter, attribution, locale); its
 * destination is not opened. `inviter` is the stashed code that sign-up will credit.
 */
export async function pasteClipboardHandoff(): Promise<ClipboardPasteResult> {
    const clipboard = await readClipboardHandoff()
    const payload = clipboard.raw ? parseDeferredPayload(clipboard.raw) : null
    if (!payload) {
        captureRestore(
            'clipboard',
            clipboard.unavailable
                ? DEFERRED_LINK_OUTCOMES.CLIPBOARD_UNAVAILABLE
                : clipboard.stale
                  ? DEFERRED_LINK_OUTCOMES.CLIPBOARD_REJECTED
                  : clipboard.raw
                    ? DEFERRED_LINK_OUTCOMES.MARKER_MISSING
                    : DEFERRED_LINK_OUTCOMES.NO_HANDOFF,
            PASTE_TAP_FIELDS
        )
        // the read cleared the stale hand-off, so another tap would find nothing
        if (clipboard.stale) forgetClipboardUrl()
        return { outcome: clipboard.unavailable ? 'declined' : 'no-invite' }
    }
    await restorePayload(payload, 'clipboard', PASTE_TAP_FIELDS)
    // the hand-off is off the clipboard now
    forgetClipboardUrl()
    // the tapped link's own inviter, not an older stash that outranks it; a passive one only when the stash took it
    const acq = payload.acquisitionInvite ? toInviteCode(payload.acquisitionInvite) : ''
    const inviter =
        handoffInviteCode(payload.invite) ??
        (acq && readInviteIntent() === 'acquisition' && readInviteCode() === acq ? acq : '')
    return inviter ? { outcome: 'found', inviter } : { outcome: 'no-invite' }
}

function forgetClipboardUrl(): void {
    try {
        localStorage.removeItem(CLIPBOARD_URL_SEEN_KEY)
    } catch {}
}

/**
 * Privacy: takes a read hand-off off the clipboard. Called after the read flag, so an interrupted clear can't cause a
 * re-read. Single space: some platforms reject writing an empty string.
 */
async function clearClipboardHandoff(): Promise<void> {
    try {
        const { Clipboard } = await import('@capacitor/clipboard')
        await Clipboard.write({ string: ' ' })
    } catch {}
}

/**
 * Set before the content read, like the iOS one-shot: a later launch must not show the paste notice again or credit
 * an account that finished sign-up long ago. Not set by a metadata-only miss: android returns no clip description
 * without input focus, and a later launch must still get its read. False when storage fails, so a broken flag never
 * reads twice.
 */
function claimAndroidClipboardRead(): boolean {
    try {
        if (localStorage.getItem(CLIPBOARD_READ_KEY)) return false
        localStorage.setItem(CLIPBOARD_READ_KEY, '1')
        return true
    } catch {
        return false
    }
}

/**
 * Registration closes install attribution on android: a clipboard read after it, on any later launch and even
 * signed out, would credit a friend whose hand-off this signup did not come from.
 */
export function closeAndroidClipboardHandoff(): void {
    try {
        // the read flag ends the retry too
        localStorage.setItem(CLIPBOARD_READ_KEY, '1')
    } catch {}
}

/** Prompt-free: both checks read clipboard metadata only. Throws when the check itself fails. */
async function clipboardMayHoldUrl(): Promise<boolean> {
    const { clipboardHasStrings, clipboardHasProbableWebUrl } = await import('./clipboard-detect')
    return (await clipboardHasStrings()) && (await clipboardHasProbableWebUrl())
}

/**
 * The clipboard text, read only when it probably holds a url: the hand-off is
 * always one, so most unrelated text never raises the iOS paste prompt or the
 * Android "pasted from your clipboard" notice.
 * A stale hand-off reads as nothing and is cleared, so it cannot surface on a later read.
 */
async function readClipboardHandoff(
    claimRead: () => boolean = () => true
): Promise<{ raw: string | null; stale: boolean; unavailable: boolean; read: boolean }> {
    try {
        if (!(await clipboardMayHoldUrl()) || !claimRead())
            return { raw: null, stale: false, unavailable: false, read: false }
        const { Clipboard } = await import('@capacitor/clipboard')
        const raw = (await Clipboard.read()).value ?? null
        if (raw && isStaleClipboardHandoff(raw)) {
            const stale = !!parseDeferredPayload(raw)
            if (stale) await clearClipboardHandoff()
            return { raw: null, stale, unavailable: false, read: true }
        }
        return { raw, stale: false, unavailable: false, read: true }
    } catch {
        // user declined the paste prompt, or clipboard unavailable
        return { raw: null, stale: false, unavailable: true, read: false }
    }
}

async function restoreReferrerCampaign(attribution: SignupAttributionContext): Promise<void> {
    const stored = signupAnalyticsState() === 'enabled' ? restoreSignupAttribution(attribution) : null
    if (stored) await persistSignupAttribution(stored)
    const { utmSource, utmMedium, utmCampaign, utmContent } = attribution.firstTouch
    captureRestore('referrer', DEFERRED_LINK_OUTCOMES.UTM_REFERRER, {
        has_attribution: !!stored,
        ...(utmSource ? { referrer_utm_source: utmSource } : {}),
        ...(utmMedium ? { referrer_utm_medium: utmMedium } : {}),
        ...(utmCampaign ? { referrer_utm_campaign: utmCampaign } : {}),
        ...(utmContent ? { referrer_utm_content: utmContent } : {}),
    })
    if (stored && typeof posthog.register === 'function') {
        try {
            posthog.register(signupAttributionPosthogProperties(stored))
        } catch {}
    }
}

function deferredAnalyticsAllowed(payload: DeferredPayload): boolean {
    return (
        signupAnalyticsState() === 'enabled' &&
        (!(payload.acquisitionInvite || payload.trackedLink) || trackedLinkAnalyticsAllowed())
    )
}

/**
 * Every later event of this install carries the web id too, including the
 * $identify at signup or login, so the join holds after the app person is
 * created. A $set_once now would be dropped: an anonymous app user has no
 * person yet (person_profiles: identified_only).
 */
export function registerWebDistinctId(payload: DeferredPayload): void {
    if (payload.webDistinctId && deferredAnalyticsAllowed(payload) && typeof posthog.register_once === 'function') {
        try {
            posthog.register_once({ web_distinct_id: payload.webDistinctId })
        } catch {}
    }
}

/**
 * applies a parsed payload (cookies + locale persistence) and returns the
 * sanitized destination + normalized locale. shared by the real restore and
 * the /dev/deferred simulator so there is exactly one apply path.
 */
export function applyDeferredPayload(
    payload: DeferredPayload,
    source: WrittenInviteSource = 'deep_link'
): RestoredContext {
    if (payload.attribution && deferredAnalyticsAllowed(payload)) restoreSignupAttribution(payload.attribution)

    // the invite stash routes /setup past Landing — the only screen with
    // Log In — so it expires after a day (invite-stash.ts): long enough for
    // the install→open→signup funnel across restarts, short enough that an
    // existing user who installed via a friend's link is not kept off Log In
    // (the PR #2346 regression class).
    const invite = handoffInviteCode(payload.invite)
    // a deferred link carries only a bare code — DIRECT, and through the one
    // writer so the type can never be a stale leftover from an earlier flow
    if (invite && handoffOutranks(source, readInviteSource())) stashInvite(invite, EInviteType.DIRECT, source)
    // An explicit invite in the same payload wins: a passive one never replaces it.
    // A tracked link's passive inviter is its own username, so an edited pair is dropped.
    const acquisitionInvite = payload.acquisitionInvite ? toInviteCode(payload.acquisitionInvite) : null
    if (!payload.trackedLink || acquisitionInvite === payload.trackedLink) stashAcquisitionInvite(acquisitionInvite)
    // Badge campaigns do not gate the setup step, so they can safely outlive the
    // session for a network/configuration retry. Preserve the first trimmed
    // spelling; backend resolution is case-insensitive.
    const badgeCampaigns = parsePendingBadgeCampaigns(payload.badgeCampaigns ?? payload.campaign)
    if (badgeCampaigns.length > 0) queuePendingBadgeCampaigns(badgeCampaigns, 30)

    // null, not the English fallback: a garbage payload must never override the device language
    const locale = payload.lang ? resolveLocaleOrNull(payload.lang) : null
    if (locale) persistRestoredLocale(locale)

    // must-map, like openDeepLink: an unmappable dest (off-host, malformed
    // encoding) is dropped, never pushed verbatim into the static export
    const rawDest = payload.dest ? stripLocalePrefix(payload.dest) : null
    const mapped = rawDest ? deepLinkToNativePath(rawDest) : null
    const dest = mapped ? sanitizeRedirectURL(mapped) : null
    return { dest, locale }
}
