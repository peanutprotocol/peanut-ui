import { API_ERROR_CODES, apiErrorFundOrigin, apiErrorStatus, wireErrorCode } from '@/services/api-error'

/**
 * One table for every `/manteca/qr-payment/init` refusal the screen reacts to.
 *
 * Previously the same rejection was described in three places that could drift:
 * a prose substring list for the retry gate, a separate wire-code list for the
 * KYC case, and a copy mapping keyed on neither. A code added to one and not
 * the others produced exactly the defects this file exists to prevent — a
 * deterministic refusal that still burned four POSTs, or actionable copy the
 * retry gate never let the user see.
 *
 * peanut-api-ts sends every one of these as a registry `code`
 * (`src/errors/error-codes.ts`). Older API builds put the same token in the
 * `error` field, which the service copies into `message` — so `qrInitCode`
 * reads the code first and falls back to an ALLOW-LISTED message match. The
 * fallback never guesses: only tokens already in this table are recognised.
 */
export const QR_INIT_CODE = {
    CAP: 'MANTECA_SOURCE_OVER_MONTHLY_CAP',
    FUND_ORIGIN: API_ERROR_CODES.MANTECA_FUND_ORIGIN_REQUIRED,
    MERCHANT_VOLUME: 'MANTECA_MERCHANT_VOLUME_NEAR_CAP',
    MERCHANT_REFUND: 'MANTECA_MERCHANT_RECENT_REFUND',
    NOT_PROVISIONED: 'MANTECA_USER_NOT_PROVISIONED',
    KYC: 'MANTECA_KYC_REQUIRED',
    SENDER_REJECTED: 'MANTECA_SENDER_REJECTED',
    PAYER_BLOCKED: API_ERROR_CODES.PAYER_BLOCKED,
    MERCHANT_BLOCKED: API_ERROR_CODES.MERCHANT_BLOCKED,
    PIX_RESIDENCE: API_ERROR_CODES.PIX_RESIDENCE_NOT_SUPPORTED,
    PIX_MIN_AMOUNT: 'PIX_MIN_AMOUNT',
    PIX_RECURRING: 'PIX_RECURRING_NOT_SUPPORTED',
    MISSING_AMOUNT: 'PAYMENT_DESTINATION_MISSING_AMOUNT',
    NOT_FOUND: API_ERROR_CODES.PAYMENT_DESTINATION_NOT_FOUND,
    EXPIRED: 'PAYMENT_DESTINATION_EXPIRED',
    DECODE: 'PAYMENT_DESTINATION_DECODING_ERROR',
    PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
    PROVIDER_MOVED: API_ERROR_CODES.PIX_PROVIDER_MOVED,
    IN_PROGRESS: 'QR_INIT_IN_PROGRESS',
    KEY_MISMATCH: 'QR_INIT_KEY_MISMATCH',
} as const

export type QrInitCode = (typeof QR_INIT_CODE)[keyof typeof QR_INIT_CODE]

const ALL_CODES: readonly QrInitCode[] = Object.values(QR_INIT_CODE)

/**
 * The KYC 400's prose, kept only as a legacy fallback: an API build that
 * predates the `code` field identifies it by this sentence alone.
 */
const LEGACY_KYC_MESSAGE = 'User KYC not approved'

/**
 * The one refusal with no wire code and no prospect of one: Fastify's AJV
 * rejects the request before any handler runs, so there is nothing to attach a
 * code to. Retrying re-sends the same headerless request, so it must still
 * fail fast.
 */
const MISSING_AUTH_MESSAGE = "required property 'authorization'"

/**
 * Deterministic refusals: the verdict cannot change between attempts inside one
 * scan, so the retry budget must not be spent on them. Each retry re-runs
 * `createQrPaymentLock` against Manteca.
 *
 * `amountRetryable` says whether a DIFFERENT AMOUNT can clear it — which is
 * only ever actionable where the user controls the amount. Verified against
 * peanut-api-ts `src/manteca/cap-check.ts`:
 *  - CAP compares `attempted <= available`, so a smaller amount can fit.
 *  - MERCHANT_VOLUME compares `rolling30dTotal + attempted >= LIMIT`, same.
 *  - MERCHANT_REFUND keys off refund age and count and never reads the amount.
 *  - KYC / NOT_PROVISIONED do not care what the user types.
 *  - PIX_MIN_AMOUNT fires when the payment is UNDER the rail floor.
 *  - FUND_ORIGIN depends on the refusal, not the code: see `amountCanClear`.
 */
