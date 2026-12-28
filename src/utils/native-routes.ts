// url helpers for native app dynamic routes.
// in capacitor (static export), dynamic routes don't work — use query params instead.
// on web, use the normal path-based urls.

import { couldBeRecipient, isPlausibleUsername, isReservedRoute } from '@/constants/routes'
import { isAcquisitionSlug, OPEN_LINK_ORIGIN, TRACKED_LINK_ORIGIN } from '@/features/tracked-links/contract'
import { LOTTIE_PROFILE_ENABLED } from '@/constants/dev-tools.consts'
import { isCapacitor } from './capacitor'
import { sanitizeRedirectURL } from './cookie-url.utils'

// Deep links are peanut.me links by definition — that's the host the Android
// App Links filter and the AASA are bound to. Deliberately not derived from
// NEXT_PUBLIC_BASE_URL: a build pointed at a preview origin must still route a
// real peanut.me notification link.
const APP_HOSTS = /^(.+\.)?peanut\.me$/
const HANDOFF_ORIGINS: ReadonlySet<string> = new Set([TRACKED_LINK_ORIGIN, OPEN_LINK_ORIGIN])

export function profileUrl(username: string, native = isCapacitor()): string {
    return native ? `/profile/view?username=${encodeURIComponent(username)}` : `/${username}`
}

export function sendUrl(username: string, native = isCapacitor()): string {
    return native ? `/send?recipient=${encodeURIComponent(username)}` : `/send/${username}`
}

// Pay/send to an arbitrary recipient PATH — covers usernames AND addresses/ENS,
// optionally with chain + amount + token (e.g. `0xabc@1/100usdc`, `vitalik.eth`).
// Web uses the [...recipient] catch-all; native (no dynamic routes) funnels it
// into /send?recipient=, which SendRouterView dispatches by recipient type.
export function recipientPayUrl(path: string, native = isCapacitor()): string {
    return native ? `/send?recipient=${encodeURIComponent(path)}` : `/${path}`
}

export function requestUrl(username: string): string {
    return isCapacitor() ? `/request?recipient=${encodeURIComponent(username)}` : `/request/${username}`
}

export function qrClaimUrl(code: string): string {
    return isCapacitor() ? `/qr?code=${encodeURIComponent(code)}` : `/qr/${code}`
}

export function qrSuccessUrl(code: string): string {
    return isCapacitor() ? `/qr?code=${encodeURIComponent(code)}&view=success` : `/qr/${code}/success`
}

// these always use query params — they route to /pay-request which is a static page
// on both web and native. no dynamic path equivalent exists.
export function chargePayUrl(chargeId: string, context?: string): string {
    const qs = context ? `&context=${encodeURIComponent(context)}` : ''
    return `/pay-request?chargeId=${encodeURIComponent(chargeId)}${qs}`
}

/** `share` is one friend's part of a split bill; the payer page validates it. */
export function requestPotUrl(id: string, share?: string | null): string {
    const qs = share ? `&share=${encodeURIComponent(share)}` : ''
    return `/pay-request?id=${encodeURIComponent(id)}${qs}`
}

export function addMoneyCountryUrl(countryPath: string, native = isCapacitor()): string {
    return native ? `/add-money?country=${encodeURIComponent(countryPath)}` : `/add-money/${countryPath}`
}

export function withdrawCountryUrl(countryPath: string, queryParams?: string, native = isCapacitor()): string {
    if (native) {
        const qs = queryParams ? `&${queryParams.replace('?', '')}` : ''
        return `/withdraw?country=${encodeURIComponent(countryPath)}${qs}`
    }
    return `/withdraw/${countryPath}${queryParams || ''}`
}

export function withdrawBankUrl(countryPath: string, queryParams?: string): string {
    if (isCapacitor()) {
        const qs = queryParams ? `&${queryParams.replace('?', '')}` : ''
        return `/withdraw?country=${encodeURIComponent(countryPath)}&view=bank${qs}`
    }
    return `/withdraw/${countryPath}/bank${queryParams || ''}`
}

