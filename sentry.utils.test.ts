import type { ErrorEvent } from '@sentry/nextjs'
import {
    beforeSendHandler,
    beforeSendRouteAwareHandler,
    beforeSendRouteAwareTransaction,
    cleanSensitiveHeaders,
    crossOriginScriptErrorContext,
    getEventSearchTexts,
    isBrowserHostScriptError,
    isTransientCapgoNoise,
    shouldIgnoreError,
} from './sentry.utils'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'

function eventWith(partial: {
    message?: string
    type?: string
    value?: string
    tags?: Record<string, string>
}): ErrorEvent {
    return {
        message: partial.message,
        tags: partial.tags,
        exception: { values: [{ type: partial.type, value: partial.value }] },
    } as unknown as ErrorEvent
}

describe('shouldIgnoreError — alreadyReported (fetchWithSentry wrapper)', () => {
    it('ignores a re-thrown ServiceUnavailableError (already captured at the fetch site)', () => {
        expect(shouldIgnoreError(eventWith({ type: 'ServiceUnavailableError', value: 'upstream 503' }))).toBe(true)
    })

    it('ignores a re-thrown ConnectionTimeoutError (already captured at the fetch site)', () => {
        expect(shouldIgnoreError(eventWith({ type: 'ConnectionTimeoutError', value: 'timed out' }))).toBe(true)
    })

    it('does not ignore an unrelated application error', () => {
        expect(shouldIgnoreError(eventWith({ type: 'TypeError', value: 'x is not a function' }))).toBe(false)
    })
})

describe('shouldIgnoreError — Firefox for iOS injected scripts', () => {
    it.each([
        ['TypeError', "undefined is not an object (evaluating 'window.__firefox__.reader')"],
        ['ReferenceError', "Can't find variable: __firefox__"],
    ])('ignores %s from the injected __firefox__ global', (type, value) => {
        expect(shouldIgnoreError(eventWith({ type, value }))).toBe(true)
    })
})

// Sentry orders `exception.values` root-cause-first, so a wrapper carrying a
// `cause` lands at the end of the array — where the old values[0]-only lookup
// never saw it.
function chainedEvent(values: Array<{ type: string; value: string }>): ErrorEvent {
    return { exception: { values } } as unknown as ErrorEvent
}

describe('shouldIgnoreError — chained exceptions', () => {
    it.each(['User rejected the request', '[16] Canceled on BiometricPromptFragment.'])(
        'retains a technical outer exception whose root cause is cancellation: %s',
        (value) => {
            const event = chainedEvent([
                { type: 'Error', value },
                { type: 'TypeError', value: 'Cannot read properties of undefined' },
            ])
            expect(shouldIgnoreError(event)).toBe(false)
            expect(beforeSendHandler(event)).not.toBeNull()
        }
    )

    it('retains a technical root cause wrapped by a cancellation', () => {
        expect(
            shouldIgnoreError(
                chainedEvent([
                    { type: 'TypeError', value: 'Cannot read properties of undefined' },
                    { type: 'Error', value: 'User rejected the request' },
                ])
            )
        ).toBe(false)
    })

    it('suppresses an all-cancellation chain and a standalone cancellation message', () => {
        expect(
            shouldIgnoreError(
                chainedEvent([
                    { type: 'Error', value: '[16] Canceled on BiometricPromptFragment.' },
                    { type: 'Error', value: 'User canceled the request' },
                ])
            )
        ).toBe(true)
        expect(shouldIgnoreError({ message: 'User canceled the request' } as ErrorEvent)).toBe(true)
    })

    it('ignores a wrapper that is not the first value (the real PEANUT-UI-SNP shape)', () => {
        const event = chainedEvent([
            { type: 'Error', value: 'Request to https://api.peanut.me/bridge/exchange-rate timed out after 20000ms' },
            { type: 'ServiceUnavailableError', value: 'Service temporarily unavailable. Please try again.' },
        ])
        expect(shouldIgnoreError(event)).toBe(true)
    })

    it('ignores a ConnectionTimeoutError wrapper behind its cause', () => {
        const event = chainedEvent([
            { type: 'Error', value: 'aborted' },
            { type: 'ConnectionTimeoutError', value: 'Peanut is taking too long to respond' },
        ])
        expect(shouldIgnoreError(event)).toBe(true)
    })

    it('still reports a chain with no ignorable link', () => {
        const event = chainedEvent([
            { type: 'RangeError', value: 'invalid array length' },
            { type: 'CardIssuanceError', value: 'could not issue card' },
        ])
        expect(shouldIgnoreError(event)).toBe(false)
    })

    it('finds extension frames outside the first value', () => {
        const event = {
            exception: {
                values: [
                    { type: 'Error', value: 'inner' },
                    {
                        type: 'TypeError',
                        value: 'outer',
                        stacktrace: { frames: [{ filename: 'chrome-extension://abc/content.js' }] },
                    },
                ],
            },
        } as unknown as ErrorEvent
        expect(shouldIgnoreError(event)).toBe(true)
    })
})

