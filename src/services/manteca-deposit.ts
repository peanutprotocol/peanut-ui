import type { MantecaDepositResponseData } from '@/types/manteca.types'
import { apiErrorStatus } from '@/services/api-error'
import { narrow, optional, record, text, type Narrowed } from '@/utils/json-shape'
import { isNetworkLayerFailure } from '@/utils/network-triage'

// `depositAddress` and `depositAlias` stay optional: a BRL order carries neither.
const ORDER = record({
    id: text,
    details: record({
        depositAddress: optional(text),
        depositAlias: optional(text),
        price: text,
        withdrawCostInAsset: text,
    }),
    stages: record({
        '1': record({ asset: text, thresholdAmount: text }),
        '3': record({ amount: text }),
    }),
})

/**
 * A Manteca deposit order (POST /manteca/deposit, GET /manteca/deposit/open).
 * `response.json()` is untyped: without this check a 200 `{}` reached the
 * deposit details screen and crashed it on `details.depositAddress` (Release
 * 171 chaos test).
 */
export const parseMantecaDeposit = (value: unknown): Narrowed<MantecaDepositResponseData> => narrow(value, ORDER)

/**
 * POST /manteca/deposit answered 200 with a body that is not an order. The API may have opened
 * the order, so the caller looks it up before it offers another one: a new order cancels the open one.
 */
export class MantecaDepositOutcomeUnknownError extends Error {
    constructor() {
        super('The deposit order answer has the wrong shape; the order may exist.')
        this.name = 'MantecaDepositOutcomeUnknownError'
    }
}

/**
 * Whether a failed POST /manteca/deposit may still have opened the order: an unreadable 200, a
 * timeout, a transport failure (the request may have left), a body that is not JSON, or a 5xx. Only a
 * 4xx is a refusal the API made before it created anything.
 */
export function isDepositOutcomeUnknown(error: unknown): boolean {
    if (error instanceof MantecaDepositOutcomeUnknownError || error instanceof SyntaxError) return true
    if (
        error instanceof Error &&
        (error.name === 'ConnectionTimeoutError' || error.name === 'MutationResponseTimeoutError')
    )
        return true
    if (isNetworkLayerFailure(error)) return true
    const status = apiErrorStatus(error)
    return status !== undefined && status >= 500
}
