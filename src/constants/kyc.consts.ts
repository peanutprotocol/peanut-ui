/**
 * `identityVerification.reason.code` the backend stamps on a terminal rejection
 * caused by the document's jurisdiction (peanut-api-ts
 * `src/kyc/restricted-regions.ts`).
 *
 * The country list is NOT mirrored here — it lives in the Sumsub dashboard,
 * which is where it is enforced. The FE only learns that a regional rule fired,
 * and the copy says "your country" without naming it, so adding a country is a
 * Sumsub dashboard change with no deploy on either side.
 */
export const IDENTITY_REGION_RESTRICTED_CODE = 'identity_region_restricted'

/**
 * `purpose` of the top-level `restart-identity` action the backend sends for an
 * approval with no identity document on file (peanut-api-ts
 * `src/kyc/identity-document-missing.ts`, TASK-23227). The app also uses it as
 * the reason code that picks the copy for that cause.
 */
export const IDENTITY_DOCUMENT_MISSING_CODE = 'identity_document_missing'

/**
 * A provider asking for a new ID (peanut-api-ts `src/kyc/provider-id-request.ts`):
 * the `restart-identity` action's purpose and the rail's reason code. The fix
 * is the identity restart, never a raw document upload.
 */
export const PROVIDER_ID_REQUEST_REASONS = [
    'id_expired',
    // Bridge refused the ID type for bank accounts (e.g. CN national ID or residence permit): verify again with a passport.
    // Listed ahead of generic id_verification_failed so the passport instruction wins when a shared restart carries both.
    'bridge_id_type_unsupported',
    'id_verification_failed',
    // Bridge took the ID photo for a picture of a screen or a copy (no "final" wording): a new photo of the physical ID
    'bridge_id_photo_replica',
    'identity_verification_required',
    'card_id_not_accepted',
] as const
export type ProviderIdRequestReason = (typeof PROVIDER_ID_REQUEST_REASONS)[number]
export const isProviderIdRequestReason = (code: string | null | undefined): code is ProviderIdRequestReason =>
    (PROVIDER_ID_REQUEST_REASONS as readonly string[]).includes(code ?? '')

/** The "what to expect" screen in front of Bridge's hosted check (AdditionalVerificationView). */
export const ADDITIONAL_VERIFICATION_ROUTE = '/profile/accounts/additional'

/**
 * `purpose` of the `bridge-hosted` action for the selfie Bridge takes in its
 * hosted flow in place of the proof-of-address upload it asks for
 * (peanut-api-ts `BRIDGE_HOSTED_SELFIE_PURPOSE`, TASK-25642). No rail and no
 * feature report entry names it; the upload stays the step.
 */
export const BRIDGE_HOSTED_SELFIE_PURPOSE = 'bridge-hosted-selfie'

/**
 * The address step (api TASK-24662): a verified user with no residence
 * approval gives the address where they live, once. The action key, and the
 * `purpose` the API puts on it after Sumsub refused an answer.
 */
export const RESIDENCE_ADDRESS_ACTION_KEY = 'sumsub:address_of_residence'
export const RESIDENCE_ADDRESS_REJECTED_PURPOSE = 'residence_address_rejected'

/**
 * Reason code of a QR pool rail the backend paused because the identity
 * evidence behind the approval is gone (peanut-api-ts `QR_IDENTITY_MISSING`,
 * `SUMSUB_IDENTITY_MISSING` on the rail).
 */
export const QR_IDENTITY_MISSING_CODE = 'identity_missing'

/** The same pause, because the user started a new ID check that is not done (peanut-api-ts `identityMissingCause: 'restarted'`). */
export const QR_IDENTITY_RESTART_PENDING_CODE = 'identity_restart_pending'

/**
 * QR-pay KYC gate states. Relocated here from the (now capability-derived)
 * useQrKycGate hook so the qr-pay page keeps a stable import after that hook is
 * deleted. The gate is now computed inline on the page from useCapabilities().
 */
export enum QrKycState {
    LOADING = 'loading',
    PROCEED_TO_PAY = 'proceed_to_pay',
    REQUIRES_IDENTITY_VERIFICATION = 'requires_identity_verification',
    IDENTITY_VERIFICATION_IN_PROGRESS = 'identity_verification_in_progress',
    PROVIDER_REJECTION_FIXABLE = 'provider_rejection_fixable',
    PROVIDER_REJECTION_BLOCKED = 'provider_rejection_blocked',
    /**
     * Blocked Manteca rail with a `restart-identity` action — user uploaded a
     * non-AR/BR document on a Manteca-only flow. Self-fixable by verifying with
     * a different ID.
     */
    PROVIDER_RESTART_IDENTITY = 'provider_restart_identity',
    /**
     * Sumsub rejected the document's jurisdiction. Terminal for every rail,
     * pool included, so the surface must stop offering verification.
     */
    REGION_RESTRICTED = 'region_restricted',
}

/**
 * Past this, "less than a minute" is a lie. A rail pending for a day is one the
 * user walked away from before the provider's questionnaire (the awaiting-action
 * ghost, 189 users in prod on 2026-09-22) or one stuck in provider review.
 */
export const KYC_PROCESSING_STALE_AFTER_MS = 24 * 60 * 60 * 1000