describe('shouldIgnoreError — Capgo updater noise', () => {
    it.each([
        '[CapgoUpdater] 🔴 Failed to send stats batch',
        '[CapgoUpdater] 🔴 Error waiting for download',
        '[CapgoUpdater] 🔴 Download error: unexpected end of stream',
        '🔴 ✨  CapgoUpdater : Semaphore wait timed out after 15000ms',
        '[capgo] update check failed: network_error',
    ])('ignores transient updater failure: %s', (message) => {
        expect(shouldIgnoreError(eventWith({ message }))).toBe(true)
    })

    it.each([
        '[CapgoUpdater] 🔴 getLatest failed with error: disable_auto_update_to_metadata, message: Cannot upgrade version, min update version > current version',
        '[capgo] update check failed: disable_auto_update_to_metadata, message: Cannot upgrade version, min update version > current version',
    ])('ignores an expected metadata-floor refusal: %s', (message) => {
        expect(shouldIgnoreError(eventWith({ message }))).toBe(true)
        expect(isTransientCapgoNoise(getEventSearchTexts(eventWith({ message })))).toBe(true)
    })

    it('keeps disable_auto_update_under_native — OTA is dead for that binary', () => {
        expect(
            shouldIgnoreError(eventWith({ message: '[capgo] update check failed: disable_auto_update_under_native' }))
        ).toBe(false)
    })

    it('keeps disable_auto_update_under_native from the plugin channel too', () => {
        const message =
            '[CapgoUpdater] 🔴 getLatest failed with error: disable_auto_update_under_native, message: Cannot revert under native version'
        expect(shouldIgnoreError(eventWith({ message }))).toBe(false)
    })

    /*
     * An update that silently un-happens leaves no other trace: Capgo's own logs
     * only reach Sentry through an eval into a WebView the rollback is about to
     * tear down, so suppressing these made the whole population read as one
     * event in 90 days (PEANUT-UI-SVT).
     */
    it('keeps a bundle the plugin rolled back for want of notifyAppReady', () => {
        expect(
            shouldIgnoreError(
                eventWith({ message: '[CapgoUpdater] 🔴 notifyAppReady was not called, roll back current bundle: E3J' })
            )
        ).toBe(false)
        expect(shouldIgnoreError(eventWith({ message: '[CapgoUpdater] 🔴 Update to bundle: 1.0.56 Failed!' }))).toBe(
            false
        )
    })

    it('keeps a checksum mismatch — the bundle arrived corrupt, not merely late', () => {
        expect(shouldIgnoreError(eventWith({ message: '[CapgoUpdater] 🔴 Checksum mismatch' }))).toBe(false)
    })

    /*
     * The generic IGNORED_ERRORS loop runs first and returns early, so an
     * actionable failure whose text also trips a fuzzy pattern would be dropped
     * before the Capgo carve-out ever ran. Real Capgo reports `network_error`
     * (snake_case) today, which misses `networkIssues` by luck rather than design
     * — these pin the ordering so a future message shape cannot re-open it.
     */
    it('keeps a corrupt bundle even when the message also trips networkIssues', () => {
        expect(shouldIgnoreError(eventWith({ message: '[CapgoUpdater] 🔴 Checksum mismatch: Network Error' }))).toBe(
            false
        )
    })

    it('keeps an under-native rejection even when the message also trips networkIssues', () => {
        expect(
            shouldIgnoreError(
                eventWith({ message: '[capgo] update check failed: disable_auto_update_under_native, Failed to fetch' })
            )
        ).toBe(false)
    })

    it('still suppresses a transient Capgo failure that trips networkIssues', () => {
        expect(shouldIgnoreError(eventWith({ message: '[CapgoUpdater] 🔴 Download error: Failed to fetch' }))).toBe(
            true
        )
    })

    it('does not touch non-Capgo errors that mention a download', () => {
        expect(shouldIgnoreError(eventWith({ type: 'Error', value: 'Download error: statement failed' }))).toBe(false)
    })

    // Exported for the PostHog mirror wrapper (sentry-init), whose processEvent
    // hook runs before beforeSend and so cannot rely on shouldIgnoreError.
    describe('isTransientCapgoNoise', () => {
        const textsOf = (message: string) => getEventSearchTexts(eventWith({ message }))

        it('is true for a transient updater failure', () => {
            expect(isTransientCapgoNoise(textsOf('[CapgoUpdater] 🔴 Failed to send stats batch'))).toBe(true)
            expect(isTransientCapgoNoise(textsOf('[capgo] update check failed: network_error'))).toBe(true)
        })

        it('is false for the actionable failures shouldIgnoreError keeps', () => {
            expect(isTransientCapgoNoise(textsOf('[CapgoUpdater] 🔴 Checksum mismatch'))).toBe(false)
            expect(
                isTransientCapgoNoise(textsOf('[capgo] update check failed: disable_auto_update_under_native'))
            ).toBe(false)
        })

        it('is false for anything not from Capgo', () => {
            expect(isTransientCapgoNoise(textsOf('Failed to send stats batch'))).toBe(false)
            expect(isTransientCapgoNoise(getEventSearchTexts(eventWith({ type: 'TypeError', value: 'boom' })))).toBe(
                false
            )
        })
    })
})

