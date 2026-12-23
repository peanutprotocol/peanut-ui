// Calls PEANUT_API_URL directly on every platform. The web→/api/proxy hop
// was retired once peanut-api-ts dropped its api-key requirement (eb616b8c)
// and CORS already allowed *.peanut.me + capacitor:// + vercel previews.

import { getAuthHeaders, getAuthToken, authReady } from './auth-token'
import { fetchWithSentry } from './sentry.utils'
import type { OfferedStepContext } from './offered-step-refusal'
import { PEANUT_API_URL } from '@/constants/general.consts'
import { isCapacitor } from './capacitor'
import { getCachedBinaryVersion } from './app-version'
import { isDemoMode } from './demo'
import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'
import { currentAppLocale } from '@/i18n/app/locale-store'
import { ensureActiveFixture, FIXTURE_SESSION_TOKEN } from '@/dev/fixtures/active'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import {
    API_NETWORK_ERROR_PROBLEM_SAMPLE_RATE,
    API_SAMPLE_RATE,
    API_SLOW_PROBLEM_SAMPLE_RATE,
    API_SLOW_THRESHOLD_MS,
    apiRouteTemplate,
    parseServerTiming,
    shouldSampleApiRequest,
    shouldSampleNetworkErrorApiProblem,
    shouldSampleSlowApiProblem,
} from './performance-analytics'

type FetchOptions = RequestInit & {
    timeoutMs?: number
    /** See `FetchWithSentryOptions.drainResponseBody`. */
    drainResponseBody?: boolean
    /** Recheck a captured session immediately before an optional guarded request is dispatched. */
    beforeDispatch?: () => boolean
    /** Public endpoints can opt out of sending the web bearer token. */
    includeAuth?: boolean
    /** See `FetchWithSentryOptions.silentTimeout`. Rides through on the spread. */
    silentTimeout?: boolean
    /** See `FetchWithSentryOptions.callerReportsFailures`. Rides through on the spread. */
    callerReportsFailures?: boolean
    /** Hide sensitive URL, request, response and error data in fetch telemetry. */
    redactTelemetry?: boolean
    /** See `FetchWithSentryOptions.idempotent`. Rides through on the spread. */
    idempotent?: boolean
    /** See `FetchWithSentryOptions.offeredStep`. Rides through on the spread. */
    offeredStep?: OfferedStepContext
}

const cancelError = (signal: AbortSignal): unknown =>
    signal.reason ?? Object.assign(new Error('The request was cancelled'), { name: 'AbortError' })

function waitForReadiness<T>(readiness: Promise<T>, signal?: AbortSignal | null): Promise<T> {
    if (!signal) return readiness

    let onAbort = () => {}
    const cancelled = new Promise<never>((_, reject) => {
        onAbort = () => reject(cancelError(signal))
        if (signal.aborted) onAbort()
        else signal.addEventListener('abort', onAbort, { once: true })
    })
    return Promise.race([readiness, cancelled]).finally(() => signal.removeEventListener('abort', onAbort))
}