/**
 * Maps an incoming deep link — an App-Links URL (https://peanut.me/<path>) or a
 * bare path from a push payload — to the path the native static export can
 * actually render. Dynamic web routes are funnelled through the same query-param
 * helpers used to build outbound links, so `/send/<user>` → `/send?recipient=<user>`,
 * `/qr/<code>` → `/qr?code=<code>`, `/add-money/<country>/bank` →
 * `/add-money?country=<country>&view=bank`, etc. Static routes (e.g. `/card`,
 * `/pay-request`) pass through unchanged.
 *
 * Returns null for an unparseable link or one pointing at another host — an
 * off-domain URL must stay off-domain rather than be rewritten into a bogus
 * in-app path.
 */
export function deepLinkToNativePath(url: string): string | null {
    try {
        return mapDeepLink(url)
    } catch {
        // The whole body is guarded, not just the URL parse: decodeURIComponent
        // throws URIError on a stray `%`, and this runs during render in the
        // notifications list — one malformed ctaDeeplink would blank the page.
        return null
    }
}

function forwardDeferredHandoffParams(searchParams: URLSearchParams): string {
    const params = new URLSearchParams({ pnutdl: '1' })
    for (const key of ['at', 'attribution', 'wid', 'lang', 'invite', 'acq_invite', 'dest']) {
        if (searchParams.getAll(key).length === 1) params.set(key, searchParams.get(key)!)
    }
    for (const key of ['badge_campaign', 'campaign', 'campaignTag']) {
        for (const value of searchParams.getAll(key)) params.append(key, value)
    }
    return `/app?${params}`
}

function mapDeepLink(url: string): string | null {
    // Relative base: push payloads carry the canonical path (`/receipt/<id>`),
    // App Links carry the full URL. Both must resolve.
    const parsed = new URL(url, 'https://peanut.me')
    if (!APP_HOSTS.test(parsed.hostname)) return null

    // A tracked handoff opening the app runs the exported /app bootstrap, which checks its fields.
    if (parsed.pathname.replace(/\/$/, '') === '/home' && parsed.searchParams.has('tl')) {
        if (!HANDOFF_ORIGINS.has(parsed.origin) || parsed.username || parsed.password) return null
        const slug = parsed.searchParams.get('tl')
        if (!isAcquisitionSlug(slug) || parsed.searchParams.getAll('tl').length > 1) return null
        const params = new URLSearchParams({ tl: slug })
        // The handoff names its passive inviter; only the browser's own continuation
        // (tl_seen) also carries the deferred fields. Nothing else reaches /app.
        const continuation = parsed.searchParams.get('tl_seen') === '1'
        if (continuation) params.set('tl_seen', '1')
        const keys = continuation
            ? ['acq_invite', 'pnutdl', 'at', 'attribution', 'wid', 'lang', 'invite']
            : ['acq_invite']
        for (const key of keys) {
            if (parsed.searchParams.getAll(key).length === 1) params.set(key, parsed.searchParams.get(key)!)
        }
        // The badge queue travels as repeated keys; restore sanitizes and caps it.
        if (continuation)
            for (const campaign of parsed.searchParams.getAll('badge_campaign'))
                params.append('badge_campaign', campaign)
        return `/app?${params}`
    }

    // Deferred-payload handoff on peanut.me/home (e.g. Android intent://peanut.me/home?pnutdl=1&...
    // or DownloadQR scans) forwards only deferred-payload fields to /app bootstrap.
    if (parsed.pathname.replace(/\/$/, '') === '/home' && parsed.searchParams.has('pnutdl')) {
        if (!HANDOFF_ORIGINS.has(parsed.origin) || parsed.username || parsed.password) return null
        if (parsed.searchParams.get('pnutdl') !== '1' || parsed.searchParams.getAll('pnutdl').length > 1) return null
        return forwardDeferredHandoffParams(parsed.searchParams)
    }

    // Cross-host iOS Universal Link handoff (https://open.peanut.me/...?pnutdl=1&...):
    // forward only deferred-payload fields to the existing /app bootstrap, which runs
    // parseDeferredPayload + applyDeferredPayload (zero second parser).
    if (parsed.hostname === 'open.peanut.me') {
        if (parsed.origin !== OPEN_LINK_ORIGIN || parsed.username || parsed.password) return null
        if (parsed.searchParams.get('pnutdl') !== '1' || parsed.searchParams.getAll('pnutdl').length > 1) return null
        return forwardDeferredHandoffParams(parsed.searchParams)
    }

    // The fragment is re-attached here rather than inside each branch below:
    // a claim link's password lives in `#p=<password>` and never reaches the
    // server, so a mapper that drops it turns the link into an unclaimable one.
    // Appending once is the only shape a new route branch can't forget.
    const mapped = mapDeepLinkPath(parsed)
    return mapped === null ? null : `${mapped}${parsed.hash}`
}

