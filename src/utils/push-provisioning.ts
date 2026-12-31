import { nativeCapability } from './native-capability'

/**
 * Independent PostHog launch gates. Keep each off until its platform approval
 * and provisioning flow are verified on a production binary.
 */
export const PUSH_PROVISIONING_FLAGS = {
    apple: 'push-provisioning-apple',
    google: 'push-provisioning-google',
} as const

export interface PushProvisioningAvailability {
    available: boolean
    alreadyInWallet: boolean
    /** The wallet could not be read, so `alreadyInWallet: false` is not a confirmed miss. */
    lookupFailed?: boolean
    /** Android: SDK code of a failed lookup, and how many tokens in any state a completed one matched. */
    lookupErrorCode?: number
    matchedTokens?: number
}

export interface AddCardToWalletArgs {
    /** Peanut's internal card UUID, used by Wallet extensions to fetch credentials. */
    peanutCardId?: string
    cardId: string
    cardSecret: string
    cardholderName?: string
    last4?: string
    displayName?: string
    address?: {
        line1: string
        line2?: string
        city: string
        region: string
        postalCode: string
        countryCode: string
    }
}

export interface AddCardToWalletResult {
    added: boolean
    canceled?: boolean
    alreadyInWallet?: boolean
    error?: string
    code?: string
    mppErrorCode?: number
    last4?: string
}

interface PushProvisioningPlugin {
    getGoogleWalletCardStatus(options: { cardId: string }): Promise<{ status: string }>
    isAvailable(options: { last4?: string }): Promise<PushProvisioningAvailability>
    rememberCard(options: { peanutCardId: string; last4: string; displayName?: string }): Promise<void>
    setWalletAuthorizationToken(options: { cardId: string; token: string; expiresIn: number }): Promise<void>
    clearWalletSession(options: Record<string, never>): Promise<void>
    clearWalletLegacySession(options: Record<string, never>): Promise<void>
    clearWalletCard(options: Record<string, never>): Promise<void>
    clearWalletAuthorizationToken(options: Record<string, never>): Promise<void>
    clearWalletStateIfCardMatches(options: { cardId: string }): Promise<void>
    addCard(options: AddCardToWalletArgs): Promise<AddCardToWalletResult>
}

// App-local plugin (ios/App/App/PushProvisioningPlugin.swift, android
// src/meawallet/java). Binaries built without the MeaWallet SDK — and OTA'd JS
// on older binaries — don't have it, so every caller treats "unavailable" as
// false and falls back to the manual add-to-wallet carousel.
const PushProvisioning = nativeCapability<PushProvisioningPlugin>('PushProvisioning', {
    platforms: ['ios', 'android'],
})

/**
 * Can this device do one-tap wallet provisioning? `alreadyInWallet` is a
 * last-four match, which can be another card with the same digits. Android
 * treats an active or suspended match as this card being in Google Wallet;
 * iOS only trusts it after the native add has confirmed the exact card.
 * False on web, binaries without the SDK, or without required entitlements.
 */
export async function getPushProvisioningAvailability(last4?: string): Promise<PushProvisioningAvailability> {
    return PushProvisioning.call('isAvailable', { last4 }, () => ({
        available: false,
        alreadyInWallet: false,
        lookupFailed: true,
    }))
}

export type GoogleWalletCardStatus = 'present' | 'absent' | 'pending' | 'unknown' | 'unsupported'

export async function getGoogleWalletCardStatus(cardId: string): Promise<GoogleWalletCardStatus> {
    if (!cardId) return 'unknown'
    const result = await PushProvisioning.call('getGoogleWalletCardStatus', { cardId }, (error) => ({
        status:
            error && typeof error === 'object' && 'code' in error && error.code === 'UNIMPLEMENTED'
                ? 'unsupported'
                : 'unknown',
    }))
    switch (result?.status) {
        case 'present':
        case 'absent':
        case 'pending':
        case 'unsupported':
            return result.status
        default:
            return 'unknown'
    }
}

/**
 * Run the native add-to-wallet flow (Apple Pay sheet / Google Pay tokenization).
 * Never throws: failures come back as `{ added: false, error }` so the caller
 * can toast + report without a try/catch at every call site.
 */
export async function addCardToWallet(args: AddCardToWalletArgs): Promise<AddCardToWalletResult> {
    return PushProvisioning.call('addCard', args, (error) => ({
        added: false,
        error: error instanceof Error ? error.message : 'unavailable',
        ...(error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
            ? { code: error.code }
            : {}),
    }))
}

/** Mirror non-sensitive card metadata so Apple Wallet can discover the issuer. */
export async function rememberCardForWallet(card: {
    peanutCardId: string
    last4: string
    displayName?: string
}): Promise<void> {
    await PushProvisioning.call('rememberCard', card, () => undefined)
}

/** Keep the revocable, card-scoped credential used by direct Wallet launches. */
export async function syncWalletAuthorizationToken(cardId: string, token: string, expiresIn: number): Promise<void> {
    await PushProvisioning.call('setWalletAuthorizationToken', { cardId, token, expiresIn }, () => undefined)
}

/** End the native Wallet session on logout. iOS also removes the extension's credential and card metadata. */
export async function clearWalletSession(): Promise<void> {
    await PushProvisioning.call('clearWalletSession', {}, () => undefined)
}

/** Remove only the legacy full-session item left by older app bundles. */
export async function clearLegacyWalletSessionForWallet(): Promise<void> {
    await PushProvisioning.call('clearWalletLegacySession', {}, () => undefined)
}

/** Remove only the discoverable card metadata when the rollout gate closes. */
export async function clearWalletCardForWallet(): Promise<void> {
    await PushProvisioning.call('clearWalletCard', {}, () => undefined)
}

/** Drop the direct Wallet credential when the rollout is disabled. */
export async function clearWalletAuthorizationToken(): Promise<void> {
    await PushProvisioning.call('clearWalletAuthorizationToken', {}, () => undefined)
}

/** Undo a stale async write without erasing a replacement card's Wallet state. */
export async function clearWalletStateIfCardMatches(cardId: string): Promise<void> {
    await PushProvisioning.call('clearWalletStateIfCardMatches', { cardId }, () => undefined)
}