const DETERMINISTIC: Partial<Record<QrInitCode, { amountRetryable: boolean }>> = {
    [QR_INIT_CODE.CAP]: { amountRetryable: true },
    [QR_INIT_CODE.FUND_ORIGIN]: { amountRetryable: false },
    [QR_INIT_CODE.MERCHANT_VOLUME]: { amountRetryable: true },
    [QR_INIT_CODE.MERCHANT_REFUND]: { amountRetryable: false },
    [QR_INIT_CODE.NOT_PROVISIONED]: { amountRetryable: false },
    [QR_INIT_CODE.KYC]: { amountRetryable: false },
    // The id on file is what the provider refuses; only support can change it.
    [QR_INIT_CODE.SENDER_REJECTED]: { amountRetryable: false },
    [QR_INIT_CODE.PAYER_BLOCKED]: { amountRetryable: false },
    [QR_INIT_CODE.MERCHANT_BLOCKED]: { amountRetryable: false },
    [QR_INIT_CODE.PIX_RESIDENCE]: { amountRetryable: false },
    [QR_INIT_CODE.PIX_MIN_AMOUNT]: { amountRetryable: true },
    [QR_INIT_CODE.PIX_RECURRING]: { amountRetryable: false },
    [QR_INIT_CODE.MISSING_AMOUNT]: { amountRetryable: false },
    [QR_INIT_CODE.NOT_FOUND]: { amountRetryable: false },
    [QR_INIT_CODE.EXPIRED]: { amountRetryable: false },
    [QR_INIT_CODE.DECODE]: { amountRetryable: false },
    /*
     * The backend refuses an idempotency key presented for a different request.
     * A client bug, not a transport blip: the same key with the same body would
     * be refused identically, so retrying only burns POSTs and dead-ends on the
     * generic error. This screen derives keys per (scan, amount), so reaching
     * it means the derivation broke.
     */
    [QR_INIT_CODE.KEY_MISMATCH]: { amountRetryable: false },
    // Manteca yields the user's Pix to another provider (409): the capabilities say where it went
    [QR_INIT_CODE.PROVIDER_MOVED]: { amountRetryable: false },
}

/*
 * The API answers every deterministic init refusal as a 400 or a 422: the
 * verdict cannot change without changing the input. A code this table has not
 * learned yet is still one of those, so the status alone stops the retries
 * (four POSTs, four price locks, and a "provider issues" message for a
 * per-user refusal); the table then only decides the copy.
 */
const DETERMINISTIC_STATUSES: ReadonlySet<number> = new Set([400, 422])

function isDeterministicRejectionStatus(error: unknown): boolean {
    const status = apiErrorStatus(error)
    return status !== undefined && DETERMINISTIC_STATUSES.has(status)
}

/**
 * Reads the wire discriminant off an init rejection.
 *
 * Wire code first; the allow-listed message match is the compatibility path for
 * API builds that only populate `error`. Returns undefined for anything not in
 * the table, so an unrelated third-party `.code` can never be mistaken for one
 * of ours.
 */
export function qrInitCode(error: unknown): QrInitCode | undefined {
    const wire = wireErrorCode(error)
    if (wire && (ALL_CODES as readonly string[]).includes(wire)) return wire as QrInitCode

    const message = error instanceof Error ? error.message : ''
    if (!message) return undefined
    if (message.includes(LEGACY_KYC_MESSAGE)) return QR_INIT_CODE.KYC
    return ALL_CODES.find((code) => new RegExp(`(^|[^A-Za-z0-9_])${code}($|[^A-Za-z0-9_])`).test(message))
}

/**
 * Single source of truth for the retry gate. A deterministic refusal stops
 * after one POST instead of four, so a capped scan leaves one price lock at
 * Manteca rather than four.
 */
export function isNonRetryableQrInitError(error: unknown): boolean {
    if (error instanceof Error && error.message.includes(MISSING_AUTH_MESSAGE)) return true
    const code = qrInitCode(error)
    if (code) return code in DETERMINISTIC
    return isDeterministicRejectionStatus(error)
}

/** Where the refusal was observed. The same code is not equally actionable in both. */
export type QrInitCallSite = 'scan' | 'amount-entry'

/**
 * Whether a different amount can clear the refusal. The API sends one fund-origin code for two verdicts
 * (peanut-api-ts `src/routes/manteca/qr-payment.errors.ts`): BLOCKED_UIF refuses this amount, and
 * USER_NEEDS_EXTRA_DOC (`allOperationsBlocked`) refuses every operation. A refusal that does not say
 * which is read as the second.
 */
function amountCanClear(code: QrInitCode, error: unknown): boolean {
    if (code === QR_INIT_CODE.FUND_ORIGIN) return apiErrorFundOrigin(error)?.allOperationsBlocked === false
    return !!DETERMINISTIC[code]?.amountRetryable
}