// null = the path has no native stand-in and must not be navigated to
function mapDeepLinkPath(parsed: URL): string | null {
    const path = parsed.pathname
    const extraParams = parsed.search.replace(/^\?/, '')
    const segments = path.split('/').filter(Boolean)

    /*
     * Bare origin (`https://peanut.me?id=X` / `?chargeId=X`) — the shape legacy
     * withdraw pushes and their stored inbox rows carry. Without this branch the
     * tap landed on the marketing page (web) or was dropped (native); the params
     * are the same two /pay-request dispatches the recipient branch below uses.
     */
    if (segments.length === 0) {
        const chargeId = parsed.searchParams.get('chargeId')
        if (chargeId) return chargePayUrl(chargeId, parsed.searchParams.get('context') ?? undefined)
        const requestId = parsed.searchParams.get('id')
        if (requestId) return requestPotUrl(requestId, parsed.searchParams.get('share'))
        return isCapacitor() ? null : appendParams(path, extraParams)
    }

    // TASK-21683 profile binaries deliberately keep this single /dev route in
    // the static export. Let a tester tap https://peanut.me/dev/lottie-profile
    // to enter it; every other /dev link stays outside the native app.
    if (isCapacitor() && LOTTIE_PROFILE_ENABLED && path === '/dev/lottie-profile') {
        return appendParams(path, extraParams)
    }

    // /app is deliberately not OS-associated: download QRs use the already-
    // shipped /home claim. Keep mapping direct/app-authored and legacy /app
    // URLs for compatibility, collapsing the nonexistent wildcard pages.
    if (segments[0] === 'app') {
        return appendParams('/app', extraParams)
    }

    // Retired Payment limits page (ui#4349): an old link opens Home, not the
    // recipient catch-all's "We don't know any @limits".
    if (segments[0] === 'limits') return '/home'

    if (segments[0] === 'send' && segments[1]) {
        return appendParams(sendUrl(decodeURIComponent(segments.slice(1).join('/'))), extraParams)
    }
    /*
     * `/pay/<recipient>[/<amount><token>]` — every user's "My QR" payload AND the
     * shape payLinkUrl() prints into a shared request link. A bare recipient is a
     * send, on both platforms (the web page redirects to the same place). Anything
     * carrying payment context renders on the web `/pay` catch-all; the native
     * export ships no catch-all page, so it dispatches through /pay-request and
     * the send dispatcher exactly as the root recipient branch below does.
     */
    if (segments[0] === 'pay' && segments[1]) {
        const rest = segments.slice(1)
        const chargeId = parsed.searchParams.get('chargeId')
        const requestId = parsed.searchParams.get('id')
        if (!chargeId && !requestId && rest.length === 1) {
            return appendParams(sendUrl(decodeURIComponent(rest[0])), extraParams)
        }
        if (!isCapacitor()) return appendParams(path, extraParams)
        if (chargeId) return chargePayUrl(chargeId, parsed.searchParams.get('context') ?? undefined)
        if (requestId) return requestPotUrl(requestId, parsed.searchParams.get('share'))
        return appendParams(recipientPayUrl(rest.map(decodeURIComponent).join('/')), extraParams)
    }
    /*
     * Legacy `/request/pay?id=<chargeUuid>` — printed into old shared links.
     * `id` here is a CHARGE uuid, so it must dispatch as chargePayUrl; falling
     * through to the request branch reads "request money from user 'pay'", and
     * the page's own native fallback treats the uuid as a request pot and 404s.
     */
    if (segments[0] === 'request' && segments[1] === 'pay' && segments.length === 2) {
        const chargeId = parsed.searchParams.get('id') ?? parsed.searchParams.get('chargeId')
        if (chargeId) return chargePayUrl(chargeId)
        return appendParams(path, extraParams)
    }
    if (segments[0] === 'request' && segments[1]) {
        return appendParams(requestUrl(decodeURIComponent(segments.slice(1).join('/'))), extraParams)
    }
    if (segments[0] === 'qr' && segments[1]) {
        const code = decodeURIComponent(segments[1])
        return appendParams(segments[2] === 'success' ? qrSuccessUrl(code) : qrClaimUrl(code), extraParams)
    }
    if (segments[0] === 'add-money' || segments[0] === 'withdraw') {
        return rewriteMethodPath(path, extraParams || undefined)
    }
    /*
     * `/invite?code=X` — the invite landing page is stripped from the native
     * export (scripts/native-build.js), so route to the signup flow with the
     * params riding along; the setup page persists ?code= as the session
     * inviteCode cookie (same mechanism as the deferred-install hand-off, and
     * openDeepLink writes the same cookie as a belt-and-suspenders), and a
     * logged-in session on /setup bounces itself home.
     */
    if (isCapacitor() && segments[0] === 'invite') {
        return appendParams('/setup?step=signup', extraParams)
    }
    // `/receipt/<id>?kind=X` — the web receipt page is a server component and is
    // stripped from the static export (scripts/native-build.js), so native routes
    // to the client variant. `kind` rides along in extraParams.
    if (segments[0] === 'receipt' && segments[1]) {
        const id = decodeURIComponent(segments[1])
        return appendParams(isCapacitor() ? `/receipt?id=${encodeURIComponent(id)}` : path, extraParams)
    }
    /*
     * `/<recipient>[/<amount><token>]?chargeId=<uuid>` and `?id=<uuid>` — the
     * shapes getRequestLink() prints into a shared link or an IRL request QR.
     * The catch-all recipient route is disabled in native builds; /pay-request
     * is its stand-in (see (mobile-ui)/pay-request), and it dispatches on the
     * same two params the web catch-all does. The amount/token segment carries
     * no information the charge or request doesn't already hold, so it is
     * dropped rather than encoded.
     *
     * Gated by the same reserved-route/recipient rules the web catch-all uses,
     * so `/rewards?chargeId=x` stays on /rewards instead of landing on
     * /pay-request. Everything else non-reserved only exists on the web: the
     * root recipient catch-all ([...recipient]) is pruned from the native
     * export, so a passthrough here chunk-errors — the /invite class of dead
     * end. Rewrite what has an in-app stand-in, drop the rest (null = the
     * caller does not navigate).
     */
    if (isCapacitor() && !isReservedRoute(path)) {
        if (segments.length >= 1 && segments.length <= 2 && couldBeRecipient(segments[0])) {
            const chargeId = parsed.searchParams.get('chargeId')
            if (chargeId) return chargePayUrl(chargeId, parsed.searchParams.get('context') ?? undefined)
            const requestId = parsed.searchParams.get('id')
            if (requestId) return requestPotUrl(requestId, parsed.searchParams.get('share'))
            /*
             * No charge/request params: a bare `/<username>` is the public profile
             * (mirrors the web catch-all's profile branch); anything else — an
             * amount segment, `user@chain`, address, ENS — is a payment shape and
             * goes to the send dispatcher. Without this branch both fell through
             * to the raw web path, which the static export can't render, and a
             * scanned or deep-linked profile URL dumped the user at home.
             */
            if (segments.length === 1 && isPlausibleUsername(segments[0])) {
                return appendParams(profileUrl(decodeURIComponent(segments[0])), extraParams)
            }
            return appendParams(recipientPayUrl(segments.map(decodeURIComponent).join('/')), extraParams)
        }
        return null
    }

    /*
     * Reserved roots that the native export does not ship (marketing, blog,
     * legal, locale prefixes, redirect slugs…) must return null rather than
     * pass through: the passthrough cold-boots the app to / and reads as a
     * dropped tap. null tells openDeepLink to show the real page in the
     * in-app browser instead. Web keeps the passthrough — every reserved
     * root is a real page there.
     */
    if (isCapacitor() && !NATIVE_EXPORT_ROOTS.has(segments[0].toLowerCase())) {
        return null
    }

    return appendParams(path, extraParams)
}

