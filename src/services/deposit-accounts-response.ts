import type { paths } from '@/types/api.generated'
import { bool, finite, list, narrow, nullable, optional, record, text, type Narrowed } from '@/utils/json-shape'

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

const MONEY = record({ amount: text, currency: text })
const PRICE = record({ priceUsd: finite, months: finite })

// absent on an API before rules; when present, every rule the rule lines read
const RULES = optional(
    record({
        min: optional(MONEY),
        max: optional(MONEY),
        monthlyLimit: optional(MONEY),
        ownAccount: record({ allowed: bool, max: optional(MONEY) }),
        reason: optional(text),
        thirdPartyBusiness: text,
        thirdPartyIndividual: record({
            policy: text,
            capBelow: optional(MONEY),
            volumeLimit: optional(MONEY),
            familySameSurnameExempt: optional(bool),
        }),
    })
)

const BODY = record({
    depositAccounts: list(
        record({
            id: text,
            railId: text,
            country: text,
            currency: text,
            status: text,
            matching: record({ sender: text, nameOnAccount: optional(text) }),
            instructions: optional(record({ accountHolderName: optional(text), paymentRails: list(text) })),
            paid: optional(record({ until: text, renewal: optional(PRICE) })),
            rules: RULES,
        })
    ),
    claimable: optional(
        nullable(
            list(
                record({
                    railId: text,
                    country: text,
                    currency: text,
                    method: text,
                    matching: record({ sender: text }),
                    rules: RULES,
                    requirements: optional(record({ issues: optional(list(text)) })),
                    paused: optional(record({ since: text, reason: text })),
                })
            )
        )
    ),
    unavailable: optional(nullable(list(record({ railId: text, reason: text })))),
    // absent while paid accounts are off
    extraAccounts: optional(
        record({
            offer: optional(record({ priceUsd: finite, months: finite, left: finite })),
            payments: list(record({ method: text, currency: text, status: text, amountUsd: finite, chargeId: text })),
        })
    ),
})

/**
 * The body of GET /users/deposit-accounts. `response.json()` is untyped:
 * without this check a list of the wrong type crashed the add-money picker,
 * the accounts screen and the card funding drawer on `flatMap` and iteration
 * (Release 171 chaos test).
 */
export const parseDepositAccounts = (value: unknown): Narrowed<DepositAccountsBody> => narrow(value, BODY)
