import { redactQrTelemetry } from '@/utils/qr-telemetry-privacy'
import { redactLinkSecrets } from '@/utils/link-secret-privacy'
import { redactAdClickIds } from '@/utils/ad-click-id-privacy'
import { SESSION_RECORDING_PRIVACY } from '@/utils/replay-privacy'
import { suppressDuplicateLogin } from '@/utils/login-once-per-session'
import posthog from 'posthog-js'
import {
    beforeSendHandler,
    crossOriginScriptErrorContext,
    isBrowserHostScriptError,
    redactSentryTelemetry,
} from './sentry.utils'
import { inferSentryEnvironment } from '@/utils/sentry-env'
import { withoutBrowserTracing } from '@/utils/sentry-integrations'
import { posthogErrorMirror } from '@/utils/sentry-posthog-mirror'
import { whenIdle } from '@/utils/defer-analytics'
import { importWithChunkRetry } from '@/utils/chunk-error-recovery'
import { startWebVitalsShim, WEB_VITALS_FLUSH_DELAY_MS } from '@/utils/web-vitals-shim'
import { sampleWebVitals } from '@/utils/performance-analytics'
import {
    capSessionEvent,
    isDroppedUiMicroEvent,
    normalizePageviewPathname,
    suppressBurstPageview,
    suppressRepeatedView,
    trackEventSessionCaps,
} from '@/utils/posthog-cost-filters'
import { setBrowserOverridePersonProperty } from '@/utils/posthog-identity'
import { isMarketingRoute } from '@/utils/marketing-routes'
import {
    afterLoadIdle,
    DEFERRED_ADDONS_INIT,
    releaseDeferredAddons,
    rememberRemoteConfig,
} from '@/utils/posthog-deferred-addons'
import { noteAppReviewFriction } from '@/utils/app-review-friction'
import { noteStuckAnalyticsEvent } from '@/features/stuck-detector/signalTap'
import { isNativeFetchRejectionExceptionEvent } from '@/utils/native-fetch-rejection'
import { isExpectedExceptionChain } from '@/utils/expected-exception'
import { installPaymentNetworkGoogleAnalyticsGuard, isPrivateDataPath } from '@/utils/private-routes'
import { captureSignupAttribution, signupAttributionPosthogProperties } from '@/utils/signup-attribution'
import {
    initialSuperProperties,
    isAnalyticsCaptureBuild,
    posthogProjectKey,
    unregisterRetiredSuperProperties,
} from '@/utils/posthog-setup'
import {
    AUTOCAPTURE_SETTINGS,
    redactAutocapture,
    sampleAutocapture,
    trackAutocaptureSampleRate,
} from '@/utils/posthog-autocapture'

// Same conditions as the GA bootstrap in app/layout.tsx: with no GA to disable
// there is nothing to guard, and PERF_BARE builds exist to carry no instrumentation.
if (
    process.env.NODE_ENV !== 'development' &&
    process.env.NEXT_PUBLIC_GA_KEY &&
    process.env.NEXT_PUBLIC_CAPACITOR_BUILD !== 'true' &&
    process.env.NEXT_PUBLIC_PERF_BARE !== 'true'
) {
    installPaymentNetworkGoogleAnalyticsGuard()
}

// NEXT_PUBLIC_PERF_BARE builds strip all instrumentation to A/B jank against production.
const PERF_BARE = process.env.NEXT_PUBLIC_PERF_BARE === 'true'
const POSTHOG_KEY = posthogProjectKey()
const ANALYTICS_CAPTURE = isAnalyticsCaptureBuild()

