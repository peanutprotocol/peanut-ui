import { nativeCapability } from './native-capability'

export type MetaInstallReferrerProvider = 'facebook' | 'instagram' | 'facebook_lite'

export interface MetaInstallReferrerResult {
    installReferrer: string | null
    actualTimestamp?: number | null
    isCt?: number | null
    provider?: MetaInstallReferrerProvider | null
}

// Callers share one registration of the app-local Android plugin.
// Calls on older binaries still return the caller's unavailable fallback.
export const installReferrerCapability = nativeCapability<{
    getReferrer(options?: undefined): Promise<{
        referrer: string | null
        referrerClickTimestampSeconds?: number | null
        installBeginTimestampSeconds?: number | null
    }>
    getInstallInfo(options?: undefined): Promise<{
        installedAt: number | null
        advertisingIdState?: 'present' | 'none' | 'unknown'
        advertisingId?: string | null
    }>
    getMetaInstallReferrer(options: { appId: string }): Promise<MetaInstallReferrerResult>
}>('InstallReferrer', { platforms: ['android'] })
