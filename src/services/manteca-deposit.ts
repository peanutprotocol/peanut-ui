import type { MantecaDepositResponseData } from '@/types/manteca.types'
import { isRecord } from '@/utils/is-record'

const isOptionalString = (value: unknown) => value === undefined || typeof value === 'string'

/**
 * A Manteca deposit order (POST /manteca/deposit, GET /manteca/deposit/open),
 * or null when it does not have that shape. `response.json()` is untyped:
 * without this check a 200 `{}` reached the deposit details screen and crashed
 * it on `details.depositAddress` (Release 171 chaos test).
 *
 * It checks the fields the deposit screens read and returns the order itself,
 * so its other fields still reach their readers. `depositAddress` and
 * `depositAlias` stay optional: a BRL order carries neither.
 */
export function parseMantecaDeposit(value: unknown): MantecaDepositResponseData | null {
    if (!isRecord(value) || typeof value.id !== 'string') return null
    const { details, stages } = value
    if (!isRecord(details) || !isOptionalString(details.depositAddress) || !isOptionalString(details.depositAlias))
        return null
    if (typeof details.price !== 'string' || typeof details.withdrawCostInAsset !== 'string') return null
    if (!isRecord(stages) || !isRecord(stages['1']) || !isRecord(stages['3'])) return null
    if (typeof stages['1'].asset !== 'string' || typeof stages['1'].thresholdAmount !== 'string') return null
    if (typeof stages['3'].amount !== 'string') return null
    return value as unknown as MantecaDepositResponseData
}
