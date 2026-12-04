import type { IUserProfile } from '@/interfaces/interfaces'
import type { FeatureReportEntry, IdentityVerification, SignupIntents } from '@/types/capabilities'
import type { ProviderId } from '@/types/provider.types'
import { bridgeProviderIdForResidence, providerIdFor } from '@/utils/provider.utils'
import type { KycFeature } from './report'

/**
 * Readers for the fields api#2301 adds. Each one is optional on the wire, so each reader falls back
 * to what the app knew before (spec 7.4): the UI works against an API with and without them.
 */

/**
 * The provider record behind an entry, for its "Account provider" detail line and the (?) sheet. The
 * entry's own `provider` names it; an older API sends none, so the app's registry answers by feature.
 */
export function entryProviderId(
    entry: FeatureReportEntry | undefined,
    scope: { feature: KycFeature; currency?: string; residenceIso2?: string | null }
): ProviderId {
    const { feature, currency, residenceIso2 } = scope
    const code = entry?.provider ?? fallbackProvider(feature, currency, residenceIso2)
    if (code === 'bridge') return bridgeProviderIdForResidence(residenceIso2)
    // Manteca runs an entity per currency; its QR payments are the Argentine one's
    return providerIdFor(code, currency ?? (feature === 'qr' ? 'ARS' : undefined)) ?? 'bridge'
}

function fallbackProvider(
    feature: KycFeature,
    currency: string | undefined,
    residenceIso2: string | null | undefined
): NonNullable<FeatureReportEntry['provider']> {
    const livesInBrazil = residenceIso2?.toUpperCase() === 'BR'
    switch (feature) {
        case 'bank':
            return 'bridge'
        case 'card':
            return 'rain'
        case 'qr':
            return livesInBrazil ? 'avenia' : 'manteca'
        case 'local':
            return currency === 'BRL' && livesInBrazil ? 'avenia' : 'manteca'
    }
}

/** The ID check was started and nothing was submitted yet: Home offers "Continue the ID check". */
export function idCheckLeftPartWay(identity: IdentityVerification | undefined): boolean {
    return identity?.status === 'action_required' && identity.notSubmitted === true
}

/**
 * What the user declared at signup, as features. The API computes it (`signupIntents`); an older API
 * sends only the answers, which map here the way the API maps them (`intentsFromSignupPreferences`).
 * Null when the user gave no answers.
 */
export function signupIntentsOf(
    user: Pick<IUserProfile, 'signupIntents' | 'signupPreferences'> | null | undefined
): SignupIntents | null {
    if (user?.signupIntents) return user.signupIntents
    const preferences = user?.signupPreferences
    if (!preferences) return null
    return {
        qr: true,
        bank: preferences.fundingChannel === 'bank' || preferences.paymentChannel === 'bank',
        local: preferences.fundingChannel === 'brlBank' || preferences.fundingChannel === 'arsBank',
        card: preferences.paymentChannel === 'card',
    }
}