describe('shouldIgnoreError — passkey wrapper', () => {
    it('ignores the curated PasskeyError wrapper (useZeroDev already reported the raw failure)', () => {
        const event = eventWith({
            type: 'PasskeyError',
            value: 'We couldn’t verify your passkey. Please try again, or contact support if it keeps happening.',
        })
        expect(shouldIgnoreError(event)).toBe(true)
    })

    it('still reports the underlying WebAuthn failure', () => {
        expect(shouldIgnoreError(eventWith({ type: 'NotReadableError', value: 'passkey prompt interrupted' }))).toBe(
            false
        )
    })
    it('does not widen fuzzy message matching to a wrapped cause', () => {
        // Only exception TYPES are scanned chain-wide. A wrapper whose message
        // happens to contain a noise pattern must still be reported — widening
        // that is exactly what ate real payment failures in 5343f1d0.
        const event = chainedEvent([
            { type: 'PaymentError', value: 'charge could not be created' },
            { type: 'SendFailedError', value: 'Details: Failed to fetch' },
        ])
        expect(shouldIgnoreError(event)).toBe(false)
    })
})

describe('shouldIgnoreError — critical-flow captures', () => {
    const tags = criticalFlowTags('direct-send')

    it('ignores a network failure with no critical-flow tag', () => {
        expect(shouldIgnoreError(eventWith({ type: 'HttpRequestError', value: 'Details: Failed to fetch' }))).toBe(true)
    })

    it('keeps the same failure when captured from a money-moving flow', () => {
        expect(
            shouldIgnoreError(eventWith({ type: 'HttpRequestError', value: 'Details: Failed to fetch', tags }))
        ).toBe(false)
    })

    it('keeps a wrapped ServiceUnavailableError from a money-moving flow', () => {
        expect(shouldIgnoreError(eventWith({ type: 'ServiceUnavailableError', value: 'upstream 503', tags }))).toBe(
            false
        )
    })

    it('still ignores user cancellations, tagged or not', () => {
        expect(shouldIgnoreError(eventWith({ type: 'Error', value: 'User rejected the request', tags }))).toBe(true)
    })

    it.each([
        ['Error', 'Permission dismissed'],
        ['Error', 'Authentication was not completed'],
        ['CardAuthenticationRequiredError', 'Authentication required'],
        ['RainCooldownError', 'A previous withdrawal is still active'],
        [
            'ApiError',
            'You reached the limit of 10 cross-chain withdrawals per hour. Try again in about 10 minutes. Arbitrum withdrawals have no limit, or contact support to raise yours.',
        ],
        ['ApiError', 'Company has exceeded their debt limit'],
    ])('still ignores expected behavior in a critical flow: %s / %s', (type, value) => {
        expect(shouldIgnoreError(eventWith({ type, value, tags }))).toBe(true)
    })

    it('does not suppress a generic authentication failure', () => {
        expect(shouldIgnoreError(eventWith({ type: 'Error', value: 'Authentication required', tags }))).toBe(false)
    })

    it('does not suppress technical errors containing expected-outcome prose', () => {
        expect(
            shouldIgnoreError(
                eventWith({ type: 'Error', value: 'Login not verified because the auth API returned 500', tags })
            )
        ).toBe(false)
    })
})

