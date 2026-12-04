import type { AveniaLimits, UserLimitsResponse } from '@/interfaces/interfaces'
import type { CapabilityRoute, RailOperation } from '@/types/capabilities'
import type { ProviderId } from '@/types/provider.types'
import { brlOperationsServedBy, mantecaBrlLimitApplies } from './utils'

const ALL_OPERATIONS: RailOperation[] = ['deposit', 'withdraw', 'pay']

/** One limit of a provider, as the Limits box shows it. */
export type ProviderLimit =
    /** Avenia's monthly room, a row per operation it serves */
    | { kind: 'room'; currency: string; room: AveniaLimits; operations: RailOperation[] }
    /** Manteca's monthly limit: one amount left for every operation it serves for the user, together */
    | { kind: 'monthly'; currency: string; left: string; operations: RailOperation[] }

/** Manteca runs an entity per currency (`providerIdFor`); each has the limit of its own currency. */
const MANTECA_CURRENCY: Partial<Record<ProviderId, string>> = { 'manteca-ar': 'ARS', 'manteca-br': 'BRL' }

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
    const currency = MANTECA_CURRENCY[providerId]
    if (!currency) return []
    // a Pix route that names Avenia moves BRL there: Manteca's BRL limit then covers nothing
    if (currency === 'BRL' && !mantecaBrlLimitApplies(routes)) return []
    const limit = limits?.manteca?.find((entry) => entry.asset === currency)
    if (!limit) return []
    // BRL: the Pix operations whose route names Manteca (no route names Avenia: Manteca serves them all).
    // ARS has no route of its own: Manteca serves every ARS operation.
    const served = currency === 'BRL' ? brlOperationsServedBy(routes, 'manteca') : []
    const operations = served.length > 0 ? served : ALL_OPERATIONS
    return [{ kind: 'monthly', currency, left: limit.availableMonthlyLimit, operations }]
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