const FIXTURE_SERVER_HISTORY_PATH = /^\/history\/[^/?#]+(?:[?#]|$)/

function mayUseFixtureServer(path: string, options?: RequestInit): boolean {
    if ((options?.method ?? 'GET').toUpperCase() === 'GET' && FIXTURE_SERVER_HISTORY_PATH.test(path)) return true
    return new Headers(options?.headers).get('authorization') === `Bearer ${FIXTURE_SESSION_TOKEN}`
}

async function callApi(path: string, options?: FetchOptions): Promise<Response> {
    // Explicit demo sessions route to synthetic data before any auth/network work.
    // Lazy import keeps the fixtures out of the initial bundle.
    if (isDemoMode()) return import('./demo-api').then((m) => m.demoRespond(path, options))

    // Dev fixtures: `?__fixture=<name>` answers every call from a named app
    // state, so any screen renders with no DB, no API and no provider keys.
    // Hooked HERE because callApi is the one layer every API call in the app
    // goes through — no per-call-site branching anywhere. DEV_TOOLS_ENABLED is
    // inlined at build time, so production folds this branch away and the
    // bundler drops the chunk.
    if (DEV_TOOLS_ENABLED && ensureActiveFixture()) {
        return import('@/dev/fixtures/respond').then((m) => m.fixtureRespond(path, options))
    }
    // The server cannot see a tab's fixture, but its receipt routes still read
    // fixture entries (the drawer prefetches the receipt pdf). Those answers
    // come from the fixture registry, so a synthetic id never reaches an API.
    // `typeof window` first: the client build inlines it as false, so webpack
    // drops this import (server-respond reads next/headers) from client chunks.
    if (typeof window === 'undefined' && DEV_TOOLS_ENABLED && mayUseFixtureServer(path, options)) {
        const answer = await import('@/dev/fixtures/server-respond').then((m) => m.fixtureServerRespond(path, options))
        if (answer) return answer
    }

    const { timeoutMs, includeAuth = true, beforeDispatch, ...fetchOptions } = options ?? {}
    const signal = fetchOptions.signal
    if (signal?.aborted) throw cancelError(signal)
    const startedAt = globalThis.performance?.now?.() ?? Date.now()
    let authWaitMs = 0

    // Native: token hydrates async from Preferences; gate here so a cold-start
    // request can't go out unauthenticated. Instant on web. An explicitly
    // unauthenticated read skips it — a public rate must not queue behind auth
    // hydration, and it would send no token either way.
    if (includeAuth) {
        await waitForReadiness(authReady(), signal)
        authWaitMs = (globalThis.performance?.now?.() ?? Date.now()) - startedAt
    }

    const callerHeaders = (fetchOptions.headers as Record<string, string>) ?? {}

    const headers: Record<string, string> = {}
    const hasContentType = Object.keys(callerHeaders).some((k) => k.toLowerCase() === 'content-type')
    // FormData must keep its fetch-generated multipart boundary — forcing
    // application/json here would break attachment uploads (send-links, charges).
    if (fetchOptions.body && !hasContentType && !(fetchOptions.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json'
    }
    // the api localizes copy (badges) from this. null on the server and before the
    // startup locale is on screen; the api then uses the user's stored locale.
    const locale = currentAppLocale()
    if (locale && !Object.keys(callerHeaders).some((k) => k.toLowerCase() === 'accept-language')) {
        headers['Accept-Language'] = locale
    }
    Object.assign(headers, includeAuth ? getAuthHeaders(callerHeaders) : callerHeaders)

    if (isCapacitor() && !Object.keys(callerHeaders).some((k) => k.toLowerCase() === 'x-app-binary-version')) {
        const version = await waitForReadiness(getCachedBinaryVersion(), signal)
        if (version) headers['x-app-binary-version'] = version
    }

    /*
     * No JS-readable token on native means either logged out or a legacy
     * cookie-jar session whose JWT lives only in the OS-level cookie store —
     * unreadable from JS on Android (CapacitorCookies.getCookies ignores its
     * url param there), so the two are indistinguishable here. Prefer the OS
     * HTTP client for both: it attaches that cookie where the WebView sends
     * nothing, and the /users/me sliding refresh then migrates the session to
     * Preferences + header auth.
     */
    const preferNativeTransport = isCapacitor() && !getAuthToken()

    const args: Parameters<typeof fetchWithSentry> = [
        `${PEANUT_API_URL}${path}`,
        {
            ...fetchOptions,
            headers,
            ...(beforeDispatch && { beforeDispatch }),
            ...(preferNativeTransport && { preferNativeTransport }),
        },
    ]
    if (timeoutMs !== undefined) args[2] = timeoutMs

    const method = (fetchOptions.method ?? 'GET').toUpperCase()
    const route = apiRouteTemplate(path)

    try {
        if (signal?.aborted) throw cancelError(signal)
        const response = await fetchWithSentry(...args)
        captureApiTiming({
            route,
            method,
            startedAt,
            authWaitMs,
            response,
        })
        return response
    } catch (error) {
        // a request its caller cancelled is not a timeout or a network error
        if (fetchOptions.signal?.aborted) throw error
        captureApiTiming({
            route,
            method,
            startedAt,
            authWaitMs,
            error,
        })
        throw error
    }
}

// A slow API makes every request a problem event, and that flood is what
// fills the posthog-js client rate limiter. 20 per page load is enough to see
// that the API is slow and on which routes.
const API_PROBLEM_EVENT_LIMIT = 20
let apiProblemEventCount = 0

interface ApiTimingInput {
    route: string
    method: string
    startedAt: number
    authWaitMs: number
    response?: Response
    error?: unknown
}

function captureApiTiming({ route, method, startedAt, authWaitMs, response, error }: ApiTimingInput): void {
    // serverFetch shares this wrapper but can run in server components/actions;
    // only the browser PostHog client should emit client-performance events.
    if (typeof window === 'undefined') return

    const finishedAt = globalThis.performance?.now?.() ?? Date.now()
    const durationMs = Math.max(0, finishedAt - startedAt)
    const responseTimeout = error instanceof Error && error.name === 'MutationResponseTimeoutError'
    const statusCode =
        typeof response?.status === 'number'
            ? response.status
            : responseTimeout
              ? (error as Error & { status: number }).status
              : undefined
    // fetchWithSentry converts its internal AbortError to this stable public
    // error name. Keep AbortError too for alternate/native transports.
    const errorName = error instanceof Error ? error.name : undefined
    const timedOut = errorName === 'ConnectionTimeoutError' || errorName === 'AbortError'
    const interrupted = timedOut && (error as { interrupted?: unknown }).interrupted === true
    const failureKind = responseTimeout
        ? 'response_body_timeout'
        : interrupted
          ? 'interrupted'
          : timedOut
            ? 'timeout'
            : 'network_error'
    const outcome = responseTimeout ? 'unknown' : error ? failureKind : response?.ok ? 'success' : 'http_error'
    const serverDurationMs = parseServerTiming(response?.headers?.get?.('server-timing') ?? null)
    const properties = {
        route,
        method,
        duration_ms: Math.round(durationMs),
        auth_wait_ms: Math.round(authWaitMs),
        ...(serverDurationMs === undefined
            ? {}
            : {
                  server_duration_ms: serverDurationMs,
                  client_network_overhead_ms: Math.max(0, Math.round(durationMs - authWaitMs - serverDurationMs)),
              }),
        ...(statusCode === undefined
            ? {}
            : {
                  status_code: statusCode,
                  status_class: `${Math.floor(statusCode / 100)}xx`,
              }),
        outcome,
        ...(responseTimeout ? { response_received: true } : {}),
    }

    if (shouldSampleApiRequest()) {
        posthog.capture(ANALYTICS_EVENTS.API_REQUEST_COMPLETED, { ...properties, sample_rate: API_SAMPLE_RATE })
    }

    if (error || (statusCode !== undefined && statusCode >= 500) || durationMs >= API_SLOW_THRESHOLD_MS) {
        const problem =
            error != null ? failureKind : statusCode !== undefined && statusCode >= 500 ? 'server_error' : 'slow'
        // App-suspension aborts are already handled in Sentry; no analytics view reads `interrupted`.
        if (problem === 'interrupted') return
        // 5xx, timeouts and response-body timeouts stay 100% captured; slow (2%) and network_error (10%) are sampled.
        if (problem === 'slow' && !shouldSampleSlowApiProblem()) return
        if (problem === 'network_error' && !shouldSampleNetworkErrorApiProblem()) return
        if (apiProblemEventCount >= API_PROBLEM_EVENT_LIMIT) return
        apiProblemEventCount++
        const sampleRate =
            problem === 'slow'
                ? API_SLOW_PROBLEM_SAMPLE_RATE
                : problem === 'network_error'
                  ? API_NETWORK_ERROR_PROBLEM_SAMPLE_RATE
                  : undefined
        posthog.capture(ANALYTICS_EVENTS.API_REQUEST_PROBLEM, {
            ...properties,
            problem,
            ...(sampleRate !== undefined ? { sample_rate: sampleRate } : {}),
        })
    }
}

export const apiFetch = callApi
export const serverFetch = callApi