describe('shouldIgnoreError — expected product and SDK outcomes', () => {
    it.each([
        'Permission dismissed',
        'Permission blocked',
        'Authentication was not completed',
        'You reached the limit of 20 cross-chain withdrawals per day. Try again in about 3 hours. Arbitrum withdrawals have no limit, or contact support to raise yours.',
        'You reached the limit of 30 cross-chain transfers per 30 days. Try again in about 2 days, or contact support to raise your limit.',
        'You reached the limit for withdrawals to other networks. Try again later.',
        '[PostHog.js] This capture call is ignored due to client rate limiting.',
    ])('ignores %s', (message) => {
        expect(shouldIgnoreError(eventWith({ type: 'Error', value: message }))).toBe(true)
    })

    it('keeps nearby technical failures', () => {
        expect(shouldIgnoreError(eventWith({ type: 'Error', value: 'Permission SDK missing app ID' }))).toBe(false)
        expect(shouldIgnoreError(eventWith({ type: 'Error', value: 'Login not verified' }))).toBe(false)
        expect(
            shouldIgnoreError(
                eventWith({ type: 'Error', value: 'Login not verified because the auth API returned 500' })
            )
        ).toBe(false)
        expect(
            shouldIgnoreError(eventWith({ type: 'Error', value: 'Permission blocked by invalid OneSignal config' }))
        ).toBe(false)
        expect(shouldIgnoreError(eventWith({ type: 'Error', value: 'Rain request failed with HTTP 500' }))).toBe(false)
        expect(shouldIgnoreError(eventWith({ type: 'Error', value: 'PostHog capture transport failed' }))).toBe(false)
        expect(
            shouldIgnoreError(
                eventWith({
                    type: 'ApiError',
                    value: 'You reached the limit of 10 cross-chain transfers per hour because the provider returned HTTP 500',
                })
            )
        ).toBe(false)
    })
})

describe('beforeSendHandler — OneSignal op-failure fingerprint', () => {
    const opEvent = (message: string): ErrorEvent => ({ message }) as unknown as ErrorEvent

    it('collapses per-device op failures onto one fingerprint', () => {
        const a = opEvent('Op failed (no retry): [{"name":"update-subscription","onesignalId":"5b1ff00c"}]')
        const b = opEvent('Op failed (no retry): [{"name":"update-subscription","onesignalId":"e064b640"}]')

        beforeSendHandler(a)
        beforeSendHandler(b)

        expect(a.fingerprint).toEqual(['onesignal-op-failed', 'update-subscription'])
        expect(a.fingerprint).toEqual(b.fingerprint)
    })

    it('keeps different op names apart', () => {
        const paused = opEvent('Op failed, pausing: [{"name":"login-user","onesignalId":"576b81d2"}]')
        beforeSendHandler(paused)
        expect(paused.fingerprint).toEqual(['onesignal-op-failed', 'login-user'])
    })

    it('leaves unrelated events unfingerprinted', () => {
        const other = opEvent('Something else failed entirely')
        beforeSendHandler(other)
        expect(other.fingerprint).toBeUndefined()
    })
})

