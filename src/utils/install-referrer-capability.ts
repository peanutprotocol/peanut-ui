import { nativeCapability } from './native-capability'

// Both callers share one registration of the app-local Android plugin.
// Calls on older binaries still return the caller's unavailable fallback.
export const installReferrerCapability = nativeCapability<{
    getReferrer(options?: undefined): Promise<{ referrer: string | null }>
    getInstallInfo(options?: undefined): Promise<{
        installedAt: number | null
        advertisingIdState?: 'present' | 'none' | 'unknown'
        advertisingId?: string | null
    }>
}>('InstallReferrer', { platforms: ['android'] })
