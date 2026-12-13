import posthog from 'posthog-js'
import { sendStoreTapBeacon } from '@/utils/ad-click-attribution'
import { readSignupAttribution } from '@/utils/signup-attribution'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import {
    KEEP_WEB_COOKIE,
    KEEP_WEB_TOKEN,
    STORE_URL,
    iosStoreUrlWithCampaign,
    type MigrationSurface,
    type StoreKind,
} from '@/constants/migration.consts'
import { currentCampaignToken } from '@/utils/in-app-handoff'
import { DeviceType } from '@/hooks/useGetDeviceType'
import { isCapacitor, openExternalUrl, openInOsApp } from '@/utils/capacitor'
import { getFromCookie, getStoredRedirect } from '@/utils/general.utils'
import { sanitizeRedirectURL } from '@/utils/cookie-url.utils'
import {
    buildDeferredPayload,
    copyAndroidClipboardHandoff,
    copyClipboardHandoff,
    playStoreUrlWithReferrer,
    trackDeferredHandoffCreated,
} from '@/utils/deferred-link'

/** True when support's keep-web link has reopened web signup in this browser. */
export function hasKeepWebCookie(): boolean {
    return getFromCookie(KEEP_WEB_COOKIE) === KEEP_WEB_TOKEN
}

/** True when the URL is support's keep-web link itself (before its cookie is saved). */
export function isKeepWebLink(param: string | null): boolean {
    return param === KEEP_WEB_TOKEN
}

/** The store this device downloads from. Desktop has none: it gets the QR code instead. */
export function storeForDevice(deviceType: DeviceType): StoreKind | null {
    if (deviceType === DeviceType.IOS) return 'ios'
    if (deviceType === DeviceType.ANDROID) return 'android'
    return null
}

/** The icon on a download button: the visitor's store, or a QR code on desktop. */
export function storeIcon(store: StoreKind | null): 'apple-logo' | 'google-play' | 'qr-code' {
    if (store === 'ios') return 'apple-logo'
    if (store === 'android') return 'google-play'
    return 'qr-code'
}

/** Track a store CTA click without navigating (for anchors that navigate themselves). */
export function trackStoreClick(store: StoreKind, surface: MigrationSurface, handoff = false) {
    posthog.capture(ANALYTICS_EVENTS.MIGRATION_STORE_CTA_CLICKED, { surface, store, handoff })
    sendStoreTapBeacon(readSignupAttribution()?.journeyId, store)
}

/** Invite or destination known by the CTA, before it is saved in a cookie. */
export interface StoreHandoff {
    invite?: string
    dest?: string
}

/**
 * The page the installed app opens after a web store hand-off. A logged-out visitor
 * who opens a protected link (a /rewards push or campaign link) is sent to /setup
 * and the link is kept as the post-auth redirect. On /setup that redirect is the
 * page they came for; /setup itself is not (TASK-25891). A redirect left by an
 * ended session is skipped: a new account must not inherit another session's page.
 * A redirect with a fragment is skipped too: a claim link keeps its password in
 * `#p=`, and the hand-off travels in the Play referrer and the clipboard. Same
 * rule as buildDeferredPayload's own default dest: the fragment never rides.
 */
function storeHandoffDest(explicitDest?: string): string | undefined {
    if (explicitDest !== undefined || window.location.pathname !== '/setup') return explicitDest
    const stored = getStoredRedirect()
    if (!stored || stored.origin === 'session-end') return undefined
    const dest = sanitizeRedirectURL(stored.destination)
    return dest && !dest.includes('#') ? dest : undefined
}

/**
 * navigate to the app store, tracking which surface sent the user there.
 * on web the deferred deep-link payload (TASK-20772) rides along: android via
 * the Play install referrer with the clipboard as its fallback, iOS via the
 * clipboard hand-off. both the clipboard write and the store open must stay
 * inside the tap gesture — no awaits here.
 */
export function openStore(store: StoreKind, surface: MigrationSurface, handoff?: StoreHandoff) {
    // a native guest is already in the app — nothing to hand off
    if (isCapacitor()) {
        trackStoreClick(store, surface)
        // the in-app sheet opened the web store page before the store app (TASK-23926)
        void openInOsApp(STORE_URL[store])
        return
    }

    let payload = ''
    try {
        payload = buildDeferredPayload(storeHandoffDest(handoff?.dest), handoff?.invite, store)
    } catch {
        // a payload failure must never block the store bounce itself
    }
    trackStoreClick(store, surface, !!payload)

    if (store === 'android') {
        if (payload) {
            // the referrer url IS the written hand-off — count it here, at the tap
            trackDeferredHandoffCreated('android')
            // the app falls back to the clipboard when the store visit loses the referrer
            copyAndroidClipboardHandoff(payload)
        }
        void openExternalUrl(payload ? playStoreUrlWithReferrer(payload) : STORE_URL[store])
        return
    }
    // clipboard write is prompt-free on the web side; the app asks on first launch
    if (payload)
        void copyClipboardHandoff(payload)
            .then(() => trackDeferredHandoffCreated('ios'))
            .catch(() => {})
    void openExternalUrl(iosStoreUrlWithCampaign(currentCampaignToken()))
}

/**
 * Store anchor URL with an Android install referrer.
 * Pair with onStoreAnchorClick for tracking and the clipboard handoff.
 * Keep the anchor's default navigation so it works when popups are blocked.
 */
export function storeAnchorHref(store: StoreKind, native = isCapacitor(), includeDeferredContext = true): string {
    if (!native && store === 'android' && includeDeferredContext) {
        try {
            return playStoreUrlWithReferrer(buildDeferredPayload(storeHandoffDest(), undefined, 'android'))
        } catch {
            // fall through to the bare url — the bounce itself never breaks
        }
    }
    if (!native && store === 'ios') return iosStoreUrlWithCampaign(currentCampaignToken())
    return STORE_URL[store]
}

/** Track a store anchor click and write its clipboard handoff (on Android only when it names an inviter). */
export function onStoreAnchorClick(store: StoreKind, surface: MigrationSurface) {
    if (isCapacitor()) {
        trackStoreClick(store, surface)
        return
    }
    let payload = ''
    try {
        payload = buildDeferredPayload(storeHandoffDest(), undefined, store)
    } catch {}
    trackStoreClick(store, surface, !!payload)
    if (store === 'ios' && payload)
        void copyClipboardHandoff(payload)
            .then(() => trackDeferredHandoffCreated('ios'))
            .catch(() => {})
    // the anchor's href (built at render) carries the android hand-off; a
    // successful rebuild here is the same approximation trackStoreClick uses
    if (store === 'android' && payload) {
        trackDeferredHandoffCreated('android')
        copyAndroidClipboardHandoff(payload)
    }
}
