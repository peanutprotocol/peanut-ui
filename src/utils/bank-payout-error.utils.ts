import { API_ERROR_CODES, ApiError } from '@/services/api-error'

const PAYOUT_REFUSAL_CODES: readonly string[] = [
    API_ERROR_CODES.BANK_ACCOUNT_NOT_USABLE,
    API_ERROR_CODES.BANK_PAYOUT_AMOUNT_REFUSED,
    API_ERROR_CODES.BANK_PAYOUT_ACCOUNT_REFUSED,
    API_ERROR_CODES.BANK_PAYOUT_REFUSED,
]

/**
 * A failed bank payout create that has our own translated copy: a refusal with
 * a wire code, or an outage. Undefined for the rest, whose message the API writes.
 */
export function bankPayoutCreateError(failure: {
    error?: string
    code?: string
    status?: number
}): ApiError | undefined {
    const { error = '', code, status } = failure
    if (code && PAYOUT_REFUSAL_CODES.includes(code)) return new ApiError(error, { status: status ?? 422, code })
    return status !== undefined && status >= 500 ? new ApiError(error, { status }) : undefined
}
