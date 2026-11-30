import type { paths } from '@/types/api.generated'
import { isRecord } from '@/utils/is-record'

type DepositAccountsResponse = paths['/users/deposit-accounts']['get']['responses'][200]['content']['application/json']

/**
 * The body as this build reads it. `claimable` and `unavailable` are absent on
 * an API before them; `accountLimit` and `accountsHeld` (api#1638) are read as
 * optional counts by the caller, so an API without them changes nothing.
 */
export type DepositAccountsBody = Omit<
    DepositAccountsResponse,
    'claimable' | 'unavailable' | 'accountLimit' | 'accountsHeld'
> & {
    claimable?: DepositAccountsResponse['claimable'] | null
    unavailable?: DepositAccountsResponse['unavailable'] | null
    accountLimit?: unknown
    accountsHeld?: unknown
}

const hasText = (value: Record<string, unknown>, fields: readonly string[]) =>
    fields.every((field) => typeof value[field] === 'string')

const isAccount = (value: unknown) =>
    isRecord(value) &&
    hasText(value, ['id', 'railId', 'country', 'currency', 'status']) &&
    isRecord(value.matching) &&
    (value.instructions === undefined ||
        (isRecord(value.instructions) && Array.isArray(value.instructions.paymentRails)))

const isClaimable = (value: unknown) =>
    isRecord(value) && hasText(value, ['railId', 'country', 'currency', 'method']) && isRecord(value.matching)

const isUnavailable = (value: unknown) => isRecord(value) && hasText(value, ['railId', 'reason'])

const isOptionalListOf = (value: unknown, isEntry: (entry: unknown) => boolean) =>
    value == null || (Array.isArray(value) && value.every(isEntry))

/**
 * The body of GET /users/deposit-accounts, or null when it does not have that
 * shape. `response.json()` is untyped: without this check a list of the wrong
 * type crashed the add-money picker, the accounts screen and the card funding
 * drawer on `flatMap` and iteration (Release 171 chaos test).
 *
 * It checks the fields the account screens read and returns the body itself,
 * so an account's other fields still reach their readers.
 */
export function parseDepositAccounts(value: unknown): DepositAccountsBody | null {
    if (!isRecord(value) || !Array.isArray(value.depositAccounts) || !value.depositAccounts.every(isAccount))
        return null
    if (!isOptionalListOf(value.claimable, isClaimable) || !isOptionalListOf(value.unavailable, isUnavailable))
        return null
    return value as unknown as DepositAccountsBody
}