/*
 * Route roots that exist in the native static export — src/app/(mobile-ui)/* +
 * /setup, minus what scripts/native-build.js disables. Two tests in
 * __tests__/native-routes.test.ts pin it: the AASA drift test walks the App
 * Links path list against this mapper, and the export drift test walks src/app
 * against this set, so a root claimed for the app but missing here — or listed
 * here with no page behind it — fails CI instead of shipping a dead deep link.
 */
export const NATIVE_EXPORT_ROOTS: ReadonlySet<string> = new Set([
    'add-money',
    // Kept for direct/app-authored and legacy links; new QR scans enter via /home.
    'app',
    'badges',
    'card',
    'card-payment',
    'card-recovery',
    'claim',
    'fix-card-signature',
    'history',
    'home',
    // full maintenance sends every user here (TASK-24130)
    'maintenance',
    'pay-request',
    'points',
    'profile',
    'qr',
    'qr-pay',
    'receipt',
    'recover-funds',
    'recover-wallet',
    'request',
    'rewards',
    'send',
    'settings',
    'setup',
    'verified',
    'verify',
    'withdraw',
])

/**
 * True when the path's root segment exists in the native static export.
 * The document click interceptor (useNativeAppLinks) uses this to catch
 * in-app anchors to web-only routes (marketing, help, legal) that the
 * export never built — next/link would land them on the SPA's 404 → home
 * fallback.
 */