describe('shouldIgnoreError — OneSignal worker-messenger noise', () => {
    it('ignores the no-service-worker postMessage warning', () => {
        expect(shouldIgnoreError(eventWith({ message: '[WM] No SW registration for postMessage' }))).toBe(true)
    })
})

describe('shouldIgnoreError — fetch-site network captures', () => {
    function fetchSiteCapture(value: string, method = 'POST', kind = 'network-error'): ErrorEvent {
        return {
            fingerprint: [kind, 'https://api.peanut.me/charges', method],
            exception: { values: [{ type: 'TypeError', value }] },
        } as unknown as ErrorEvent
    }

    // Both engine spellings, because the split is per-engine: WebKit says
    // `Load failed`, Chromium (so every Android WebView) says `Failed to fetch`.
    it.each(['Failed to fetch', 'Load failed', 'Network Error'])(
        'keeps a failed mutation for %s — the user lost progress in a money flow',
        (value) => {
            expect(shouldIgnoreError(fetchSiteCapture(value))).toBe(false)
        }
    )

    it.each(['PUT', 'PATCH', 'DELETE', 'post'])('keeps a failed %s', (method) => {
        expect(shouldIgnoreError(fetchSiteCapture('Failed to fetch', method))).toBe(false)
    })

    it('keeps a mutation that timed out (the other fetch-site fingerprint)', () => {
        expect(shouldIgnoreError(fetchSiteCapture('Failed to fetch', 'POST', 'timeout'))).toBe(false)
    })

    /*
     * The timeout capture groups on `['timeout']` alone so one phenomenon is
     * one issue, which leaves no method in the fingerprint. Reading it
     * positionally would make this rescue silently inert for exactly the events
     * it exists to keep — a POST that dies on the network — so the method comes
     * off the tag, with the fingerprint slot kept as a fallback for the
     * positional captures and for events already in flight from an old bundle.
     */
    function taggedTimeout(method: string): ErrorEvent {
        return {
            fingerprint: ['timeout'],
            tags: { 'http.method': method, route: '/charges' },
            exception: { values: [{ type: 'TypeError', value: 'Failed to fetch' }] },
        } as unknown as ErrorEvent
    }

    it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'post'])('keeps a timed-out %s off the http.method tag', (method) => {
        expect(shouldIgnoreError(taggedTimeout(method))).toBe(false)
    })

    it.each(['GET', 'HEAD'])('still ignores a timed-out %s off the tag', (method) => {
        expect(shouldIgnoreError(taggedTimeout(method))).toBe(true)
    })

    // 78% of this population is failed GETs on /home — balance and price polls
    // that retry and succeed. Their rate belongs in PostHog, not as individual
    // Sentry events.
    it.each(['GET', 'HEAD'])('still ignores a failed %s', (method) => {
        expect(shouldIgnoreError(fetchSiteCapture('Failed to fetch', method))).toBe(true)
    })

    it('still ignores the same message without the fetch-site fingerprint', () => {
        expect(shouldIgnoreError(eventWith({ type: 'TypeError', value: 'Failed to fetch' }))).toBe(true)
    })

    it('does not rescue an unrelated fingerprint that merely mentions the network', () => {
        const event = {
            fingerprint: ['onesignal-op-failed', 'update-subscription'],
            exception: { values: [{ type: 'TypeError', value: 'Failed to fetch' }] },
        } as unknown as ErrorEvent
        expect(shouldIgnoreError(event)).toBe(true)
    })
})

