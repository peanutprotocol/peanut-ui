import { APP_RELEASE } from '@/constants/app-release'
import { getPlatform } from '@/utils/capacitor'
import { getCachedBinaryVersion } from '@/utils/app-version'
import { inferSentryEnvironment } from '@/utils/sentry-env'

/**
 * The PostHog project key baked into this build, or null when it has none. A
 * build with no key skips PostHog instead of initializing it with no token.
 */
export function posthogProjectKey(): string | null {
    return process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim() || null
}

/**
 * Whether this build sends analytics. Only production does: staging, Vercel
 * previews, the Staging-OTA native build and local builds load PostHog with
 * capture opted out, so they keep the production key for feature flags and
 * send no event, pageview, replay or identify (Hugo, 2026-10-20).
 *
 * Web builds use the Sentry environment (Vercel production vs preview/staging).
 * Both native lanes report `native`; the Staging-OTA lane bakes the staging
 * site URL. Read from env rather than BASE_URL (same default) because
 * general.consts pulls viem chains into the earliest client bundle.
 */
export function isAnalyticsCaptureBuild(): boolean {
    const environment = inferSentryEnvironment()
    if (environment === 'production') return true
    return environment === 'native' && (process.env.NEXT_PUBLIC_BASE_URL || 'https://peanut.me') === 'https://peanut.me'
}

/**
 * Super properties registered in posthog.init's `loaded` callback, which runs
 * before the initial $pageview is captured. Anything registered later (the
 * async device context in locale-store) misses a visitor's first pageview,
 * because super properties are only persisted from that point on.
 */
export function initialSuperProperties(): Record<string, string> {
    return { app_release: APP_RELEASE, platform: getPlatform() }
}

/**
 * Super properties a removed experiment registered. PostHog persists super properties on the device, so devices
 * enrolled before the removal keep sending them on every event until they are unregistered. `welcome_variant`:
 * the landing's `welcome-headline-copy` experiment, removed with the sign-up redesign (TASK-25016).
 */
const RETIRED_SUPER_PROPERTIES = ['welcome_variant'] as const

export function unregisterRetiredSuperProperties(ph: { unregister: (property: string) => void }): void {
    for (const property of RETIRED_SUPER_PROPERTIES) ph.unregister(property)
}

/**
 * Records whether the document was visible when its $pageview was sent. About half of the Android opens from
 * Instagram ads never render: no paint, no scroll, no touch (TASK-25445). A pageview sent while hidden and followed
 * by no other event is a background load that nobody saw; one followed by events was preloaded, then opened.
 */
export function withPageviewVisibility<T extends { event?: string; properties?: Record<string, unknown> } | null>(
    event: T,
    visibility: DocumentVisibilityState
): T {
    if (event?.event === '$pageview' && event.properties) event.properties.document_visibility = visibility
    return event
}

type ClientFlagProperties = {
    client_platform: 'android' | 'ios' | 'web'
    binary_version?: string
}

let lastClientFlagProperties: ClientFlagProperties | null = null

export function currentClientFlagProperties(): ClientFlagProperties | null {
    return lastClientFlagProperties
}

export async function clientFlagProperties(): Promise<ClientFlagProperties> {
    const platform = getPlatform()
    const props: ClientFlagProperties = {
        client_platform: platform === 'android-native' ? 'android' : platform === 'ios-native' ? 'ios' : 'web',
    }
    if (props.client_platform !== 'web') {
        const version = await getCachedBinaryVersion()
        if (version) props.binary_version = version
    }
    lastClientFlagProperties = props
    return props
}
