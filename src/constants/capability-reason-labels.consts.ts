/**
 * Registry of `CapabilityReason.code` values the backend resolver emits
 * (peanut-api-ts `src/kyc/capabilities/resolver.ts` + `rail-state.ts` +
 * `level-registry.ts` RequirementCode). This module stays copy-free — the
 * user-facing line per code lives in the `identity.reasons` catalog namespace
 * and is resolved at the render site (same pattern as sumsub-reject-labels).
 *
 * Unlike rejectLabelCode there is NO fallback key: an unknown code returns
 * `undefined` and the call site renders the backend's `userMessage` prose —
 * the BE ships vetted, display-ready copy for every reason, so unknown codes
 * degrade to (English) prose rather than a generic line that could be wrong.
 */

export const REASON_CODE_KEYS = {
    // RequirementCode family (fixable RFIs)
    tax_identification_number: 'reasons.tax_identification_number',
    address_of_residence: 'reasons.address_of_residence',
    proof_of_address: 'reasons.proof_of_address',
    source_of_funds: 'reasons.source_of_funds',
    proof_of_source_of_funds: 'reasons.proof_of_source_of_funds',
    birth_details: 'reasons.birth_details',
    eea_uplift: 'reasons.eea_uplift',
    eea_uplift_with_tin: 'reasons.eea_uplift_with_tin',
    eea_tin_reupload: 'reasons.eea_tin_reupload',
    pep_documentation: 'reasons.pep_documentation',
    fep_documentation: 'reasons.fep_documentation',
    // pipeline / provider states
    email_required: 'reasons.email_required',
    submission_failed: 'reasons.submission_failed',
    proof_of_address_review: 'reasons.proof_of_address_review',
    proof_of_address_received: 'reasons.proof_of_address_received',
    identity_verification_required: 'reasons.identity_verification_required',
    // a provider asks for a new ID; the restart-identity action collects it
    id_expired: 'reasons.id_expired',
    id_verification_failed: 'reasons.id_verification_failed',
    card_id_not_accepted: 'reasons.card_id_not_accepted',
    // Bridge took the ID photo for a picture of a screen or a copy (without its "final" wording): the user takes a new photo of the physical ID
    bridge_id_photo_replica: 'reasons.bridge_id_photo_replica',
    // Bridge refused the ID type for bank accounts (e.g. CN national ID or residence permit): the user verifies again with a passport
    bridge_id_type_unsupported: 'reasons.bridge_id_type_unsupported',
    identity_verification_review: 'reasons.identity_verification_review',
    identity_verification_received: 'reasons.identity_verification_received',
    bridge_tos_required: 'reasons.bridge_tos_required',
    bridge_tos_v2_required: 'reasons.bridge_tos_v2_required',
    bridge_processing: 'reasons.bridge_processing',
    // rejections
    // document_rejected is deliberately NOT mapped: the backend only emits it
    // with the self-heal classifier's fixable-specific prose ("Your ID photo
    // was blurry. Please upload a clearer photo.") — a generic catalog line
    // would mask the instruction. It renders the BE prose until the
    // classifier's stable `action` code reaches the wire (api-ts follow-up,
    // #1249 pattern). An ID the provider asks for again is not this code: it
    // arrives as id_expired / id_verification_failed with a restart action.
    verification_blocked: 'reasons.verification_blocked',
    invalid_bank_postal_code: 'reasons.invalid_bank_postal_code',
    terminal_rejection: 'reasons.terminal_rejection',
    bridge_terminal_rejection: 'reasons.bridge_terminal_rejection',
    duplicate_customer_detected: 'reasons.duplicate_customer_detected',
    // this account's email belongs to another Peanut account; only support can move or merge them
    duplicate_account: 'reasons.duplicate_account',
    // an identity imported from Bridge that Peanut never reviewed and Bridge has rejected; support collects the new ID
    imported_identity_rejected: 'reasons.imported_identity_rejected',
    // Rain card rejections
    region_block: 'reasons.region_block',
    compliance_block: 'reasons.compliance_block',
    card_rejected: 'reasons.card_rejected',
    'verified-name-missing': 'reasons.verified-name-missing',
    card_needs_review: 'reasons.card_needs_review',
    additional_information: 'reasons.additional_information',
    tos_not_accepted: 'reasons.tos_not_accepted',
    // identity (Sumsub) terminal causes — sibling of the rail codes above, but
    // sourced from `user.identityVerification.reason` rather than a rail.
    identity_region_restricted: 'reasons.identity_region_restricted',
    // An approval with no identity document on file. No resolver reason
    // carries it: deriveProviderRejection takes it from the top-level
    // restart action's purpose, so the restart copy can tell this cause apart.
    identity_document_missing: 'reasons.identity_document_missing',
    // restrictions
    manteca_us_nationality: 'reasons.manteca_us_nationality',
    country_not_supported: 'reasons.country_not_supported',
    // A Manteca first-party rail whose submission found no CUIT/CPF. Reachable
    // today only in Argentina, i.e. an es-419 audience — without this entry the
    // one population that can see it gets the backend's English userMessage.
    manteca_action_incomplete: 'reasons.manteca_action_incomplete',
    manteca_action_expired: 'reasons.manteca_action_expired',
    manteca_action_correction_required: 'reasons.manteca_action_correction_required',
    tax_id_unresolved: 'reasons.tax_id_unresolved',
    // The residence gate parked a Bridge rail because we hold no usable address
    // for the user. Self-serve: the paired action opens the address RFI. Without
    // this entry the copy ships in English to every locale.
    residence_unresolved: 'reasons.residence_unresolved',
    bridge_answers_rejected: 'reasons.bridge_answers_rejected',
    // A provider the send gate holds until the add-later questions get an answer (the `questions` action).
    questions_missing: 'reasons.questions_missing',
    // A rail parked for a requirement the approved identity never collected; `supplement:<provider>` collects it.
    // The copy names the bank proof of address: the only supplement the API can collect (Bridge's).
    requirements_missing: 'reasons.requirements_missing',
    requirements_in_review: 'reasons.requirements_in_review',
    // Parked for a need the approved identity cannot meet: another document (restart-identity) or one only support can collect.
    identity_document_insufficient: 'reasons.identity_document_insufficient',
    document_country_unsupported: 'reasons.document_country_unsupported',
    // The card is closed for this passport: nothing to do, and no other ID is asked for.
    document_country_closed: 'reasons.document_country_closed',
    requirements_uncollectable: 'reasons.requirements_uncollectable',
    uk_resident_blocked: 'reasons.uk_resident_blocked',
    // Any other residence the bank rails are closed to (api#1738). Country-
    // neutral on purpose: the UK line names UK regulation, which is false for
    // a Japanese or Sudanese resident.
    residence_bank_restricted: 'reasons.residence_bank_restricted',
    // Bridge refused one account type in the user's region (its per-endorsement
    // `endorsement_not_available_in_customers_region`): the line names that
    // account only. A screen that knows the currency names it
    // (`depositAccounts.list.regionUnavailableBody`, TASK-24969).
    bridge_region_unavailable: 'reasons.bridge_region_unavailable',
} as const

export type KnownReasonCode = keyof typeof REASON_CODE_KEYS

export type ReasonCodeKey = (typeof REASON_CODE_KEYS)[KnownReasonCode]

/** Catalog key for a known reason code; undefined → render the BE prose. */
export const reasonCodeKey = (code: string | null | undefined): ReasonCodeKey | undefined =>
    code && code in REASON_CODE_KEYS ? REASON_CODE_KEYS[code as KnownReasonCode] : undefined

/**
 * The `depositAccounts` title a bank refusal gets for its reason, with or
 * without a currency; undefined keeps the screen's "We cannot open" title.
 * A duplicate customer can still use the other Peanut account, so the title
 * asks about that account (Aleks, 2026-11-16).
 */
export const refusalTitleKey = (code: string | null | undefined): 'gate.duplicateTitle' | undefined =>
    code === 'duplicate_customer_detected' ? 'gate.duplicateTitle' : undefined
