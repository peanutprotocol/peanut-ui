import type { MantecaDepositResponseData } from '@/types/manteca.types'
import { narrow, optional, record, text, type Narrowed } from '@/utils/json-shape'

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
