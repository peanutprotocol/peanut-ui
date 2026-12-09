import { nativeCapability } from './native-capability'

export type AttStatus = 'authorized' | 'denied' | 'restricted' | 'not_determined'

export interface AttResult {
    status: AttStatus
    /** Present ONLY when status === 'authorized' and non-zero. */
    idfa?: string
}

interface IosAttributionPlugin {
    getTrackingAuthorizationStatus(options?: undefined): Promise<{ status?: string; idfa?: string }>
    requestTrackingAuthorization(options?: undefined): Promise<{ status?: string; idfa?: string }>
    getAdServicesAttributionToken(options?: undefined): Promise<{ token?: string | null }>
}

const ZERO_UUID = '00000000-0000-0000-0000-000000000000'
const VALID_ATT_STATUSES = new Set<string>(['authorized', 'denied', 'restricted', 'not_determined'])

// App-local iOS plugin (ios/App/App/SkanConversionPlugin.swift). Older binaries
// and other platforms return safe fallbacks without throwing.
const IosAttribution = nativeCapability<IosAttributionPlugin>('IosAttribution', { platforms: ['ios'] })

export function sanitizeAttResult(raw: { status?: unknown; idfa?: unknown } | null | undefined): AttResult {
    const status: AttStatus =
        typeof raw?.status === 'string' && VALID_ATT_STATUSES.has(raw.status)
            ? (raw.status as AttStatus)
            : 'not_determined'
    if (status !== 'authorized') return { status }
    const idfa =
        typeof raw?.idfa === 'string' && raw.idfa.trim().length > 0 && raw.idfa.toLowerCase() !== ZERO_UUID
            ? raw.idfa.trim()
            : undefined
    return idfa ? { status, idfa } : { status }
}

/** Reads the current iOS ATT authorization status without showing a system dialog. */
export async function getTrackingAuthorizationStatus(): Promise<AttResult> {
    if (!IosAttribution.isSupportedPlatform()) return { status: 'not_determined' }
    const raw = await IosAttribution.call('getTrackingAuthorizationStatus', undefined, () => ({
        status: 'not_determined',
    }))
    return sanitizeAttResult(raw)
}

/** Shows the native iOS ATT system prompt and returns the resulting status (and IDFA only when authorized). */
export async function requestTrackingAuthorization(): Promise<AttResult> {
    if (!IosAttribution.isSupportedPlatform()) return { status: 'not_determined' }
    const raw = await IosAttribution.call('requestTrackingAuthorization', undefined, () => ({
        status: 'not_determined',
    }))
    return sanitizeAttResult(raw)
}

/** Captures the Apple Search Ads (AdServices) attribution token silently on iOS (no ATT prompt required). */
export async function getAdServicesAttributionToken(): Promise<string | null> {
    if (!IosAttribution.isSupportedPlatform()) return null
    const raw = await IosAttribution.call('getAdServicesAttributionToken', undefined, () => ({ token: null }))
    return typeof raw?.token === 'string' && raw.token.trim().length > 0 ? raw.token.trim() : null
}
