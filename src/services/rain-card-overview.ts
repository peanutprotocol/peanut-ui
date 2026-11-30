import type { RainCardOverview } from './rain'
import { isRecord } from '@/utils/is-record'

const isOptionalString = (value: unknown) => value === undefined || typeof value === 'string'
const isFiniteNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value)

const BALANCE_FIELDS = ['creditLimit', 'spendingPower', 'pendingCharges', 'postedCharges', 'balanceDue'] as const
const STATUS_TEXT_FIELDS = ['railStatus', 'applicationStatus', 'rainUserId', 'contractAddress', 'coordinatorAddress']
const CARD_TEXT_FIELDS = ['id', 'rainCardId', 'last4', 'status', 'network', 'issuedAt'] as const

function isCard(value: unknown): boolean {
    if (!isRecord(value)) return false
    if (!CARD_TEXT_FIELDS.every((field) => typeof value[field] === 'string')) return false
    if (!isFiniteNumber(value.expiryMonth) || !isFiniteNumber(value.expiryYear)) return false
    if (typeof value.hasWithdrawApproval !== 'boolean') return false
    return value.hasStoredWithdrawApproval === undefined || typeof value.hasStoredWithdrawApproval === 'boolean'
}

const isBalance = (value: unknown) =>
    value === null || (isRecord(value) && BALANCE_FIELDS.every((field) => isFiniteNumber(value[field])))

/**
 * The body of GET /rain/cards, or null when it does not have that shape.
 * `response.json()` is untyped: without this check a `{}` or a body without
 * `cards` crashed every card screen on `status.hasApplication` and
 * `cards.some` (Release 171 chaos test).
 *
 * It checks every field the card screens read and returns the body itself, so
 * a field this build does not list still reaches its reader. The optional
 * fields stay optional: an API before them leaves them out.
 */
export function parseRainCardOverview(value: unknown): RainCardOverview | null {
    if (!isRecord(value) || !isRecord(value.status) || typeof value.status.hasApplication !== 'boolean') return null
    const status = value.status
    if (!STATUS_TEXT_FIELDS.every((field) => isOptionalString(status[field]))) return null
    if (!isBalance(value.balance)) return null
    if (!Array.isArray(value.cards) || !value.cards.every(isCard)) return null
    if (value.balanceUnavailable !== undefined && typeof value.balanceUnavailable !== 'boolean') return null
    if (!isOptionalString(value.cardState)) return null
    if (value.pendingVerification !== undefined && !isRecord(value.pendingVerification)) return null
    if (value.verificationContext !== undefined && !isRecord(value.verificationContext)) return null
    return value as unknown as RainCardOverview
}
