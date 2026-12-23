import { SUPPORT_EMAIL } from '@/constants/crisp'
import { DEFAULT_KILL_SWITCHES, FULL_MAINTENANCE_ALLOWED_PATHS } from './kill-switches.consts'
import type {
    AppUpdateCutoffs,
    EmergencyGate,
    EmergencyGateMode,
    EmergencyGatePlatform,
    KillSwitches,
} from './kill-switches.types'

type Key = keyof KillSwitches

const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === 'string')

// a value counts only if it has the same shape as the default for its key
const isValidValue = (key: Key, value: unknown): boolean =>
    Array.isArray(DEFAULT_KILL_SWITCHES[key]) ? isStringArray(value) : typeof value === 'boolean'

/** Empty is a confirmed policy with no critical cutoff. Invalid or absent is unknown. */
export function parseAppUpdateCutoffs(raw: unknown): AppUpdateCutoffs | undefined {
    if (!raw || typeof raw !== 'object') return undefined
    const prototype = Object.getPrototypeOf(raw)
    if (prototype !== Object.prototype && prototype !== null) return undefined

    const cutoffs: AppUpdateCutoffs = {}
    for (const key of Reflect.ownKeys(raw)) {
        if (key !== 'ios' && key !== 'android') return undefined
        const value = (raw as Record<string, unknown>)[key]
        if (typeof value !== 'string') return undefined
        if (key === 'ios') {
            if (!/^(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){0,2}$/.test(value) || !/[1-9]/.test(value))
                return undefined
        } else if (!/^[1-9][0-9]{0,9}$/.test(value) || Number(value) > 2_100_000_000) {
            return undefined
        }
        cutoffs[key] = value
    }
    return cutoffs
}

const EMERGENCY_GATE_MODES: readonly EmergencyGateMode[] = ['freeze', 'store_update', 'ota_now']
const EMERGENCY_GATE_PLATFORMS: readonly EmergencyGatePlatform[] = ['ios', 'android', 'web']

/**
 * Defense-in-depth CTA URL allowlist matching the backend parser:
 * only https://peanut.me(/...), Apple App Store, Google Play Store, or mailto:support@peanut.me.
 * The app's own support button also needs SUPPORT_EMAIL, which the backend does not send.
 */
export function isSafeEmergencyGateUrl(raw: unknown): raw is string {
    if (typeof raw !== 'string') return false
    const trimmed = raw.trim()
    if (!trimmed || trimmed !== raw) return false
    if (['mailto:support@peanut.me', `mailto:${SUPPORT_EMAIL}`].includes(trimmed.toLowerCase())) return true
    let parsed: URL
    try {
        parsed = new URL(trimmed)
    } catch {
        return false
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return false
    if (parsed.hostname === 'peanut.me') return true
    if (parsed.hostname === 'apps.apple.com') return true
    if (parsed.hostname === 'play.google.com' && parsed.pathname.startsWith('/store/apps/')) return true
    return false
}

/** Parses an active emergencyGate payload from GET /config/kill-switches. Fails open (null) on malformed input. */
export function parseEmergencyGate(raw: unknown): EmergencyGate | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const obj = raw as Record<string, unknown>
    if (obj.active !== true) return null
    if (typeof obj.mode !== 'string' || !(EMERGENCY_GATE_MODES as readonly string[]).includes(obj.mode)) return null
    if (typeof obj.title !== 'string' || !obj.title.trim()) return null
    if (typeof obj.body !== 'string' || !obj.body.trim()) return null

    let platforms: EmergencyGatePlatform[] | undefined
    if (obj.platforms !== undefined) {
        if (!Array.isArray(obj.platforms) || obj.platforms.length === 0) return null
        if (
            !obj.platforms.every(
                (p) => typeof p === 'string' && (EMERGENCY_GATE_PLATFORMS as readonly string[]).includes(p)
            )
        ) {
            return null
        }
        platforms = obj.platforms as EmergencyGatePlatform[]
    }

    const ctaLabel = typeof obj.ctaLabel === 'string' && obj.ctaLabel.trim() ? obj.ctaLabel.trim() : undefined
    const ctaUrl = isSafeEmergencyGateUrl(obj.ctaUrl) ? obj.ctaUrl : undefined

    return {
        active: true,
        mode: obj.mode as EmergencyGateMode,
        ...(platforms && { platforms }),
        title: obj.title.trim(),
        body: obj.body.trim(),
        ...(ctaLabel && { ctaLabel }),
        ...(ctaUrl && { ctaUrl }),
    }
}

export function isEmergencyGateForPlatform(gate: EmergencyGate | null, platform: EmergencyGatePlatform): boolean {
    if (!gate?.active) return false
    if (!gate.platforms || gate.platforms.length === 0) return true
    return gate.platforms.includes(platform)
}

/** Keeps only known keys whose value has the right type. Anything else becomes {}. */
export function sanitizeKillSwitches(raw: unknown): Partial<KillSwitches> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(DEFAULT_KILL_SWITCHES) as Key[]) {
        const value = (raw as Record<string, unknown>)[key]
        if (isValidValue(key, value)) result[key] = value
    }
    // ponytail: list entries are not checked against the provider/currency unions; an unknown entry never matches
    return result as Partial<KillSwitches>
}

/** Per key: server value, else saved value, else the built-in default. */
export function resolveKillSwitches(server: unknown, saved: unknown): KillSwitches {
    return { ...DEFAULT_KILL_SWITCHES, ...sanitizeKillSwitches(saved), ...sanitizeKillSwitches(server) }
}

/**
 * Where full maintenance should send this page, or null to stay.
 *
 * Going in is immediate, on saved or default values. Leaving /maintenance waits
 * for the API to answer (`answered`), so a stale "off" never bounces the user to
 * /home and back. Demo mode (the app-store review sandbox, no real API) never
 * redirects either way, so a stale saved value cannot lock reviewers out.
 */
export function maintenanceRedirectTarget(
    pathname: string | null,
    enableFullMaintenance: boolean,
    demoMode: boolean,
    answered: boolean
): '/maintenance' | '/home' | null {
    if (!pathname || demoMode) return null
    // the native export uses trailing slashes
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
    if (!enableFullMaintenance) return path === '/maintenance' && answered ? '/home' : null
    return FULL_MAINTENANCE_ALLOWED_PATHS.includes(path) ? null : '/maintenance'
}