if (
    typeof window !== 'undefined' &&
    process.env.NODE_ENV !== 'development' &&
    !PERF_BARE &&
    !isPrivateDataPath(window.location.pathname)
) {
    const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com'
    const isNativeBuild = process.env.NEXT_PUBLIC_CAPACITOR_BUILD === 'true'
    // Web journeys begin at the first pageview. Native journeys are created
    // at registration unless a deferred store handoff restores this context
    // first; the native app cannot observe the pre-install browser page.
    const signupAttribution = isNativeBuild ? null : captureSignupAttribution({ includeDocumentReferrer: true })

    // An empty key means this build sends nothing (see posthogProjectKey).
    if (POSTHOG_KEY) {
        // The landing pages start PostHog's add-ons after load (posthog-deferred-addons).
        const deferAddons = isMarketingRoute(window.location.pathname)
        posthog.init(POSTHOG_KEY, {
            // Non-production builds keep the production key for feature flags
            // (posthog-js still requests /flags when capture is opted out) and
            // send nothing else: no event, pageview, identify or $set.
            opt_out_capturing_by_default: !ANALYTICS_CAPTURE,
            // Web posts through the `/relay` Next.js rewrite — the path is intentionally
            // innocuous (`/ingest/` was on uBlock Origin's blocklist as a known PostHog
            // signature, and blocked-client retries flooded the console). The Capacitor
            // static export has no rewrite layer, so it posts to the absolute host.
            api_host: isNativeBuild ? posthogHost : '/relay',
            ui_host: posthogHost,
            person_profiles: 'identified_only',
            // Capture the initial document here, except on native root `/` which is
            // LandingPageCapacitorGate's blank redirect shell (PathnamePageviewTracker
            // captures the /home or /setup destination once the redirect lands).
            // PathnamePageviewTracker adds one event per later Next.js pathname transition
            // and ignores query-only UI state, avoiding history-autocapture's extra volume.
            capture_pageview: !(isNativeBuild && normalizePageviewPathname(window.location.pathname) === '/'),
            // Registered here, not from the async device-context effect: PostHog
            // captures the initial $pageview during init, and super properties are
            // persisted — so a late register left the first open after an OTA
            // carrying the PREVIOUS bundle's release, and a first visit with no
            // `platform`. `loaded` runs before that first capture.
            loaded: (ph) => {
                ph.register({ ...initialSuperProperties(), ...signupAttributionPosthogProperties(signupAttribution) })
                unregisterRetiredSuperProperties(ph)
                trackAutocaptureSampleRate(ph)
                trackEventSessionCaps(ph)
            },
            capture_pageleave: true,
            // Send links carry their secret in `#p=`. The SDK drops the fragment
            // from $current_url, initial and session-entry URLs, web vitals and the
            // replay page URL; before_send below also catches it when encoded.
            disable_capture_url_hashes: true,
            // The payment explorer contains team-only identity and relationship data.
            // Drop every event on client navigation; direct loads skip init above.
            // Doubles as the review nudge's friction tap: every money-flow failure
            // already funnels through here, so the suppressor needs no call sites.
            before_send: (event) => {
                if (isPrivateDataPath(window.location.pathname)) return null
                // Handled WebKit/Chromium connectivity blips: Sentry already filters
                // this class server-side; exception autocapture must not double-report
                // it here (TASK-22408).
                if (isNativeFetchRejectionExceptionEvent(event)) return null
                if (event?.event === '$exception' && Array.isArray(event.properties?.$exception_list)) {
                    const exceptions = event.properties.$exception_list
                    if (isExpectedExceptionChain(exceptions)) return null
                    if (isBrowserHostScriptError(exceptions)) return null
                    const scriptErrorContext = crossOriginScriptErrorContext(
                        exceptions,
                        Array.from(document.scripts),
                        window.location.origin,
                        navigator.userAgent
                    )
                    if (scriptErrorContext) Object.assign(event.properties, scriptErrorContext)
                }
                if (event?.event) {
                    noteAppReviewFriction(event.event)
                    noteStuckAnalyticsEvent(event.event)
                }
                // Dropped AFTER the internal taps above so runtime signals (e.g.
                // `add_money_back_tapped` for stuck-detector) still see every event,
                // while 0-reader UI micro-events never bill PostHog (PR #4573, TASK-26079).
                if (isDroppedUiMicroEvent(event?.event)) return null
                // Login once per session, repeated views once per session or day: runs here,
                // after capture assigned/rotated $session_id — a pre-capture get_session_id()
                // guard misses idle-resumed sessions and double-counts reloads (TASK-22516, TASK-26079).
                if (suppressDuplicateLogin(event) === null) return null
                // Native root `/` redirect shell + sub-2s same-path $pageview bursts (TASK-26079).
                if (suppressBurstPageview(event, { isNativeBuild }) === null) return null
                if (suppressRepeatedView(event, { isNativeBuild }) === null) return null
                // Sampling and the cap run last, so every kept event is already redacted.
                const redacted = redactAdClickIds(redactLinkSecrets(redactQrTelemetry(event)))
                const sampled = sampleWebVitals(redacted)
                if (!sampled) return null
                return capSessionEvent(sampleAutocapture(redactAutocapture(sampled, window.location.href)))
            },
            // Button and link clicks; before_send scrubs their text and attributes.
            // The `autocapture-sample-rate` flag cuts volume without a release.
            ...AUTOCAPTURE_SETTINGS,
            /*
             * Session recording is ON everywhere, native included, as a deliberate
             * trial from 1.0.48.
             *
             * It starts at `whenIdle` (after `load` on the marketing site) rather
             * than at init: rrweb's recorder is a separate ~183 KB script whose
             * load and first full-DOM snapshot landed in the middle of page load,
             * and on the landing page that is the single largest blocking cost
             * after the framework itself. Recording still
             * covers every session — it begins a beat later, so the opening moment
             * of a replay is not captured.
             *
             * It was disabled on native in 1.0.45 on the theory that rrweb's
             * per-mutation DOM serialization was the jank users reported. That was
             * never isolated: 1.0.45 also made pull-to-refresh listeners passive
             * (the whole app's touch handling), dropped Sentry BrowserTracing and
             * the data-sentry-* DOM annotations, and moved confetti off the main
             * thread — so the improvement has at least four candidate causes and
             * replay may not be the main one.
             *
             * Since then the amplifier that made rrweb worst on native is gone:
             * useStaleDeploymentReload now bounds the document to 12h, so the node
             * mirror and event buffers no longer grow across a document that lived
             * for days. If this build does regress, full_snapshot_interval_millis
             * (default 5 minutes of full-DOM re-serialization) is the first knob to
             * reach for, before switching recording off again.
             */
            disable_session_recording: true,
            // Masks amounts, ids, addresses, names in sensitive areas, picked images,
            // QR payloads and claim-link secrets; drops network bodies and headers.
            session_recording: SESSION_RECORDING_PRIVACY,
            // Only the flush delay is set here: web vitals and their metric list
            // stay with the remote config. A metric buffered when the visitor
            // leaves is lost, so a shorter wait keeps more LCP samples.
            capture_performance: { web_vitals_delayed_flush_ms: WEB_VITALS_FLUSH_DELAY_MS },
            ...(deferAddons ? DEFERRED_ADDONS_INIT : {}),
        })

        if (deferAddons) {
            const latestRemoteConfig = rememberRemoteConfig(posthog)
            afterLoadIdle(() => {
                releaseDeferredAddons(posthog, latestRemoteConfig())
                if (ANALYTICS_CAPTURE) posthog.startSessionRecording()
            })
        } else if (ANALYTICS_CAPTURE) {
            whenIdle(() => posthog.startSessionRecording())
        }
    }

    // No-ops unless the document is one PostHog refuses to measure (iOS native,
    // served from capacitor://). Not deferred to idle like the recorder above:
    // the INP observer has to exist before the taps it measures. `web-vitals`
    // itself loads dynamically inside, so http(s) documents never fetch it.
    startWebVitalsShim()

    // expose the instance like the official snippet does — console access for
    // QA (feature-flag overrides) and support
    // debugging; the npm bundle doesn't attach it by itself
    ;(window as Window & { posthog?: typeof posthog }).posthog = posthog

    // The web build inits Sentry via sentry.client.config.ts (injected by
    // withSentryConfig) with tunnelRoute '/monitoring'. The Capacitor static
    // export runs neither withSentryConfig nor a server for that tunnel, so
    // without this it reports nothing — init here and post straight to the DSN.
    if (isNativeBuild && process.env.NEXT_PUBLIC_SENTRY_DSN) {
        /*
         * Imported here rather than at module scope: this file is loaded on every
         * page, and a static import put the ~440 KB SDK in the web bundle too —
         * where it was parsed and evaluated (~1.7s of CPU on the landing page)
         * for a branch that only ever runs in the Capacitor build.
         */
        // unhandled, a ChunkLoadError here would trip the inline reload script
        const loadSdk = () => importWithChunkRetry(() => import('@sentry/nextjs')).catch(() => null)
        void loadSdk().then((Sentry) => {
            if (!Sentry) return
            Sentry.init({
                dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
                environment: inferSentryEnvironment(),
                release: process.env.NEXT_PUBLIC_GIT_COMMIT_HASH,
                // Errors captured at 100%; tracing fully off on native — BrowserTracing
                // wraps fetch/XHR, patches history and runs PerformanceObservers in every
                // session regardless of tracesSampleRate (sampling only gates sending),
                // and that instrumentation overhead is visible jank in the WebView.
                sampleRate: 1.0,
                tracesSampleRate: 0,
                // Synthesizes a stack for message events (captureConsole on a
                // non-Error, the explicit captureMessage calls) so they attribute
                // to a call site — see the web init in sentry-init.ts.
                attachStacktrace: true,
                beforeSend: (event) => (isPrivateDataPath(window.location.pathname) ? null : beforeSendHandler(event)),
                beforeSendTransaction: (event) =>
                    isPrivateDataPath(window.location.pathname) ? null : redactSentryTelemetry(event),
                // A WebView that can't reach the bundler can't reach ingest either,
                // so the report of the failure died with the session. The offline
                // transport parks undeliverable envelopes in IndexedDB and flushes
                // them on a later launch — the failures worth reading are exactly
                // the ones that happen while the network is misbehaving.
                transport: Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport),
                integrations: (defaults) => [
                    ...withoutBrowserTracing(defaults),
                    Sentry.captureConsoleIntegration({ levels: ['error'] }),
                    // Same PostHog $exception mirror as the web init, so native
                    // errors keep their session-replay correlation.
                    posthogErrorMirror(),
                ],
            })

            /*
             * `release` above is the JS bundle's commit — with OTA updates it can differ
             * from the installed binary, which made PEANUT-UI-R5F look like it came from
             * a build it didn't. Tag the binary identity on every event so the skew is
             * always visible; swControlled flags a stale pre-2026-04 service worker
             * still intercepting requests inside the WebView.
             */
            Sentry.setTag('swControlled', String(!!navigator.serviceWorker?.controller))
            import('@capacitor/app')
                .then(({ App }) => App.getInfo())
                .then((info) => {
                    Sentry.setTag('binaryVersion', info.version)
                    Sentry.setTag('binaryBuild', info.build)
                })
                .catch(() => {})
        })
    }

    // Brave identifies as Chrome in User-Agent — detect it and set a person property
    // only for already-identified users (deduped per distinct_id) so anonymous Brave
    // visitors are never promoted to identified profiles and signed-in users do not
    // emit `$set` on every page load (TASK-26079).
    if (POSTHOG_KEY && navigator.brave) {
        navigator.brave
            .isBrave()
            .then((isBrave) => {
                if (isBrave) {
                    setBrowserOverridePersonProperty('Brave')
                }
            })
            .catch(() => {})
    }
}
