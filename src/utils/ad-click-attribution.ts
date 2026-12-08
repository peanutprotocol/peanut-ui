'use client'

import type { StoreKind } from '@/constants/migration.consts'
import { marketingQrAnalyticsAllowed } from '@/features/marketing-qr/consent'
import { apiFetch } from '@/utils/api-fetch'
import { isNativeBridge } from '@/utils/capacitor'
import { isAnalyticsCaptureBuild } from '@/utils/posthog-setup'

const GO_CLICK_HINT_COOKIE_NAME = 'peanut_ad_click_hint'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

let commitInFlight = false

function isEligibleBrowser(): boolean {
    const native =
        typeof isNativeBridge === 'function' ? isNativeBridge() : process.env.NEXT_PUBLIC_CAPACITOR_BUILD === 'true'
    return (
        typeof window !== 'undefined' &&
        typeof fetch === 'function' &&
        !native &&
        isAnalyticsCaptureBuild() &&
        marketingQrAnalyticsAllowed()
    )
}

function hasAdClickHintCookie(): boolean {
    try {
        return document.cookie.split(';').some((part) => part.trim() === `${GO_CLICK_HINT_COOKIE_NAME}=1`)
    } catch {
        return false
    }
}

function sanitizePathname(pathname: string | null | undefined): string {
    const raw = (pathname ?? '/').split(/[?#]/, 1)[0]?.trim() || '/'
    return raw.startsWith('/') ? raw.slice(0, 512) : '/'
}

/**
 * Commits any short-lived HttpOnly ad-click cookie set by `/go/<key>` against
 * the browser's canonical `journeyId`. Only fires when the non-HttpOnly 1-bit
 * `peanut_ad_click_hint=1` flag cookie is present and browser consent passes
 * (`marketingQrAnalyticsAllowed`), so ordinary visits make zero requests and
 * never lock out a later `/go/` ad click on the same journey.
 */
export function commitPendingAdClick(journeyId: string | null | undefined): void {
    if (!journeyId || !UUID_PATTERN.test(journeyId) || !isEligibleBrowser()) return
    if (!hasAdClickHintCookie() || commitInFlight) return
    commitInFlight = true
    void fetch('/api/ad-click/commit', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ journeyId }),
    })
        .catch(() => {
            // Never disrupt landing-page navigation or attribution flow.
        })
        .finally(() => {
            commitInFlight = false
        })
}

/**
 * Fires a best-effort `POST /app-events/store-tap` beacon through `apiFetch`
 * when a consented web visitor taps an App Store / Google Play button.
 * Never throws or blocks navigation.
 */
export function sendStoreTapBeacon(
    journeyId: string | null | undefined,
    store: StoreKind,
    landingPath?: string | null
): void {
    if (!journeyId || !UUID_PATTERN.test(journeyId) || !isEligibleBrowser()) return
    void apiFetch('/app-events/store-tap', {
        method: 'POST',
        includeAuth: false,
        keepalive: true,
        body: JSON.stringify({
            journeyId,
            store,
            landingPath: sanitizePathname(landingPath ?? window.location.pathname),
        }),
    }).catch(() => {
        // Best-effort beacon; never block store handoff.
    })
}
