import { ARS_ADD_MONEY_PATH } from '@/features/deposit-accounts/rails'
import { residenceAllows } from '@/features/deposit-accounts/residenceGate'
import { accountEntry, offeredStatusWord } from '@/features/kyc-features/report'
import { PIX_ADD_MONEY_PATH } from '@/features/pix/pix.routes'
import { findPixRoute } from '@/features/pix/pixRoute.utils'
import type { CapabilityRoute, FeatureReport } from '@/types/capabilities'
import { rewriteMethodPath } from '@/utils/native-routes'

export const CRYPTO_ADD_MONEY_PATH = '/add-money/crypto'

/** The one working add-money route offered when a rail is refused or under review. */
export type WorkingRouteKind = 'ars' | 'pix' | 'crypto'

export interface WorkingAddMoneyRoute {
    kind: WorkingRouteKind
    href: string
}

const withOptionalReturnTo = (path: string, returnTo: string | null | undefined): string => {
    if (!returnTo) return path
    const separator = path.includes('?') ? '&' : '?'
    return `${path}${separator}returnTo=${encodeURIComponent(returnTo)}`
}

/**
 * Picks one add-money route that works for this user right now (local rail if enabled and not the
 * blocked rail itself, else crypto deposit, which always works without ID or provider approval).
 *
 * Pure: reads only the API's feature report, deposit routes and verified/declared residences.
 */
export function workingAddMoneyRoute(input: {
    report: FeatureReport | undefined
    routes?: readonly CapabilityRoute[]
    residenceIso2s: readonly string[]
    /** Currency of the blocked rail itself, so a refused/in-review local rail never points to itself. */
    excludeCurrency?: string
    returnTo?: string | null
}): WorkingAddMoneyRoute {
    const { report, routes, residenceIso2s, excludeCurrency, returnTo } = input
    const upperExclude = excludeCurrency?.toUpperCase()

    if (
        upperExclude !== 'ARS' &&
        report &&
        residenceAllows('BANK_TRANSFER_AR', [...residenceIso2s]) &&
        offeredStatusWord(accountEntry(report, 'local', 'ARS')) === 'available'
    ) {
        return {
            kind: 'ars',
            href: withOptionalReturnTo(rewriteMethodPath(ARS_ADD_MONEY_PATH), returnTo),
        }
    }

    if (upperExclude !== 'BRL') {
        const pixRoute = findPixRoute(routes ? [...routes] : undefined, 'deposit')
        const pixEnabled = pixRoute
            ? pixRoute.state === 'ready'
            : !!report &&
              residenceAllows('PIX_BR', [...residenceIso2s]) &&
              offeredStatusWord(accountEntry(report, 'local', 'BRL')) === 'available'
        if (pixEnabled) {
            return {
                kind: 'pix',
                href: withOptionalReturnTo(PIX_ADD_MONEY_PATH, returnTo),
            }
        }
    }

    return {
        kind: 'crypto',
        href: withOptionalReturnTo(CRYPTO_ADD_MONEY_PATH, returnTo),
    }
}
