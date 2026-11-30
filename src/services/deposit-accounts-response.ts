import type { paths } from '@/types/api.generated'
import { anyRecord, list, narrow, nullable, optional, record, text, type Narrowed } from '@/utils/json-shape'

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

const BODY = record({
    depositAccounts: list(
        record({
            id: text,
            railId: text,
            country: text,
            currency: text,
            status: text,
            matching: anyRecord,
            instructions: optional(record({ paymentRails: list(text) })),
        })
    ),
    claimable: optional(
        nullable(list(record({ railId: text, country: text, currency: text, method: text, matching: anyRecord })))
    ),
    unavailable: optional(nullable(list(record({ railId: text, reason: text })))),
})

/**
 * The body of GET /users/deposit-accounts. `response.json()` is untyped:
 * without this check a list of the wrong type crashed the add-money picker,
 * the accounts screen and the card funding drawer on `flatMap` and iteration
 * (Release 171 chaos test).
 */
export const parseDepositAccounts = (value: unknown): Narrowed<DepositAccountsBody> => narrow(value, BODY)
