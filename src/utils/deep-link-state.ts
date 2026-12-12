/*
 * Module-level deep-link dispatch state, shared between useNativeAppLinks (the
 * writer) and the boot redirects that yield to it (LandingPageCapacitorGate,
 * RootRedirect, the OTA launch apply in capgo-updater). Set SYNCHRONOUSLY at
 * dispatch: the gate's /home|/setup replace races the deep-link push on cold
 * start, and Next discards the pending push the moment the replace lands — the
 * flag lets the gate yield to a navigation that already happened.
 */

let deepLinkNavigated = false
let deepLinkGeneration = 0
let deepLinkTarget: string | null = null
const deepLinkGenerationListeners = new Set<() => void>()

/*
 * A navigation to a route this bundle does not ship fails its route fetch, and Next then loads the same URL as a
 * new document. On native that boots RootRedirect (scripts/native-build.js), which used to route to the URL
 * again: a reload loop, 67 loads in 16 s on a phone whose older bundle had no information request page
 * (TASK-25775). Session storage outlives the reload, so the new document can tell that the navigation failed.
 */
const NAVIGATED_TARGET_KEY = 'peanut:deepLinkNavigatedTarget'
const FAILED_NAVIGATION_MS = 10_000

// Next adds the trailing slash of the native export and drops it again on the way back from a failed fetch.
// The fragment is left out: a claim link carries its password there.
function comparableTarget(target: string): string {
    try {
        const url = new URL(target, 'https://peanut.me')
        return `${url.pathname.replace(/\/+$/, '')}${url.search}`
    } catch {
        return target.split('#')[0]
    }
}

export function markDeepLinkNavigated(target?: string): number {
    deepLinkNavigated = true
    deepLinkGeneration += 1
    deepLinkTarget = target ?? null
    if (target) {
        try {
            sessionStorage.setItem(
                NAVIGATED_TARGET_KEY,
                JSON.stringify({ target: comparableTarget(target), at: Date.now() })
            )
        } catch {}
    }
    deepLinkGenerationListeners.forEach((listener) => listener())
    return deepLinkGeneration
}

/** True when the document before this one navigated to `target` moments ago: a navigation that reloads failed. */
export function deepLinkTargetFailed(target: string): boolean {
    try {
        const last = JSON.parse(sessionStorage.getItem(NAVIGATED_TARGET_KEY) ?? 'null') as {
            target?: unknown
            at?: unknown
        } | null
        return (
            last?.target === comparableTarget(target) &&
            typeof last.at === 'number' &&
            Date.now() - last.at < FAILED_NAVIGATION_MS
        )
    } catch {
        return false
    }
}

export function hasDeepLinkNavigated(): boolean {
    return deepLinkNavigated
}

export function getDeepLinkGeneration(): number {
    return deepLinkGeneration
}

export function getDeepLinkTarget(): string | null {
    return deepLinkTarget
}

export function subscribeToDeepLinkGeneration(listener: () => void): () => void {
    deepLinkGenerationListeners.add(listener)
    return () => deepLinkGenerationListeners.delete(listener)
}

// Module state outlives a jest test; production code must never call this.
export function resetDeepLinkStateForTests(): void {
    deepLinkNavigated = false
    deepLinkGeneration = 0
    deepLinkTarget = null
}
