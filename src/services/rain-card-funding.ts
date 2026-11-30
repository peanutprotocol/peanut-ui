import type { RainCardFunding, RainFundingManagementStatus } from './rain'
import { isRecord } from '@/utils/is-record'

// A Record, so a status the OpenAPI contract adds fails the build here until it is listed.
const KNOWN_STATUSES: Record<RainFundingManagementStatus, true> = {
    required: true,
    migration_required: true,
    pending: true,
    ready: true,
    temporarily_unavailable: true,
}

const TEXT_FIELDS = ['allowance', 'chainId', 'sessionKeyAddress', 'spenderAddress', 'tokenAddress', 'walletAddress']
const PERMISSION_TEXT_FIELDS = ['authorizationText', 'ceiling', 'termsVersion']

// `migration` and `stop` are absent from fixtures written before them; absent reads as null
const isMigration = (value: unknown) =>
    value == null ||
    (isRecord(value) &&
        typeof value.invalidateNonceFloor === 'number' &&
        Array.isArray(value.uninstall) &&
        value.uninstall.every(
            (entry) => isRecord(entry) && typeof entry.deinitData === 'string' && typeof entry.validationId === 'string'
        ))

const isStop = (value: unknown) =>
    value == null || (isRecord(value) && typeof value.cause === 'string' && typeof value.state === 'string')

function isManagement(value: unknown): boolean {
    if (!isRecord(value) || typeof value.status !== 'string' || !Object.hasOwn(KNOWN_STATUSES, value.status))
        return false
    if (value.reason !== null && typeof value.reason !== 'string') return false
    return isMigration(value.migration) && isStop(value.stop)
}

const isPermission = (value: unknown) =>
    isRecord(value) &&
    typeof value.scopeVersion === 'number' &&
    PERMISSION_TEXT_FIELDS.every((field) => typeof value[field] === 'string')

/**
 * The body of GET /rain/cards/funding, or null when it does not have that
 * shape.
 * `response.json()` is untyped: without this check a `{}` crashed the card
 * holder's screen on `management.status` (Release 171 chaos test).
 *
 * A status this build does not know is rejected, not guessed: the funding
 * state then reads as unknown, and an unknown state signs nothing.
 */
export function parseRainCardFunding(value: unknown): RainCardFunding | null {
    if (!isRecord(value) || !TEXT_FIELDS.every((field) => typeof value[field] === 'string')) return null
    if (!isManagement(value.management) || !isPermission(value.permission)) return null
    return value as unknown as RainCardFunding
}
