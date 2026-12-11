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

export function markDeepLinkNavigated(target?: string): number {
    deepLinkNavigated = true
    deepLinkGeneration += 1
    deepLinkTarget = target ?? null
    deepLinkGenerationListeners.forEach((listener) => listener())
    return deepLinkGeneration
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

/*
 * A full-document load at a deep path boots RootRedirect (scripts/native-build.js), which routes to the URL
 * it was loaded at. When this bundle does not ship that route, the route fetch fails, Next loads the same URL
 * as a new document, and RootRedirect routes there again: a reload loop, 67 loads in 16 s on one phone whose
 * older bundle had no information request page (TASK-25775). Session storage outlives those reloads.
 */
const BOOT_REDIRECT_KEY = 'peanut:bootRedirect'
const BOOT_REDIRECT_RETRY_MS = 10_000

/** False when the document before this one redirected to the same target moments ago: that redirect failed. */
export function claimBootRedirect(target: string): boolean {
    try {
        const last = JSON.parse(sessionStorage.getItem(BOOT_REDIRECT_KEY) ?? 'null') as {
            target?: unknown
            at?: unknown
        } | null
        const repeated =
            last?.target === target && typeof last.at === 'number' && Date.now() - last.at < BOOT_REDIRECT_RETRY_MS
        sessionStorage.setItem(BOOT_REDIRECT_KEY, JSON.stringify({ target, at: Date.now() }))
        return !repeated
    } catch {
        return true
    }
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