export type QrInitRejection = {
    code: QrInitCode
    /**
     * True only when the user can act on it FROM HERE. A cap refused at scan
     * time carries a merchant-encoded amount the user cannot change, so the
     * screen must neither promise a smaller amount nor leave Pay enabled.
     */
    amountRetryable: boolean
}

/**
 * Classifies a deterministic rejection, or null when the failure is not one.
 *
 * `amountRetryable` is deliberately a function of BOTH the code and the call
 * site. At scan time the amount belongs to the merchant's QR — an open-amount
 * QR returns a lock with an empty code and reaches the cap check only once the
 * user submits a number — so no amount-shaped advice applies there.
 */
export function classifyQrInitError(error: unknown, callSite: QrInitCallSite): QrInitRejection | null {
    const code = qrInitCode(error)
    if (!code) return null
    if (!DETERMINISTIC[code]) return null
    return { code, amountRetryable: callSite === 'amount-entry' && amountCanClear(code, error) }
}

/**
 * Everything the scan screen can be showing, derived from the query rather than
 * latched into state.
 *
 * A lock in hand is checked FIRST and unconditionally. That ordering is what
 * makes "recovered scan stuck behind a stale outage message" unrepresentable
 * instead of something each new branch has to remember to clear — the class of
 * defect that produced four separate rounds of fixes here.
 */
export type QrScanOutcome =
    | { kind: 'ready' }
    /** Disabled or not started — NOT the same as in flight. See `classifyScanOutcome`. */
    | { kind: 'idle' }
    | { kind: 'pending' }
    | { kind: 'retrying' }
    | { kind: 'awaiting-merchant-amount' }
    | { kind: 'failed'; reason: QrScanFailure }

/**
 * `offline` and `provider-issues` are transport verdicts, not backend codes;
 * `rejected` is a 4xx whose code this build has not learned.
 */
export type QrScanFailure = QrInitCode | 'offline' | 'auth-missing' | 'provider-issues' | 'rejected'

/**
 * Failures whose only way out is a person. The copy says "contact support",
 * so the screen must offer the support entry the generic init card omits.
 */
export const SUPPORT_ACTIONABLE_FAILURES: ReadonlySet<QrScanFailure> = new Set<QrScanFailure>([
    QR_INIT_CODE.SENDER_REJECTED,
    QR_INIT_CODE.PAYER_BLOCKED,
    QR_INIT_CODE.FUND_ORIGIN,
    'rejected',
])

export type QrScanInput = {
    hasLock: boolean
    /** Set only once the query SETTLES — this is what separates an outcome from a pending retry. */
    settledError: Error | null
    /** The FIRST failure, present while retries are still to come. */
    failureReason: Error | null
    fetchStatus: 'fetching' | 'paused' | 'idle'
}

export function classifyScanOutcome(input: QrScanInput): QrScanOutcome {
    // A lock outranks every failure that preceded it.
    if (input.hasLock) return { kind: 'ready' }

    const error = input.settledError ?? input.failureReason
    if (!error) {
        /*
         * `idle` and `pending` must stay distinct. The query is DISABLED for an
         * invalid or recurring QR, a KYC-blocked user, and provider
         * maintenance — idle, with no data and no error. Reporting that as
         * loading drives the app-wide LoadingStateContext, which outlives this
         * route and which the send/request handlers treat as a hard lock.
         */
        return input.fetchStatus === 'fetching' ? { kind: 'pending' } : { kind: 'idle' }
    }

    const code = qrInitCode(error)
    if (code === QR_INIT_CODE.MISSING_AMOUNT) return { kind: 'awaiting-merchant-amount' }
    if (code && code in DETERMINISTIC) return { kind: 'failed', reason: code }
    if (error.message.includes(MISSING_AUTH_MESSAGE)) return { kind: 'failed', reason: 'auth-missing' }

    // A 4xx with a code this build has not learned: still a refusal of THIS
    // request, never a provider outage. The retry gate stopped at one POST for
    // the same reason. A known code has already had its say above.
    if (!code && isDeterministicRejectionStatus(error)) return { kind: 'failed', reason: 'rejected' }

    /*
     * A PAUSED query is a positive signal that the DEVICE lost connectivity —
     * nothing else parks a query under react-query's default networkMode. No
     * fetch is in flight, so no AbortController fires and `settledError` is
     * never set: without this branch the scan would sit on the retry caption
     * with no outcome and no way out.
     */
    if (input.fetchStatus === 'paused') return { kind: 'failed', reason: 'offline' }

    /*
     * Retries still to come. Saying the rail is down here contradicts what the
     * query is still doing — a scan that recovers on attempt 2 would already
     * have told the user MercadoPago was broken.
     */
    if (!input.settledError) return { kind: 'retrying' }

    return { kind: 'failed', reason: 'provider-issues' }
}
