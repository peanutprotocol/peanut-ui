export interface AppUpdateCutoffs {
    ios?: string
    android?: string
}

export type EmergencyGateMode = 'freeze' | 'store_update' | 'ota_now'
export type EmergencyGatePlatform = 'ios' | 'android' | 'web'

/** Server-resolved per-user or fleet-wide emergency gate from GET /config/kill-switches. */
export interface EmergencyGate {
    active: true
    mode: EmergencyGateMode
    platforms?: EmergencyGatePlatform[]
    title: string
    body: string
    ctaLabel?: string
    ctaUrl?: string
}

export type PaymentProvider = 'MANTECA'

// Manteca first-party bank/kyc rails currently exist only in Argentina (ARS) and Brazil (BRL).
export type MantecaCurrency = 'ARS' | 'BRL'

/** Incident switches, served by the API at GET /config/kill-switches. */
export interface KillSwitches {
    /** Sends every app page except /, /maintenance and /support to /maintenance. */
    enableFullMaintenance: boolean
    /** Shows the maintenance banner, scoped by maintenanceBannerPaths. Never on /home. */
    enableMaintenanceBanner: boolean
    /** Path prefixes the banner shows on ('/add-money' covers '/add-money/brazil'). Empty = every page. */
    maintenanceBannerPaths: string[]
    /** Blocks QR payments for these providers; other providers keep working. */
    disabledPaymentProviders: PaymentProvider[]
    /** Manteca add-money and withdraw currencies still down. QR payments are not affected. */
    disabledMantecaCurrencies: MantecaCurrency[]
    /** Locks withdrawals to USDC on Arbitrum, on every platform. */
    disableXchainWithdraw: boolean
    /** Locks claims and request payments to USDC on Arbitrum. */
    disableXchainSend: boolean
    /** Warn-only "Maintenance" tag on the Pix option in /add-money/brazil. */
    pixBrazilOnrampMaintenance: boolean
    /** Identity verification is down: every KYC entry point shows "temporarily down" instead of its CTA. */
    kycVerificationDown: boolean
    /** Attention asks that never show (AskId values, or '*' for all of them); an open one closes. */
    disabledAttentionAsks: string[]
    /**
     * Turns on the referral v3 money offer ("$10 back") on every friend-facing surface. Off by default.
     * Read it only through useReferralOfferLive: this value may be a saved one from an earlier session,
     * and the offer must show only after this session's own answer.
     */
    referralV3OfferLive: boolean
}