export function isNativeExportPath(path: string): boolean {
    const pathname = path.split(/[?#]/)[0]
    if (LOTTIE_PROFILE_ENABLED && pathname === '/dev/lottie-profile') return true
    const root = pathname.split('/').filter(Boolean)[0]
    if (!root) return true // '/' exists in the export (RootRedirect)
    return NATIVE_EXPORT_ROOTS.has(root.toLowerCase())
}

export type InAppNavigation = { kind: 'push'; path: string } | { kind: 'external'; url: string }

/**
 * Where an app-authored link should go: an in-app route push, or a hand-off to
 * the browser. Assigning `window.location` to an absolute peanut.me URL is an
 * off-origin top-level navigation inside the Capacitor WebView, which the shell
 * hands to the OS — so on native the link is mapped through the deep-link
 * mapper first, and only a path the static export renders is pushed. On web,
 * same-origin links push their path; everything else is external. Null for an
 * empty or unparseable link — nothing to navigate to.
 */
export function resolveInAppNavigation(url: string): InAppNavigation | null {
    if (!url) return null
    if (isCapacitor()) {
        const target = deepLinkToNativePath(url)
        const safe = target === null ? null : sanitizeRedirectURL(target)
        if (safe) return { kind: 'push', path: safe }
        return parseExternal(url)
    }
    const safe = sanitizeRedirectURL(url)
    if (safe) return { kind: 'push', path: safe }
    return parseExternal(url)
}

// The request link comes from the charge API, which stores whatever baseUrl the
// creating caller supplied — so it must not be trusted past this boundary. Only
// an https Peanut origin (or the build's own base URL, for previews) may be
// handed to the browser; any other scheme or host is dropped, never opened.
function parseExternal(url: string): InAppNavigation | null {
    let parsed: URL
    try {
        parsed = new URL(url)
    } catch {
        return null
    }
    if (parsed.protocol !== 'https:') return null
    if (!APP_HOSTS.test(parsed.hostname) && parsed.origin !== baseOrigin()) return null
    return { kind: 'external', url: parsed.href }
}

function baseOrigin(): string | null {
    try {
        return new URL(process.env.NEXT_PUBLIC_BASE_URL || 'https://peanut.me').origin
    } catch {
        return null
    }
}

/**
 * Static sub-view segments that carry diagnostic value and no identifier.
 * Everything NOT here and not a route root is treated as an identifier.
 *
 * Honoured only in the sub-view position — `/<root>/<id>/<sub-view>` — so a
 * user whose username collides with one of these (`/bank` is a valid profile
 * link) is still redacted at the identifier position.
 */
const TELEMETRY_SAFE_SEGMENTS = new Set(['success', 'bank', 'manteca', 'crypto', 'us'])

/**
 * The route FAMILY of a deep link, safe to put in telemetry.
 *
 * Dropping the query and the fragment is not enough: identifiers also travel
 * in path segments, and some of them are bearer secrets. `/qr/<16-char code>`
 * reaches telemetry before the user has claimed the QR, and the claim API
 * binds a code to the first authenticated account that presents it — so a
 * reader of the analytics stream could race the intended owner and take the
 * QR permanently. `/claim/<id>`, `/receipt/<id>` and `/profile/<username>`
 * are the same shape with lower stakes.
 *
 * Fail closed: a segment is kept only when it is a known route root
 * (NATIVE_EXPORT_ROOTS, which the AASA drift test already pins) or a known
 * static sub-view. Anything else becomes `:id`. A route added to
 * NATIVE_EXPORT_ROOTS is therefore covered here the moment it is declared,
 * and a route that is NOT declared degrades to `:id` rather than leaking.
 *
 * Position is not used: a locale or other prefix must not shift a root out of
 * the window and silently turn the whole path into placeholders.
 *
 * @param value - A deep-link URL or path, with or without scheme, query or
 *   fragment.
 * @returns The same shape with query and fragment removed and every
 *   identifier-bearing path segment replaced by `:id`.
 *
 * @example
 * redactNativePath('https://peanut.me/qr/aB3xK9mQ2pL7vN4z')  // => 'https://peanut.me/qr/:id'
 * redactNativePath('/claim?c=8453#p=SECRET')                 // => '/claim'
 * redactNativePath('/add-money/belgium/bank')                // => '/add-money/:id/bank'
 * redactNativePath('/qr/aB3xK9mQ2pL7vN4z/success')           // => '/qr/:id/success'
 */
export function redactNativePath(value: string): string {
    const beforeQuery = value.split('#')[0].split('?')[0]
    // Keep scheme://host so a peanut.me universal link stays distinguishable
    // from a custom-scheme launch — neither carries an identifier. Userinfo
    // (`https://secret@peanut.me/…`) is dropped: it is attacker-controlled
    // input on a link and would otherwise ride into telemetry intact.
    const authority = beforeQuery.match(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i)?.[0] ?? ''
    const prefix = authority.replace(/\/\/[^/]*@/, '//')
    const path = beforeQuery.slice(authority.length)
    const segments = path.split('/')
    const redacted = segments
        .map((segment, i) => {
            if (segment === '') return segment
            if (NATIVE_EXPORT_ROOTS.has(segment)) return segment
            // sub-view position only: two after a root, `/qr/<code>/success`
            const underRoot = i >= 2 && NATIVE_EXPORT_ROOTS.has(segments[i - 2])
            if (underRoot && TELEMETRY_SAFE_SEGMENTS.has(segment)) return segment
            return ':id'
        })
        .join('/')
    return `${prefix}${redacted}`
}

function appendParams(base: string, params: string): string {
    if (!params) return base
    return `${base}${base.includes('?') ? '&' : '?'}${params}`
}

/**
 * rewrites a dynamic method.path for capacitor mode.
 * converts paths like /add-money/belgium/bank → /add-money?country=belgium&view=bank
 * and /withdraw/be/bank → /withdraw?country=be&view=bank
 * on web, returns the path unchanged.
 */
export function rewriteMethodPath(path: string, extraParams?: string, native = isCapacitor()): string {
    if (!native) return extraParams ? `${path}${path.includes('?') ? '&' : '?'}${extraParams}` : path

    // parse paths like /add-money/{country}/bank or /withdraw/{country}/bank
    const addMoneyMatch = path.match(/^\/add-money\/([^/?]+)(?:\/([^/?]+))?/)
    if (addMoneyMatch) {
        const country = addMoneyMatch[1]
        const subView = addMoneyMatch[2] // bank, manteca, etc.
        // static routes, not [country] — same carve-out as withdraw below
        if (country === 'crypto' || country === 'us' || country === 'pix' || country === 'options') {
            return extraParams ? `${path}${path.includes('?') ? '&' : '?'}${extraParams}` : path
        }
        let url = `/add-money?country=${country}`
        if (subView) url += `&view=${subView}`
        if (extraParams) url += `&${extraParams}`
        return url
    }

    const withdrawMatch = path.match(/^\/withdraw\/([^/?]+)(?:\/([^/?]+))?/)
    if (withdrawMatch) {
        const country = withdrawMatch[1]
        const subView = withdrawMatch[2]
        // static routes, not [country]
        // new-pix-key: a retired page kept as an alias for links already delivered
        if (country === 'manteca' || country === 'crypto' || country === 'pix' || country === 'new-pix-key') {
            return extraParams ? `${path}${path.includes('?') ? '&' : '?'}${extraParams}` : path
        }
        let url = `/withdraw?country=${country}`
        if (subView) url += `&view=${subView}`
        if (extraParams) url += `&${extraParams}`
        return url
    }

    // not a dynamic route — return as-is
    return extraParams ? `${path}${path.includes('?') ? '&' : '?'}${extraParams}` : path
}