describe('shouldIgnoreError — injected third-party scripts', () => {
    function framedEvent(filename: string): ErrorEvent {
        return {
            exception: {
                values: [
                    {
                        type: 'TypeError',
                        value: "Cannot read properties of undefined (reading 'M_ID')",
                        stacktrace: { frames: [{ filename }] },
                    },
                ],
            },
        } as unknown as ErrorEvent
    }

    // The scheme-bearing cases were always caught; `app:///executors/` is the
    // one that forced PEANUT-UI-SNS to be archived by hand.
    it.each([
        'chrome-extension://abcdef/inject.js',
        'moz-extension://abcdef/inject.js',
        'safari-extension://abcdef/inject.js',
        'app:///executors/200.js',
    ])('ignores a frame from %s', (filename) => {
        expect(shouldIgnoreError(framedEvent(filename))).toBe(true)
    })

    it('does not ignore our own bundle, including an unresolved app:/// frame', () => {
        expect(shouldIgnoreError(framedEvent('/_next/static/chunks/main-abc123.js'))).toBe(false)
        expect(shouldIgnoreError(framedEvent('app:///_next/static/chunks/main-abc123.js'))).toBe(false)
    })
})

describe('isBrowserHostScriptError — Brave iOS host-evaluated scripts', () => {
    // Brave evaluates these against the document itself: one `global code` frame on the page URL.
    const documentFrame = { filename: 'https://peanut.me/en/help/refunds' }
    const exception = (type: string, value: string, filename = documentFrame.filename) => ({
        type,
        value,
        stacktrace: { frames: [{ filename }] },
    })

    it.each([
        ['TypeError', "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"],
        [
            'TypeError',
            'undefined is not an object (evaluating \'window.ethereum.selectedAddress = "0x0123456789abcdef0123456789abcdef01234567"\')',
        ],
        ['TypeError', "undefined is not an object (evaluating 'window.__firefox__.reader')"],
        ['ReferenceError', "Can't find variable: __firefox__"],
    ])('drops %s %s from the document', (type, value) => {
        expect(isBrowserHostScriptError([exception(type, value)])).toBe(true)
        const event = { exception: { values: [exception(type, value)] } } as unknown as ErrorEvent
        expect(shouldIgnoreError(event)).toBe(true)
    })

    it('keeps the same text when it comes from our bundle', () => {
        const value = "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"
        expect(
            isBrowserHostScriptError([exception('TypeError', value, 'https://peanut.me/_next/static/chunks/1.js')])
        ).toBe(false)
    })

    it('keeps other window.ethereum failures', () => {
        expect(
            isBrowserHostScriptError([
                exception('TypeError', "undefined is not an object (evaluating 'window.ethereum.selectedAddress')"),
            ])
        ).toBe(false)
        expect(
            isBrowserHostScriptError([
                exception('TypeError', "undefined is not an object (evaluating 'window.ethereum.request')"),
            ])
        ).toBe(false)
    })

    it('keeps a chain, which no host one-liner produces', () => {
        const value = "Can't find variable: __firefox__"
        expect(isBrowserHostScriptError([exception('ReferenceError', value), exception('Error', 'wrapper')])).toBe(
            false
        )
    })
})

describe('crossOriginScriptErrorContext', () => {
    const scriptError = [{ type: 'Error', value: 'Script error.' }]
    const scripts = [
        { src: 'https://peanut.me/_next/static/chunks/main.js' },
        { src: 'https://www.googletagmanager.com/gtag/js?id=G-1' },
        { src: '' },
    ]
    const braveIos =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.2 Mobile/15E148 Safari/604.1 Brave'

    it('names the cross-origin script hosts and the browser shell', () => {
        expect(crossOriginScriptErrorContext(scriptError, scripts, 'https://peanut.me', braveIos)).toEqual({
            script_error_cross_origin_hosts: ['www.googletagmanager.com'],
            script_error_browser_shell: 'brave',
        })
    })

    it('leaves every other exception alone', () => {
        expect(
            crossOriginScriptErrorContext(
                [{ type: 'TypeError', value: 'x is not a function' }],
                scripts,
                'https://peanut.me',
                braveIos
            )
        ).toBeNull()
        expect(
            crossOriginScriptErrorContext(
                [{ ...scriptError[0], stacktrace: { frames: [{ filename: 'https://peanut.me/a.js' }] } }],
                scripts,
                'https://peanut.me',
                braveIos
            )
        ).toBeNull()
    })
})

