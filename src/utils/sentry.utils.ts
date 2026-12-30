import type { SeverityLevel } from '@sentry/nextjs'
import * as Sentry from '@/utils/sentry-lazy'
import { ApiErrorCode } from '@/constants/api-enums.generated'

import { type JSONValue } from '../interfaces/interfaces'
import { isMutatingMethod } from '../../sentry.utils'
import { getConnectivityGeneration, hasRecentFailure, reportNetworkError } from './connectivity'
import { canUseNativeHttp, nativeHttpRequest } from './native-http'
import { ConnectionTimeoutError, MutationResponseTimeoutError } from './connection-timeout-error'
import { isOfferedStepRefusalStatus, reportOfferedStepRefused, type OfferedStepContext } from './offered-step-refusal'
import { apiRouteTemplate } from './performance-analytics'

export { ConnectionTimeoutError, MutationResponseTimeoutError } from './connection-timeout-error'

/**
 * Endpoint + status combinations to skip reporting.
 * These are expected responses, not errors.
 * Pattern can be a string (exact match) or regex.
 *
 * `errorCodes` narrows a rule to specific `error` values in the response body.
 * Use it when a status is expected for one known outcome but would still be
 * worth reporting for anything else that shares it.
 */
const SKIP_REPORTING: Array<{ pattern: string | RegExp; statuses: number[]; errorCodes?: string[] }> = [
    // /get-user is the auth-status probe — 401/404 mean stale JWT, expected, not a server bug.
    { pattern: /\/get-user(?:\b|$)/, statuses: [400, 401, 403, 404] },
    // Exact username checks are deliberately quota-limited. The service maps
    // 429 into normal retry-later UI, so it is product state rather than an
    // incident signal. Keep this endpoint-specific; other /users 429s report.
    { pattern: /\/users\/username\/check(?:[/?#]|$)/, statuses: [429] },
    { pattern: /users/, statuses: [400, 401, 403, 404] },
    { pattern: /perks/, statuses: [400, 401, 403, 404] },
    // /invites/validate 400 = "Invalid Invite": the user mistyped an invite code.
    // 409 = a code that resolves to a campaign only, which validateInviteCode
    // reads as a success (`typedCampaignOnly`). Both are expected outcomes of a
    // typed code, surfaced inline to the user — not server bugs.
    { pattern: /\/invites\/validate/, statuses: [400, 409] },
    // NOT here on purpose: /bridge/exchange-rate 429. It looks like ordinary
    // quota noise and is not: it is the only alert for the open FX-stampede P2
    // behind it. It reports until the keyed single-flight fix in no-cache.ts
    // lands.
    // /tokens/price 404 means the API has no fresh price for the token right
    // now. The UI then shows no USD label, so it is a degraded display, never a
    // wrong number: no withdrawal or request payment reads it (TASK-23850). The
    // backend already downgraded its own log to warn for this exact reason
    // (PEANUT-API-75); reporting it from the client re-created the same
    // page-per-lookup noise as PEANUT-UI-QKY.
    { pattern: /\/tokens\/price\/?(?:[?#]|$)/, statuses: [404] },
    // Public FX pair misses and validation failures are expected user/input
    // outcomes, not backend incidents. 503 is included deliberately: it means a
    // provider leg is momentarily absent, which peanut-api already reports with
    // the upstream cause attached. Reporting it here too would multiply one
    // incident by every mounted hook and its retries — the merchant page alone
    // runs three — and bury the backend signal that can actually be acted on.
    { pattern: /\/fx\/rate(?:\?|$)/, statuses: [400, 404, 429, 503] },
    // The backend publishes no card comparison for this currency; useCardMarkupRate
    // returns null on this 404 and the caller renders no row (PEANUT-UI-T2E).
    { pattern: /\/fx\/card-markup(?:\?|$)/, statuses: [404], errorCodes: ['FX_CARD_MARKUP_UNAVAILABLE'] },
    // qr-payment/init: 400 = open QR awaiting merchant amount; 422 = a QR the
    // provider can't decode (bad/expired/unsupported) — both are user-input
    // outcomes shown to the user, not server bugs. (BE peanut-api-ts #1041.)
    { pattern: /qr-payment\/init/, statuses: [400, 422] },
    // 409 on the same route is expected for two outcomes: the charge the cashier
    // rang up on the till timed out (BE peanut-api-ts #1484), and a retry that
    // met the in-flight attempt already holding this scan's idempotency key
    // (peanut-api-ts #1500) — the retry guard doing precisely its job, which
    // would otherwise page us for every rescued scan.
    //
    // QR_INIT_KEY_MISMATCH is deliberately NOT here. The client derives a key
    // per (scan, amount), so that code can only mean our own derivation broke —
    // it should reach Sentry. Scoped to codes for the same reason as before: an
    // unlisted conflict on this route still reports.
    {
        pattern: /qr-payment\/init/,
        statuses: [409],
        errorCodes: [ApiErrorCode.PAYMENT_DESTINATION_EXPIRED, ApiErrorCode.QR_INIT_IN_PROGRESS],
    },
    // Rain card secrets endpoints are intentionally rate-limited (5/min) — a
    // 429 here is an expected outcome surfaced to the user, not a server bug.
    { pattern: /\/rain\/cards\/[^/]+\/details/, statuses: [429] },
    { pattern: /\/rain\/cards\/[^/]+\/pin/, statuses: [429] },
    // /withdraw/prepare 425 is Rain's withdrawal-signature cooldown — surfaced
    // to the user via the cooldown modal + floating timer. Normal UX state,
    // not an error; would otherwise flood Sentry on every retry.
    { pattern: /\/rain\/cards\/withdraw\/prepare/, statuses: [425] },
    // /rain/cards/funding 409 collateral_not_deployed: Rain has not deployed the
    // card's collateral contract yet (it follows the application's approval).
    // Funding is set up later from the card screen or Home; nothing is lost.
    // collateral_unavailable and every other 409 here still report.
    { pattern: /\/rain\/cards\/funding(?:[?#]|$)/, statuses: [409], errorCodes: ['collateral_not_deployed'] },
    // /rhino/status/{address} 404 = the deposit address has received nothing yet, which
    // getDepositAddressStatus reads as not started. Only that body: any other 404 reports.
    { pattern: /\/rhino\/status\//, statuses: [404], errorCodes: ['No update found for given deposit address'] },
    // /send-links/{pubKey} 404 = link not yet indexed (DB replication lag) or a
    // mistyped/withdrawn link — both expected, surfaced by the polling/claim UI.
    // The claim-success poller hits this every second until the claim lands.
    { pattern: /\/send-links\/0x[0-9a-fA-F]{40}/, statuses: [404] },
    // /ens/{name} 404 = the name holds no address record. `resolveEns` handles
    // it by returning undefined and the UI says so inline, so it is a typed-input
    // outcome, not a server bug. The name is a PATH segment, so every miss also
    // opened its own issue carrying the raw value the user typed. The reverse
    // route is excluded: it answers 200 with `{ name: null }` and never 404s.
    { pattern: /\/ens\/(?!reverse\/)[^/]+$/, statuses: [404] },
]

/**
 * URLs whose request OR response body carries sensitive data wholesale.
 * For these, the body is replaced with '[REDACTED]' before being attached
 * to Sentry — covers card secrets, KYC submissions, send-link passwords,
 * auth credentials.
 */
const BODY_SENSITIVE_URLS: RegExp[] = [
    // Card secrets — PIN, CVV, details
    /\/rain\/cards\/[^/]+\/(?:pin|cvv|details)(?:[/?]|$)/,
    // Card creation/update — Rain backend, holder PII
    /\/rain\/cards(?:\?|$)/,
    /\/rain\/cardholders/,
    // Send-link passwords
    /\/send-link\/(?:create|verify-password|claim|set-password)/,
    /\/verify-password/,
    // Auth — login, signup, password set/reset
    /\/(?:login|signup|register|set-password|reset-password|change-password)/,
    // The user's own verified postal address — the whole body is the address
    /\/users\/me\/verified-address(?:[/?]|$)/,
    // Profile and identity saves — name, address, tax number, citizenship, residence
    /\/update-user(?:[/?]|$)/,
    // The new email address
    /\/users\/email-change(?:[/?]|$)/,
    /\/users\/identity(?:[/?]|$)/,
    /\/users\/residence-change\/start(?:[/?]|$)/,
    // KYC — Bridge, Sumsub, Manteca
    /\/kyc\/(?:start|submit|update)/,
    /\/bridge\/customers/,
    /\/manteca\/(?:user|widgets)/,
    /\/users\/manteca\/limit-increase(?:[/?]|$)/,
    /\/sumsub\/(?:applicant|token)/,
]

/**
 * Lowercased + underscore/hyphen-stripped field names whose values should
 * be redacted recursively. Identity fields (userId, username, email,
 * inviteCode) are intentionally NOT in this set — they're already in
 * PostHog and Hugo wants them queryable in Sentry too.
 *
 * IMPORTANT: this is an EXACT-MATCH set. We deliberately do NOT
 * substring-match because Peanut has first-class onchain addresses
 * everywhere — `walletAddress`, `recipientAddress`, `tokenAddress`,
 * `sdaAddress`, `depositAddress`, `destinationAddress`, `payerAddress`.
 * Those are public chain data that MUST stay visible for debugging
 * onchain flows. Substring-matching on `address` would clobber every
 * one of them. Same for `pin`, `token`, `seed` — share names with
 * non-sensitive concepts.
 */
const SENSITIVE_KEYS = new Set([
    // Passwords + secrets
    'password',
    'pwd',
    'passphrase',
    'secret',
    'secretkey',
    'apikey',
    'apitoken',
    'bearer',
    'authtoken',
    'jwt',
    'token',
    'sessiontoken',
    'refreshtoken',
    'accesstoken',
    'idtoken',
    'privatekey',
    'mnemonic',
    'seed',
    'seedphrase',
    'recoveryphrase',
    // Card data
    'pan',
    'cardnumber',
    'cvv',
    'cvc',
    'securitycode',
    'cardpin',
    'pin',
    'cardholdername',
    'expirydate',
    'expirymonth',
    'expiryyear',
    'expmonth',
    'expyear',
    // Government IDs (English + Bridge long-form)
    'ssn',
    'socialsecurity',
    'socialsecuritynumber',
    'taxid',
    'taxidentificationnumber',
    'tin',
    'dni',
    'cuit',
    'cuil',
    'rfc',
    'curp',
    'nif',
    'governmentid',
    'governmentidnumber',
    'nationality',
    'citizenship',
    'countryofbirth',
    'cityofbirth',
    'documentnumber',
    'passport',
    'passportnumber',
    'driverslicense',
    'licensenumber',
    'idnumber',
    'nationalid',
    'nationalidnumber',
    // Manteca (Spanish + proof-of-funds review notes)
    'documento',
    'numerodocumento',
    'numerodedocumento',
    'usercomment',
    'rejectioncomment',
    // Bank account numbers
    'iban',
    'swift',
    'bic',
    'sortcode',
    'routingnumber',
    'accountnumber',
    'bankaccountnumber',
    'cbu',
    'cvu',
    'clabe',
    // PII — names (English + Manteca Spanish)
    'firstname',
    'lastname',
    'fullname',
    'givenname',
    'familyname',
    'surname',
    'middlename',
    'mothername',
    'mothersmaidenname',
    'maidenname',
    'customerfirstname',
    'customerlastname',
    'accountownername',
    'businessname',
    'nombre',
    'apellido',
    // PII — address. NOTE: `address` alone is NOT here — onchain addresses
    // (walletAddress, recipientAddress, etc.) must stay visible for
    // debugging onchain flows.
    'street',
    'streetaddress',
    'street1',
    'street2',
    'street3',
    'streetline1',
    'streetline2',
    'streetline3',
    'addressline1',
    'addressline2',
    'addressline3',
    'billingaddress',
    'homeaddress',
    'mailingaddress',
    'residentialaddress',
    'permanentaddress',
    'direccion',
    'domicilio',
    'town',
    'postalcode',
    'zipcode',
    'zip',
    'postcode',
    // PII — DOB / contact
    'dob',
    'dateofbirth',
    'birthdate',
    'birthday',
    'phone',
    'phonenumber',
    'mobilenumber',
    'telephone',
    'telefono',
    // 2FA / OTP
    'otp',
    'verificationcode',
    'totpsecret',
    'twofactor',
    'twofactorsecret',
])

function normalizeKey(key: string): string {
    return key.toLowerCase().replace(/[_-]/g, '')
}

function isSensitiveKey(key: string): boolean {
    return SENSITIVE_KEYS.has(normalizeKey(key))
}

function isSensitiveUrl(url: string | undefined): boolean {
    if (!url) return false
    return BODY_SENSITIVE_URLS.some((pattern) => pattern.test(url))
}

/**
 * Recursively redacts sensitive keys in any object — applied to both
 * request bodies AND response bodies before they ship to Sentry.
 */
export function scrubObject(value: unknown, depth = 0): unknown {
    if (depth > 10) return '[REDACTED: max depth]'
    if (value === null || value === undefined) return value
    if (typeof value !== 'object') return value
    if (Array.isArray(value)) return value.map((item) => scrubObject(item, depth + 1))
    // Prototype-pollution defense — two layers, both required:
    //   1. `Object.create(null)` so `out` has no prototype to pollute.
    //   2. `Object.defineProperty` with explicit descriptor instead of
    //      `out[key] = …`. The former is recognised by CodeQL's taint
    //      analysis as a sanitizer; the latter triggers
    //      js/prototype-polluting-assignment even when keys are validated
    //      because CodeQL can't prove the runtime check is complete.
    //   3. Explicit skip of __proto__ / constructor / prototype — belt
    //      and braces; redundant with (1) but documents intent.
    const out: Record<string, unknown> = Object.create(null)
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
        Object.defineProperty(out, key, {
            value: isSensitiveKey(key) ? '[REDACTED]' : scrubObject(val, depth + 1),
            writable: true,
            enumerable: true,
            configurable: true,
        })
    }
    return out
}

export const sanitizeRequestBody = (url: string, body: BodyInit | null | undefined): BodyInit | string | null => {
    if (body == null) return null
    if (isSensitiveUrl(url)) return '[REDACTED: sensitive endpoint]'
    // String bodies — try JSON parse, scrub, re-stringify; otherwise pass through.
    if (typeof body === 'string') {
        try {
            return JSON.stringify(scrubObject(JSON.parse(body)))
        } catch {
            return body
        }
    }
    return body
}

/**
 * Sanitize response bodies before they land in Sentry `extra`. Same
 * URL + key-scrubbing as request bodies.
 */
export const sanitizeResponseBody = (url: string, body: unknown): unknown => {
    if (isSensitiveUrl(url)) return '[REDACTED: sensitive endpoint]'
    return scrubObject(body)
}

/**
 * Map URL → feature tag so Sentry issues can be filtered by product surface
 * without wrapping every call site. Add new entries here as features grow.
 */
// First match wins, so the narrower QR rule precedes the general Manteca one.
const FEATURE_TAGS: Array<{ pattern: RegExp; tag: string }> = [
    { pattern: /\/rain\//, tag: 'card' },
    { pattern: /\/manteca\/qr-payment\//, tag: 'qr-pay' },
    { pattern: /\/manteca\//, tag: 'manteca' },
    { pattern: /\/fx\//, tag: 'fx' },
]

function getFeatureTag(url: string): string | null {
    for (const rule of FEATURE_TAGS) {
        if (rule.pattern.test(url)) return rule.tag
    }
    return null
}

/**
 * Find the rule that suppresses this endpoint + status combo, if any.
 * A rule with `errorCodes` still has to be checked against the response body —
 * see `bodyCarriesSkippedCode`.
 */
function findSkipRule(url: string, status: number): (typeof SKIP_REPORTING)[number] | undefined {
    return SKIP_REPORTING.find((rule) => {
        const matches = typeof rule.pattern === 'string' ? url.includes(rule.pattern) : rule.pattern.test(url)
        return matches && rule.statuses.includes(status)
    })
}

/**
 * Does the response body carry one of the rule's `errorCodes`? Most routes
 * send `{ error, message }` with the code in `error`; the Rain funding routes
 * send `{ error, code }` with the code in `code`. A body that failed to parse
 * as JSON arrives here as text and is matched whole.
 */
function bodyCarriesSkippedCode(codes: string[], body: JSONValue): boolean {
    const fields =
        typeof body === 'string'
            ? [body]
            : typeof body === 'object' && body !== null && !Array.isArray(body)
              ? [body.error, body.code].filter((field) => field != null).map(String)
              : []
    return codes.some((skipped) => fields.some((field) => field.includes(skipped)))
}

/**
 * Server-side budget — deliberately UNCHANGED at the historical 10s.
 *
 * A server fetch runs inside a Vercel function, so it must abort before the
 * platform kills the function, otherwise we leak an opaque 504 instead of
 * owning the error. The old comment here put that ceiling at 15s; today
 * `vercel.json` says `maxDuration: 300` — but that entry declares the glob
 * `app/api/**` while this project keeps its routes under `src/app/api/`, and
 * Vercel requires the `src/` prefix for src-directory projects, so the entry
 * currently matches nothing. The real ceiling is therefore the project default
 * (300s with Fluid compute, far lower without), which cannot be read from the
 * repo.
 *
 * Raising this buys little — a Vercel→api.peanut.me call is a datacenter hop,
 * not a mobile network — and risks sitting ABOVE an unverified ceiling, which
 * would reintroduce exactly the 504s the original 10s existed to prevent. So it
 * stays put until the ceiling is confirmed. See the PR for the follow-up.
 */
export const SERVER_FETCH_TIMEOUT_MS = 10_000

/**
 * Client-side budget — the actual fix. No platform ceiling applies in a
 * browser, only real mobile networks, and 10s sat below the page load itself in
 * high-latency markets (Nigeria p90 LCP 11.3s vs 6.1s globally), aborting
 * healthy requests and reporting them as failures. React Query retries and the
 * one idempotent transport retry multiply it; the worst-case total for the
 * default retry strategy is pinned in `sentry.utils.test.ts`.
 */
export const CLIENT_FETCH_TIMEOUT_MS = 20_000
export const TRANSPORT_TIMEOUT_RETRY_DELAY_MS = 300

/*
 * How long a tokenless native read waits on the OS HTTP client before it tries the WebView.
 * On some phones the OS client hangs on a fresh install while the WebView works (canary
 * `native:fail`), and the full 20s leg outlived the 15s setup timeout (PEANUT-UI-TC8). A read is
 * safe to send twice; a mutation keeps the full leg so it is never sent twice.
 */
export const NATIVE_FIRST_READ_LEG_MS = 4_000

/*
 * Floor for a single transport leg. Below this the budget pool is spent and a
 * further leg cannot complete anything — attempting one would only add latency
 * to a failure the caller is already going to see.
 */
export const MIN_TRANSPORT_LEG_MS = 250

// A leg timer firing this late means the JS thread was frozen (app or tab suspended), not a slow network.
export const SUSPENDED_TIMER_SLACK_MS = 5_000

/**
 * `NEXT_PUBLIC_FETCH_TIMEOUT_MS` is an explicit override of both budgets. It
 * must be a positive integer of milliseconds within the 32-bit timer range:
 * `parseInt` would have accepted `"30s"` as 30 and `"0"` as 0, and anything
 * above 2^31-1 overflows setTimeout and clamps to ~1ms — every one of which
 * aborts requests instantly. Malformed values fall back to the default rather
 * than bricking fetches. Both inputs are parameters so the function stays pure:
 * jsdom always defines `window`, so the server branch is otherwise unreachable
 * from tests.
 */
const MAX_TIMER_MS = 2_147_483_647

export const resolveDefaultTimeoutMs = (
    isServer: boolean,
    override: string | undefined = process.env.NEXT_PUBLIC_FETCH_TIMEOUT_MS
): number => {
    const parsed = Number(override)
    if (override && Number.isInteger(parsed) && parsed > 0 && parsed <= MAX_TIMER_MS) return parsed
    return isServer ? SERVER_FETCH_TIMEOUT_MS : CLIENT_FETCH_TIMEOUT_MS
}

const DEFAULT_TIMEOUT_MS = resolveDefaultTimeoutMs(typeof window === 'undefined')

const getErrorLevelFromStatus = (status: number): SeverityLevel => {
    if (status >= 500) return 'error'
    if (status >= 400) return 'warning'
    return 'info'
}

const sanitizeHeaders = (headers: RequestInit['headers']): Record<string, unknown> | undefined => {
    if (!headers) return undefined

    const sanitized: Record<string, unknown> = { ...headers }
    const sensitiveHeaders = [
        'authorization',
        'cookie',
        'set-cookie',
        'x-auth-token',
        'x-username-hold',
        'api-key',
        'x-api-key',
        'apikey',
        'md-api-key', // Manteca
        'x-app-token', // Sumsub
        'x-app-access-sig',
        'x-app-access-ts',
        'x-step-up-token', // step-up proof (src/services/step-up.ts), replayable for 5 minutes
    ]

    for (const key of Object.keys(sanitized)) {
        if (sensitiveHeaders.includes(key.toLowerCase())) {
            sanitized[key] = '[REDACTED]'
        }
    }

    return sanitized
}

// Sanitize URL for fingerprinting by replacing IDs with placeholders
export const sanitizeUrl = (url: string) => {
    return (
        url
            // Replace numeric IDs in path
            .replace(/\/\d+(?=\/|$)/g, '/{id}')
            // Replace UUIDs in path
            .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/{uuid}')
            /*
             * Hex identifiers in the path — wallet addresses, tx hashes, send-link
             * ids. Without this every address opened its own Sentry issue holding
             * a single event: `/rhino/status/0xfe73…`, `/rhino/status/0x0f78…` and
             * `/send-links/claim/<hash>/associate-user` were three issues for one
             * phenomenon. 16+ chars so short hex-looking slugs stay intact, and the
             * `/`-anchored prefix keeps this off query values (handled below).
             */
            .replace(/\/(?:0x)?[0-9a-f]{16,}(?=[/?]|$)/gi, '/{hash}')
            // Tron and Solana deposit addresses are base58, which the hex rule cannot see.
            .replace(/(\/rhino\/(?:reset-)?status\/)[1-9A-HJ-NP-Za-km-z]{32,}(?=[/?]|$)/g, '$1{address}')
            /*
             * Usernames are free text, so no shape rule can catch them — the route
             * is the only signal. One timeout on a profile lookup was one issue per
             * username looked up.
             */
            .replace(/\/users\/username\/[^/?]+/gi, '/users/username/{value}')
            /*
             * Same for the ENS resolver: the name is a path segment, so a 5xx
             * or a timeout on the route grouped by whatever the user typed.
             * `reverse` is a fixed sub-route, not a name.
             */
            .replace(/\/ens\/(?!reverse\/)[^/?]+/gi, '/ens/{value}')
            // Replace numeric IDs in query params. Anchored to the end of the
            // value: unanchored, this ate the leading 0 of an 0x-prefixed
            // address and left `{id}xaf88d065`, so every wallet still got its
            // own fingerprint AND the value was unreadable.
            .replace(/([?&][^=&]*=)\d+(?=&|$)/g, '$1{id}')
            /*
             * Then every remaining query value. Normalizing only the numeric ones
             * left each enum value of a param as its own Sentry issue: one 429 on
             * /bridge/exchange-rate was three issues (accountType=iban / clabe / gb,
             * PEANUT-UI-SGN / SQ4 / SSA) for a single upstream fault. The param
             * names still separate genuinely different calls, and the raw URL stays
             * on the event as `extra.url`.
             *
             * The lookahead skips values the numeric pass already replaced, so
             * fingerprints that were correct before this change keep grouping into
             * their existing issue instead of forking a new one.
             */
            .replace(/([?&][^=&]*=)(?!\{id\})[^&]*/g, '$1{value}')
    )
}

/**
 * Sanitized path for Sentry tag values. The origin is stripped so staging and
 * production share one route value — `environment` already separates them —
 * and so the tag reads as the endpoint it names.
 */
export const routeTag = (url: string): string => sanitizeUrl(url).replace(/^https?:\/\/[^/]+/, '') || '/'

/** Share of read (non-mutating) request timeouts reported to Sentry. */
export const READ_TIMEOUT_SAMPLE_RATE = 0.1

/** Repeats of one failing read inside this window are counted, not reported. */
export const NON_OK_REPORT_WINDOW_MS = 5 * 60_000
const MAX_TRACKED_NON_OK = 200
const nonOkReports = new Map<string, { reportedAt: number; suppressed: number }>()

/*
 * A read that fails keeps failing on every poll, retry and mounted consumer: one
 * client produced 656 events in 5.5h for a single /rain/cards 401 (PEANUT-UI-R6Y)
 * and 116 in 41s for a /users/history 429 (PEANUT-UI-SGK). The first report per
 * window says the same thing. Mutations never pass through here: each is a
 * distinct user action, and a suppressed one would hide a money-flow failure.
 *
 * Keyed by the full URL, not the sanitized fingerprint: two deposits polled at
 * /rhino/status/{address} are two failures, and the second must still report.
 * A storm is one URL repeating, so it is still collapsed.
 */
function claimNonOkReport(key: string, now: number): { report: boolean; suppressedSinceLast: number } {
    const previous = nonOkReports.get(key)
    if (previous && now - previous.reportedAt < NON_OK_REPORT_WINDOW_MS) {
        previous.suppressed++
        return { report: false, suppressedSinceLast: previous.suppressed }
    }
    nonOkReports.delete(key)
    nonOkReports.set(key, { reportedAt: now, suppressed: 0 })
    if (nonOkReports.size > MAX_TRACKED_NON_OK) nonOkReports.delete(nonOkReports.keys().next().value as string)
    return { report: true, suppressedSinceLast: previous?.suppressed ?? 0 }
}

/** Test-only: forget which failing reads were already reported. */
export function resetNonOkReportThrottle(): void {
    nonOkReports.clear()
}

const reportNonOkResponse = async (
    url: string,
    options: RequestInit,
    response: Response,
    redactTelemetry = false,
    callerReportsFailures = false,
    signal?: AbortSignal,
    offeredStep?: OfferedStepContext
): Promise<void> => {
    if (response.ok) return
    // A step the API offered: its 4xx is the one offered-step warning, not also a generic
    // report, and no skip rule hides it. 401, 429 and 5xx take the paths below.
    if (offeredStep && isOfferedStepRefusalStatus(response.status)) {
        // Only the code and the fields that name a next step are read; nothing renders this body.
        const body: unknown = await response
            .clone()
            .text()
            .then((text) => JSON.parse(text) as unknown)
            .catch(() => null)
        if (signal?.aborted) return
        const method = (options.method || 'GET').toUpperCase()
        // A read repeats on every poll and remount: one report per URL per window, as below.
        if (!isMutatingMethod(method) && !claimNonOkReport(`${method} ${url} ${response.status}`, Date.now()).report)
            return
        // The API's route template, so ids never split a group; a path it does not list keeps its sanitized form.
        const template = apiRouteTemplate(url.replace(/^https?:\/\/[^/]+/, ''))
        const path = template === '/unmatched' ? routeTag(url).split('?')[0] : template
        reportOfferedStepRefused({
            ...offeredStep,
            route: `${method} ${path}`,
            status: response.status,
            body,
        })
        return
    }
    if (callerReportsFailures) {
        Sentry.addBreadcrumb({
            category: 'fetch',
            level: 'warning',
            message: 'Request failed (reported by caller)',
            data: {
                route: redactTelemetry ? '[redacted]' : routeTag(url),
                method: options.method || 'GET',
                status: response.status,
            },
        })
        return
    }
    if (redactTelemetry) {
        Sentry.captureMessage(`Request failed with status ${response.status}`, {
            level: getErrorLevelFromStatus(response.status),
            extra: { method: options.method || 'GET', status: response.status },
        })
        return
    }
    // Skip both the console warn AND Sentry submission for expected
    // non-2xx responses (username availability 404, get-user-from-cookie
    // 401 on cleared session, etc). Logging them clutters DevTools and
    // gets picked up by forward-logs-shared as Sentry breadcrumbs.
    const skipRule = findSkipRule(url, response.status)
    // Missing /users routes must reach Sentry even when domain 404s are expected.
    const users404 = response.status === 404 && /\/users(?:[/?#]|$)/.test(url)
    if (skipRule && !skipRule.errorCodes && !users404) return

    let errorContent: JSONValue
    try {
        errorContent = await response.clone().json()
    } catch {
        errorContent = await response
            .clone()
            .text()
            .catch(() => '')
    }

    if (signal?.aborted) return

    if (
        users404 &&
        skipRule &&
        !(
            typeof errorContent === 'object' &&
            errorContent !== null &&
            !Array.isArray(errorContent) &&
            errorContent.code === 'route_not_found'
        )
    )
        return

    // A scoped rule suppresses only its own codes. Any other failure sharing
    // the status falls through and is reported.
    if (skipRule?.errorCodes && bodyCarriesSkippedCode(skipRule.errorCodes, errorContent)) return

    const method = options.method || 'GET'
    let suppressedSinceLast = 0
    if (!isMutatingMethod(method)) {
        const claim = claimNonOkReport(`${method} ${url} ${response.status}`, Date.now())
        if (!claim.report) return
        suppressedSinceLast = claim.suppressedSinceLast
    }

    // console.info, not error — captureConsoleIntegration listens on error, so
    // an error here would be a SECOND Sentry event for every non-2xx in the
    // app, grouped by this call site rather than by request. The explicit
    // captureMessage below is the real report: it fingerprints on
    // [method, url, status] and carries headers, body and response.
    console.info(`Request to ${String(url).replace(/[\r\n]/g, '')} failed with status ${response.status}`)
    const featureTag = getFeatureTag(url)
    Sentry.withScope((scope) => {
        // Set fingerprint to group similar errors
        scope.setFingerprint([method, sanitizeUrl(url), String(response.status)])
        scope.setTag('route', routeTag(url))
        scope.setTag('http.method', method)
        if (featureTag) scope.setTag('feature', featureTag)

        Sentry.captureMessage(`${method} to ${url} failed with status ${response.status}`, {
            level: getErrorLevelFromStatus(response.status),
            extra: {
                url,
                method,
                requestHeaders: sanitizeHeaders(options.headers || {}),
                requestBody: sanitizeRequestBody(url, options.body),
                status: response.status,
                response: sanitizeResponseBody(url, errorContent),
                ...(suppressedSinceLast ? { suppressedSinceLast } : {}),
            },
        })
    })
}

export type FetchWithSentryOptions = RequestInit & {
    /** Optional caller-owned guard checked immediately before each network dispatch. */
    beforeDispatch?: () => boolean
    /** Report only status/method and static errors for sensitive requests. */
    redactTelemetry?: boolean
    preferNativeTransport?: boolean
    /** Return at headers for downloads consumed outside the transport budget. */
    drainResponseBody?: boolean
    /*
     * Opt out of the Sentry capture on timeout. For call sites that own a
     * designed fallback for exactly this failure — `useCardMarkupRate` returns
     * the static markup table and renders the row anyway — an error-level issue
     * reports a path that behaved as specified. The throw is unchanged, so the
     * fallback still runs; only the report is dropped, and a breadcrumb keeps
     * it visible on any real error that follows.
     */
    silentTimeout?: boolean
    /*
     * The caller files the one report for this request (the FX layer does, with
     * provider and currency context). Timeouts, network errors and non-2xx
     * responses leave only a breadcrumb here; the throw and the connectivity
     * accounting are unchanged.
     */
    callerReportsFailures?: boolean
    /*
     * The caller states that sending this mutation twice has the same effect as
     * sending it once. It then gets one immediate retry when fetch rejects
     * before any response (WebKit `Load failed`, Chromium `Failed to fetch`,
     * Firefox `NetworkError`). WebKit can send the first POST after an idle
     * gap on a dead pooled connection and, unlike a GET, never resends it, so
     * the request fails without reaching the server (PEANUT-UI-T0D). A timeout
     * or any HTTP response is never retried. Reads already retry on timeout
     * and ignore this flag. Do not set it on a request that creates a record.
     */
    idempotent?: boolean
    /*
     * The request starts a step the API offered (an action key, a resubmit, a
     * card or account step). A 4xx then sends one offered-step warning instead
     * of the generic report (offered-step-refusal.ts, TASK-25675).
     */
    offeredStep?: OfferedStepContext
}

/**
 * True for the error fetch rejects with when no response arrived: a
 * TypeError whose message is one of the engines' network-failure messages.
 * Our own timeout is an AbortError and a caller cancel is checked before this.
 */
export const isPreResponseNetworkError = (error: unknown): boolean =>
    error instanceof Error &&
    error.name === 'TypeError' &&
    /load failed|failed to fetch|networkerror|network connection was lost/i.test(error.message)

/** What a fetch cancelled by its caller rejects with: the reason the caller gave, or a standard AbortError. */
const cancelError = (signal: AbortSignal): unknown =>
    signal.reason ?? Object.assign(new Error('The request was cancelled'), { name: 'AbortError' })

export const fetchWithSentry = async (
    url: string,
    optionsWithTransport: FetchWithSentryOptions = {},
    timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<Response> => {
    const connectivityGeneration = getConnectivityGeneration()
    const {
        preferNativeTransport,
        silentTimeout,
        redactTelemetry,
        callerReportsFailures,
        idempotent,
        beforeDispatch,
        drainResponseBody = true,
        offeredStep,
        ...options
    } = optionsWithTransport
    const telemetryUrl = redactTelemetry ? '[redacted]' : url
    const telemetryOptions: RequestInit = redactTelemetry ? { method: options.method } : options
    /*
     * The caller's cancel (React Query aborts a fetch it superseded or no longer
     * needs). Each leg's own timeout controller also follows it, so a cancel
     * closes the connection and frees the client. It does not stop the query
     * on the server, which runs to the end: the API's per-user rate limit is
     * what bounds a burst. The signal used to be replaced by the timeout
     * signal, and on 2026-09-24 ~100 superseded history requests piled up and
     * starved the staging database. A cancel is not a failure, so it is never
     * retried, never falls back to the OS client, and never reported.
     */
    const callerSignal = options.signal ?? undefined
    if (callerSignal?.aborted) throw cancelError(callerSignal)
    const ensureCurrent = () => {
        if (beforeDispatch && !beforeDispatch())
            throw Object.assign(new Error('The request was cancelled'), { name: 'AbortError' })
    }
    /*
     * The OS HTTP client (CapacitorHttp) cannot cancel its request, so a native
     * leg stops waiting on a cancel instead: the caller is released at once and
     * the late response is neither returned nor reported. The request itself
     * still reaches the server; SocketQueryRefresh keeps that to one per event.
     */
    const method = (options.method || 'GET').toUpperCase()
    let responseReceived = false
    let responseStatus: number | undefined
    const finishResponse = async (response: Response, signal: AbortSignal): Promise<Response> => {
        responseReceived = true
        responseStatus = response.status
        // Drain a clone under the transport budget, leaving the original body and metadata intact for callers.
        if (drainResponseBody && response.body) await response.clone().arrayBuffer()
        if (signal.aborted) throw Object.assign(new Error('transport budget exhausted'), { name: 'AbortError' })
        await reportNonOkResponse(url, options, response, redactTelemetry, callerReportsFailures, signal, offeredStep)
        return response
    }
    const nativeLeg = async (legMs: number): Promise<Response> => {
        const controller = new AbortController()
        const onCancel = () => controller.abort()
        callerSignal?.addEventListener('abort', onCancel, { once: true })
        let timer: ReturnType<typeof setTimeout> | undefined
        let onAbort: () => void = () => {}
        const interrupted = new Promise<never>((_, reject) => {
            onAbort = () => reject(Object.assign(new Error('native http timed out'), { name: 'AbortError' }))
            controller.signal.addEventListener('abort', onAbort, { once: true })
            timer = setTimeout(() => controller.abort(), legMs)
        })
        try {
            const request = beforeDispatch
                ? nativeHttpRequest(url, options, legMs, beforeDispatch)
                : nativeHttpRequest(url, options, legMs)
            return await Promise.race([
                request.then((response) => finishResponse(response, controller.signal)),
                interrupted,
            ])
        } finally {
            clearTimeout(timer)
            callerSignal?.removeEventListener('abort', onCancel)
            controller.signal.removeEventListener('abort', onAbort)
        }
    }

    // Idempotent requests get one silent retry on timeout: stalled-transport
    // failures (Android webview, flaky mobile networks) usually clear on a
    // fresh attempt (PEANUT-UI-R44).
    const maxAttempts = method === 'GET' || method === 'HEAD' ? 2 : 1
    let networkRetryLeft = idempotent === true && isMutatingMethod(method)

    /*
     * One budget pool for the whole call, sized to the transport attempts this
     * method is allowed plus the backoff between them. `timeoutMs` used to be handed FRESH to every leg, so a
     * native POST could spend it in the WebView fetch and spend it again in the
     * OS-client fallback — twice the documented bound per caller-visible
     * attempt, three times for a tokenless session that tries the OS client
     * first. On a QR scan, whose four React Query attempts each pay that, the
     * 10s budget bought a ~49s worst case on the web and still ~89s on native.
     *
     * The WebView retry keeps its own per-attempt budget, so R44 is unchanged.
     * The fallback legs now draw on what is LEFT, which still hands them nearly
     * the whole pool in the case they exist for: there the WebView rejects fast
     * at the TLS layer rather than timing out (PEANUT-UI-R5F), so almost
     * nothing has been spent by the time the fallback runs.
     */
    let deadline = Date.now() + timeoutMs * maxAttempts + TRANSPORT_TIMEOUT_RETRY_DELAY_MS * (maxAttempts - 1)
    const legTimeoutMs = () => Math.min(timeoutMs, deadline - Date.now())
    /*
     * A leg that straddled a suspension never had a foreground attempt: its
     * timer was frozen with the app (or fired while Android had cut the
     * backgrounded app's network), and on resume the wall-clock pool above is
     * already spent. Detected by the lifecycle generation changing during the
     * leg (native) or the timer firing far later than armed (web, PWA).
     */
    const isBackgrounded = () => getConnectivityGeneration() === null
    let lastLegInterrupted = false
    const legInterrupted = (legGeneration: number | null, legStartedAt: number, legMs: number) =>
        legGeneration === null ||
        getConnectivityGeneration() !== legGeneration ||
        Date.now() - legStartedAt > legMs + SUSPENDED_TIMER_SLACK_MS
    /*
     * The floor can never exceed the caller's own budget: a call that asks for
     * less than MIN_TRANSPORT_LEG_MS in total wants a short attempt, not no
     * attempt at all. Absolute, this gate refused every leg of such a call.
     */
    const minLegMs = Math.min(MIN_TRANSPORT_LEG_MS, timeoutMs)

    const attemptFetch = async (): Promise<Response> => {
        for (let attempt = 1; ; attempt++) {
            /*
             * Gated, not floored. On the `preferNativeTransport` ordering the
             * OS client runs FIRST and this is the fallback, so a stalled OS
             * client can spend the pool before we get here — and flooring the
             * budget would arm a 250ms fetch that cannot complete anything,
             * turning a genuine second chance into pure added latency. Throwing
             * the timeout the pool already earned is the honest outcome.
             */
            if (callerSignal?.aborted) throw cancelError(callerSignal)
            ensureCurrent()
            const legMs = legTimeoutMs()
            if (legMs < minLegMs) {
                throw Object.assign(new Error('transport budget exhausted'), { name: 'AbortError' })
            }
            const legGeneration = getConnectivityGeneration()
            const legStartedAt = Date.now()
            const controller = new AbortController()
            const timeoutId = setTimeout(() => controller.abort(), legMs)
            let onAbort: () => void = () => {}
            const interrupted = new Promise<never>((_, reject) => {
                onAbort = () => reject(Object.assign(new Error('transport budget exhausted'), { name: 'AbortError' }))
                controller.signal.addEventListener('abort', onAbort, { once: true })
            })
            const cancelLeg = () => controller.abort()
            callerSignal?.addEventListener('abort', cancelLeg)
            try {
                return await Promise.race([
                    fetch(url, { ...options, signal: controller.signal }).then((response) =>
                        finishResponse(response, controller.signal)
                    ),
                    interrupted,
                ])
            } catch (error) {
                if (callerSignal?.aborted) throw cancelError(callerSignal)
                lastLegInterrupted = legInterrupted(legGeneration, legStartedAt, legMs)
                if (attempt < maxAttempts && error instanceof Error && error.name === 'AbortError') {
                    if (lastLegInterrupted) {
                        // React Query pauses its retries until focus, so a leg spent now would only stall again.
                        if (isBackgrounded()) throw error
                        deadline = Date.now() + timeoutMs + TRANSPORT_TIMEOUT_RETRY_DELAY_MS
                    }
                    // console.info: a retry that succeeds is not a failure, and
                    // the retry outcome is reported explicitly below.
                    console.info(`Request to ${String(telemetryUrl).replace(/[\r\n]/g, '')} timed out — retrying`)
                    await new Promise((resolve) => setTimeout(resolve, TRANSPORT_TIMEOUT_RETRY_DELAY_MS))
                    continue
                }
                // Draws on the remaining pool, so the call's worst case is unchanged.
                if (
                    networkRetryLeft &&
                    !responseReceived &&
                    isPreResponseNetworkError(error) &&
                    !isBackgrounded() &&
                    legTimeoutMs() >= minLegMs
                ) {
                    networkRetryLeft = false
                    console.info(
                        `Request to ${String(telemetryUrl).replace(/[\r\n]/g, '')} failed before a response — retrying once`
                    )
                    continue
                }
                throw error
            } finally {
                clearTimeout(timeoutId)
                controller.signal.removeEventListener('abort', onAbort)
                callerSignal?.removeEventListener('abort', cancelLeg)
            }
        }
    }

    try {
        /*
         * Tokenless native sessions go over the OS HTTP client FIRST, not as a
         * rescue: legacy cookie-jar sessions hold the JWT only in the OS-level
         * cookie store, which rides on CapacitorHttp requests but is invisible to
         * JS (Android's CapacitorCookies.getCookies evals document.cookie and
         * ignores its url param). A WebView POST reaches the backend with neither
         * header nor cookie and 400s — and because it gets an HTTP response, the
         * rejection fallback below never engages. On a FAST OS-client failure, fall
         * through to the WebView path so logged-out flows behave as before. A read
         * waits at most NATIVE_FIRST_READ_LEG_MS, then tries the WebView with the
         * rest of the pool. On a mutation's OS-client TIMEOUT the pool is spent and
         * the WebView leg is skipped, so the mutation is never sent twice.
         */
        if (preferNativeTransport && canUseNativeHttp(url, options) && legTimeoutMs() >= minLegMs) {
            try {
                const response = await nativeLeg(
                    isMutatingMethod(method) ? legTimeoutMs() : Math.min(legTimeoutMs(), NATIVE_FIRST_READ_LEG_MS)
                )
                return response
            } catch (error) {
                if (callerSignal?.aborted) throw cancelError(callerSignal)
                if (responseReceived && isMutatingMethod(method)) throw error
                // OS client failed, or the caller cancelled — the WebView path below
                // checks the cancel first and is otherwise the report of record
            }
        }

        const response = await attemptFetch()

        return response
    } catch (error: unknown) {
        if (callerSignal?.aborted) throw error
        ensureCurrent()
        // WebView fetch rejected. On native, retry once over the OS HTTP client
        // before declaring failure: the edge rejects Android WebView requests at
        // the TLS-fingerprint level (PEANUT-UI-R5F), which fetch can only
        // surface as an opaque TypeError.
        if (
            !(responseReceived && isMutatingMethod(method)) &&
            !(lastLegInterrupted && isBackgrounded()) &&
            canUseNativeHttp(url, options) &&
            legTimeoutMs() >= minLegMs
        ) {
            try {
                const response = await nativeLeg(legTimeoutMs())
                return response
            } catch (fallbackError) {
                if (callerSignal?.aborted) throw cancelError(callerSignal)
                if (responseReceived && isMutatingMethod(method)) error = fallbackError
                // Otherwise report the original WebView error below.
            }
        }

        if (
            responseStatus !== undefined &&
            isMutatingMethod(method) &&
            error instanceof Error &&
            error.name === 'AbortError'
        ) {
            const outcomeError = new MutationResponseTimeoutError(responseStatus, error)
            const data = {
                route: routeTag(telemetryUrl),
                method,
                status: responseStatus,
                response_received: true,
                outcome: 'unknown',
                timeoutMs,
            }
            if (silentTimeout || callerReportsFailures) {
                Sentry.addBreadcrumb({
                    category: 'fetch',
                    level: 'warning',
                    message: 'Response body timed out; mutation outcome unknown',
                    data,
                })
            } else {
                Sentry.withScope((scope) => {
                    scope.setFingerprint(['mutation-response-timeout'])
                    scope.setTag('route', data.route)
                    scope.setTag('http.method', method)
                    scope.setTag('http.status_code', String(responseStatus))
                    scope.setTag('response_received', 'true')
                    scope.setTag('request.outcome', 'unknown')
                    const feature = getFeatureTag(url)
                    if (feature) scope.setTag('feature', feature)
                    Sentry.captureException(new Error('Mutation response body timed out; outcome unknown'), {
                        level: 'warning',
                        extra: {
                            ...data,
                            url: telemetryUrl,
                            requestHeaders: sanitizeHeaders(telemetryOptions.headers || {}),
                            requestBody: sanitizeRequestBody(telemetryUrl, telemetryOptions.body),
                        },
                    })
                })
            }
            throw outcomeError
        }

        // fetch rejected (timeout / DNS / connection refused) — the request never
        // completed, so flag a connectivity failure. keyed by sanitized url so
        // React Query retries of one slow route dedupe to a single endpoint.
        /*
         * One Sentry event per endpoint per failure window, not one per rejected
         * request. A device that loses connectivity does not fail once: React
         * Query retries the route, several mounted hooks fetch it, and any poll
         * keeps firing — so /home alone produced 5,776 captures from 237 users
         * in 7d, and the twelve worst-connected users produced 48% of ALL
         * network volume (~300 events each) with 6-12 in a single minute.
         *
         * That is the amplifier, not the failure rate. Reusing the connectivity
         * window keeps one report per endpoint per outage minute, which is what
         * an incident actually is; the sliding window is keyed by sanitized url
         * for exactly this dedupe and is already pruned on read.
         */
        const errorForTelemetry = redactTelemetry ? new Error('Request failed') : error
        const endpoint = sanitizeUrl(telemetryUrl)
        /*
         * Mutations are never deduped. The connectivity window is keyed by url
         * alone — it exists to count distinct failing endpoints for the banner —
         * and REST puts both verbs on one path, so a failed `GET /charges` poll
         * would otherwise suppress the `POST /charges` that fails ten seconds
         * later. That POST is the one failure this whole change exists to keep:
         * its capture is what `shouldIgnoreError` rescues, and with the capture
         * skipped the rethrown wrapper is dropped by `alreadyReported` too, so
         * the user loses money-flow progress and we see nothing.
         *
         * Nothing is lost by exempting them: mutations are a small share of
         * traffic, React Query does not auto-retry them, and each failed one is
         * a distinct user-visible event rather than a poll repeating itself.
         */
        const repeatFailure = !isMutatingMethod(method) && hasRecentFailure(endpoint)
        reportNetworkError(endpoint, connectivityGeneration)
        // console.info, not error: captureConsoleIntegration would turn an
        // error-level log into a second Sentry event on top of the explicit
        // captures below.
        console.info(errorForTelemetry)

        if (error instanceof Error && error.name === 'AbortError') {
            /*
             * Stable title, deliberately carrying no url. Interpolating it gave
             * every endpoint its own issue TITLE, so one phenomenon — mobile
             * clients giving up on a request — arrived as 30 single-event issues
             * in a week: too small to alert on individually and invisible in
             * aggregate. The endpoint moves to the `route` tag, which Sentry can
             * break down and alert on within the single issue; the raw url and
             * the budget that expired stay in `extra`.
             */
            const timeoutError = new Error('Request timed out')

            const timeoutFeatureTag = getFeatureTag(url)
            const reportedByCaller = silentTimeout || callerReportsFailures
            // Interrupted reads retry on resume. Sample other read timeouts; keep every mutation.
            const interruptedRead = lastLegInterrupted && !isMutatingMethod(method)
            const sampleRate = isMutatingMethod(method) ? 1 : READ_TIMEOUT_SAMPLE_RATE
            const sampledOut = Math.random() >= sampleRate
            if (!repeatFailure && !reportedByCaller && !interruptedRead && !sampledOut) {
                Sentry.withScope((scope) => {
                    scope.setFingerprint(lastLegInterrupted ? ['timeout', 'interrupted'] : ['timeout'])
                    scope.setTag('route', routeTag(telemetryUrl))
                    scope.setTag('http.method', method)
                    if (lastLegInterrupted) scope.setTag('request.interrupted', 'true')
                    scope.setTag('timeout_sample_rate', String(sampleRate))
                    if (timeoutFeatureTag) scope.setTag('feature', timeoutFeatureTag)

                    Sentry.captureException(timeoutError, {
                        level: lastLegInterrupted ? 'warning' : 'error',
                        extra: {
                            url: telemetryUrl,
                            method,
                            timeoutMs,
                            requestHeaders: sanitizeHeaders(telemetryOptions.headers || {}),
                            requestBody: sanitizeRequestBody(telemetryUrl, telemetryOptions.body),
                        },
                    })
                })
            } else if (reportedByCaller || interruptedRead || sampledOut) {
                // Not reported, but not erased: if the caller's fallback later
                // fails for its own reasons, the timeout that preceded it is on
                // the trail.
                Sentry.addBreadcrumb({
                    category: 'fetch',
                    level: 'warning',
                    message: lastLegInterrupted
                        ? 'Request interrupted by app suspension'
                        : reportedByCaller
                          ? 'Request timed out (silent)'
                          : 'Request timed out (not sampled)',
                    data: { route: routeTag(telemetryUrl), method, timeoutMs },
                })
            }

            throw new ConnectionTimeoutError(timeoutError, lastLegInterrupted)
        }

        let errorMessage: string
        let errorName: string
        let errorStack: string | undefined

        if (errorForTelemetry instanceof Error) {
            errorMessage = errorForTelemetry.message
            errorName = errorForTelemetry.name
            errorStack = errorForTelemetry.stack
        } else {
            errorMessage = String(errorForTelemetry)
            errorName = 'Unknown Error'
        }

        const networkFeatureTag = getFeatureTag(url)
        if (callerReportsFailures) {
            Sentry.addBreadcrumb({
                category: 'fetch',
                level: 'warning',
                message: 'Request failed (reported by caller)',
                data: { route: routeTag(telemetryUrl), method, errorName },
            })
        } else if (!repeatFailure) {
            Sentry.withScope((scope) => {
                // Set fingerprint for network errors
                scope.setFingerprint(['network-error', sanitizeUrl(telemetryUrl), options.method || 'GET'])
                scope.setTag('route', routeTag(telemetryUrl))
                scope.setTag('http.method', method)
                if (networkFeatureTag) scope.setTag('feature', networkFeatureTag)

                Sentry.captureException(errorForTelemetry, {
                    extra: {
                        url: telemetryUrl,
                        method: options.method || 'GET',
                        requestHeaders: sanitizeHeaders(telemetryOptions.headers || {}),
                        requestBody: sanitizeRequestBody(telemetryUrl, telemetryOptions.body),
                        errorMessage,
                        errorName,
                        errorStack,
                    },
                })
            })
        }

        const userError = new Error('Something went wrong. Please try again.')
        userError.name = 'ServiceUnavailableError'
        userError.cause = errorForTelemetry
        throw userError
    }
}
