'use client'

import { PEANUT_API_URL } from '@/constants/general.consts'
import type { StoreKind } from '@/constants/migration.consts'
import { marketingQrAnalyticsAllowed } from '@/features/marketing-qr/consent'
import { isNativeBridge } from '@/utils/capacitor'
import { isAnalyticsCaptureBuild } from '@/utils/posthog-setup'

const COMMITTED_JOURNEY_PREFIX = 'peanut.ad-click.committed:'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function isEligibleBrowser(): boolean {
    return (
        typeof window !== 'undefined' && !isNativeBridge() && isAnalyticsCaptureBuild() && marketingQrAnalyticsAllowed()
    )
}

function sanitizePathname(pathname: string | null | undefined): string {
    const raw = (pathname ?? '/').split(/[?#]/, 1)[0]?.trim() || '/'
    return raw.startsWith('/') ? raw.slice(0, 512) : '/'
}

/**
 * Commits any short-lived HttpOnly ad-click cookie set by `/go/<key>` against
 * the browser's canonical `journeyId`. Runs strictly after browser consent
 * (`marketingQrAnalyticsAllowed`) and at most once per journey per tab.
 * Never throws; when no click cookie exists the route answers 204.
 */
export function commitPendingAdClick(journeyId: string | null | undefined): void {
    if (!journeyId || !UUID_PATTERN.test(journeyId) || !isEligibleBrowser()) return
    const storageKey = `${COMMITTED_JOURNEY_PREFIX}${journeyId}`
    try {
        if (window.sessionStorage.getItem(storageKey) === '1') return
        window.sessionStorage.setItem(storageKey, '1')
    } catch {
        // Proceed best-effort if sessionStorage is unavailable in restricted contexts.
    }
    void fetch('/api/ad-click/commit', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ journeyId }),
    }).catch(() => {
        // Never disrupt landing-page navigation or attribution flow.
    })
}

/**
 * Fires a best-effort `POST /app-events/store-tap` beacon when a consented web
 * visitor taps an App Store / Google Play button on a journey that may have an
 * attributed ad click. Never throws or blocks navigation.
 */
export function sendStoreTapBeacon(
    journeyId: string | null | undefined,
    store: StoreKind,
    landingPath?: string | null
): void {
    if (!journeyId || !UUID_PATTERN.test(journeyId) || !isEligibleBrowser() || !PEANUT_API_URL) return
    void fetch(`${PEANUT_API_URL}/app-events/store-tap`, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            journeyId,
            store,
            landingPath: sanitizePathname(landingPath ?? window.location.pathname),
        }),
    }).catch(() => {
        // Best-effort beacon; never block store handoff.
    })
}