describe('request cookies never reach Sentry (TASK-26214)', () => {
    // The shape requestDataIntegration builds in Sentry 8.55: the cookies parsed, and the raw header.
    const request = () => ({
        url: 'https://peanut.me/home',
        cookies: { 'jwt-token': 'SESSION', peanut_ad_click: 'CLICK' },
        headers: { cookie: 'jwt-token=SESSION; peanut_ad_click=CLICK', accept: 'text/html' },
    })

    it.each([
        ['error', (event: unknown) => beforeSendRouteAwareHandler(event as ErrorEvent)],
        ['transaction', (event: unknown) => beforeSendRouteAwareTransaction(event as ErrorEvent)],
    ])('drops them from an %s', (_kind, send) => {
        const sent = send({ message: 'boom', request: request() })
        expect(sent?.request).toEqual({
            url: 'https://peanut.me/home',
            headers: { cookie: '[REDACTED]', accept: 'text/html' },
        })
    })
})

describe('cleanSensitiveHeaders — step-up proofs and Sumsub tokens (TASK-24812, TASK-24529)', () => {
    it('redacts the step-up header in request headers and in a header map under contexts', () => {
        const event = {
            request: { headers: { 'x-step-up-token': 'proof-jwt', accept: 'application/json' } },
            contexts: { requestHeaders: { 'x-step-up-token': 'proof-jwt' } },
        } as unknown as ErrorEvent
        cleanSensitiveHeaders(event)
        expect(event.request?.headers).toEqual({ 'x-step-up-token': '[REDACTED]', accept: 'application/json' })
        expect(event.contexts).toEqual({ requestHeaders: { 'x-step-up-token': '[REDACTED]' } })
    })

    it('redacts the owner of a bank account, a company as much as a person (TASK-24177)', () => {
        const event = {
            extra: { payload: { accountOwnerName: { businessName: 'Acme' } }, details: { accountOwnerName: 'Acme' } },
            contexts: { account: { business_name: 'Acme', type: 'us' } },
        } as unknown as ErrorEvent
        cleanSensitiveHeaders(event)
        expect(JSON.stringify(event)).not.toContain('Acme')
        expect(event.contexts?.account).toEqual({ business_name: '[REDACTED]', type: 'us' })
    })

    it('drops every crumb that carries a Sumsub token, in the Sentry 8.55 console crumb shape', () => {
        const initConfig = { accessToken: '_act-jwt-eyJabc.def', email: 'a@b.co' }
        const event = {
            breadcrumbs: [
                // Object argument: message is "[object Object]", the token sits only in data.arguments.
                {
                    category: 'console',
                    level: 'log',
                    message: 'InSumSub [object Object]',
                    data: { arguments: ['InSumSub', initConfig], logger: 'console' },
                },
                {
                    category: 'console',
                    level: 'log',
                    message: 'retrying with _act-jwt-eyJxyz.123',
                    data: { arguments: ['retrying with', '_act-jwt-eyJxyz.123'], logger: 'console' },
                },
                {
                    category: 'console',
                    level: 'log',
                    message: 'sdk state [object Object]',
                    data: { arguments: ['sdk state', { nested: ['_act-jwt-eyJnested.1'] }], logger: 'console' },
                },
                {
                    category: 'console',
                    level: 'log',
                    message: 'loaded',
                    data: { arguments: ['loaded'], logger: 'console' },
                },
                { category: 'navigation', message: 'to /home' },
            ],
        } as unknown as ErrorEvent
        cleanSensitiveHeaders(event)
        expect(event.breadcrumbs?.map((crumb) => crumb.message)).toEqual(['loaded', 'to /home'])
        expect(JSON.stringify(event.breadcrumbs)).not.toContain('_act-')
    })
})
