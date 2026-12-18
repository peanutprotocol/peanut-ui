import type { AveniaLimits, UserLimitsResponse } from '@/interfaces/interfaces'
import type { MantecaLimitIncreaseGeo } from '@/services/manteca-limit-increase'
import type { CapabilityRoute, RailOperation } from '@/types/capabilities'
import type { ProviderId } from '@/types/provider.types'
import type { LimitValidationResult } from './hooks/useLimitsValidation'
import { brlOperationsServedBy, findMantecaLimitForCurrency, mantecaBrlLimitApplies, type LimitCurrency } from './utils'

const ALL_OPERATIONS: RailOperation[] = ['deposit', 'withdraw', 'pay']

/** One limit of a provider, as the Limits box shows it. */
export type ProviderLimit =
    /** Avenia's monthly room, a row per operation it serves */
    | { kind: 'room'; currency: string; room: AveniaLimits; operations: RailOperation[] }
    /** Manteca's monthly + yearly allowance for every operation it serves for the user, together */
    | {
          kind: 'manteca'
          currency: string
          geo: MantecaLimitIncreaseGeo
          monthlyLeft: string
          monthlyLimit: string
          yearlyLeft: string
          yearlyLimit: string
          operations: RailOperation[]
      }

/** Manteca runs an entity per currency (`providerIdFor`); each maps to its geo + lookup currency. */
const MANTECA_ENTITY: Partial<Record<ProviderId, { currency: LimitCurrency; geo: MantecaLimitIncreaseGeo }>> = {
    'manteca-ar': { currency: 'ARS', geo: 'AR' },
    'manteca-br': { currency: 'BRL', geo: 'BR' },
}

/**
 * The limits `GET /users/limits` reads for one provider of the user. A provider the user holds no
 * account with, or whose read failed, has none. Bridge has none either: the API sends only Peanut's
 * per-transfer cap for it, no total.
 */
export function providerLimits(
    providerId: ProviderId,
    limits: UserLimitsResponse | null,
    routes: CapabilityRoute[] | undefined
): ProviderLimit[] {
    if (providerId === 'avenia-br') {
        const operations = brlOperationsServedBy(routes, 'avenia')
        const room = limits?.avenia
        return room && operations.length > 0 ? [{ kind: 'room', currency: room.currency, room, operations }] : []
    }
    const entity = MANTECA_ENTITY[providerId]
    if (!entity) return []
    // a Pix route that names Avenia moves BRL there: Manteca's BRL limit then covers nothing
    if (entity.currency === 'BRL' && !mantecaBrlLimitApplies(routes)) return []
    const limit = findMantecaLimitForCurrency(limits?.manteca, entity.currency)
    if (!limit) return []
    // BRL: the Pix operations whose route names Manteca (no route names Avenia: Manteca serves them all).
    // ARS has no route of its own: Manteca serves every ARS operation.
    const served = entity.currency === 'BRL' ? brlOperationsServedBy(routes, 'manteca') : []
    const operations = served.length > 0 ? served : ALL_OPERATIONS
    // Brazil Manteca EXCHANGE limits are returned in USDT; display as USD so USDT amounts are never labelled R$.
    const displayCurrency = limit.asset.toUpperCase() === 'USDT' ? 'USD' : entity.currency
    return [
        {
            kind: 'manteca',
            currency: displayCurrency,
            geo: entity.geo,
            monthlyLeft: limit.availableMonthlyLimit,
            monthlyLimit: limit.monthlyLimit,
            yearlyLeft: limit.availableYearlyLimit,
            yearlyLimit: limit.yearlyLimit,
            operations,
        },
    ]
}

/**
 * The limits of QR payments, as production's QR payments drawer shows them (`MethodLimits`, refs BRL then
 * ARS): Avenia's room and Manteca's BRL limit where it still applies, then Manteca's ARS limit. A residence
 * that blocks Pix payments keeps ARS alone.
 */
export function qrLimits(
    limits: UserLimitsResponse | null,
    routes: CapabilityRoute[] | undefined,
    pixBlocked: boolean
): ProviderLimit[] {
    const brl = pixBlocked
        ? []
        : [...providerLimits('avenia-br', limits, routes), ...providerLimits('manteca-br', limits, routes)]
    return [...brl, ...providerLimits('manteca-ar', limits, routes)]
}

/**
 * True when the active limit warning/block is a monthly or yearly cap (which Manteca's limit-increase
 * flow can raise), and false when it is Peanut's fixed per-transaction cap (e.g. $2,000 USD).
 */
export function isPeriodLimitConstraint(
    validation: Pick<LimitValidationResult, 'limitWindow' | 'daysUntilReset'>
): boolean {
    if (validation.limitWindow) return validation.limitWindow !== 'per-transaction'
    return validation.daysUntilReset !== null
}
