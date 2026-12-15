import { entryAction } from '@/features/kyc-features/report'
import type { NextAction, UserCapabilities } from '@/types/capabilities'
import { railJurisdictionForBank } from '@/utils/bridge.utils'

const JURISDICTION_TO_CURRENCY: Record<string, string> = {
    US: 'USD',
    EU: 'EUR',
    GB: 'GBP',
    MX: 'MXN',
    CO: 'COP',
}

const CURRENCY_TO_COUNTRY: Record<string, string> = {
    USD: 'US',
    EUR: 'EU',
    GBP: 'GB',
    MXN: 'MX',
    COP: 'CO',
}

/**
 * Resolves the exact `accept-tos` action key (e.g. `accept-tos` vs `accept-tos:sepa`)
 * for a Bridge terms step from the target currency/country and capability report.
 * Never conflates base terms and SEPA v2 when multiple accept-tos actions exist.
 */
export function resolveBridgeTosActionKey({
    capabilities,
    nextActions,
    currency,
    country,
}: {
    capabilities?: Pick<UserCapabilities, 'features' | 'nextActions'> | null
    nextActions?: readonly NextAction[] | null
    currency?: string | null
    country?: string | null
}): string | undefined {
    const actions = nextActions ?? capabilities?.nextActions ?? []
    const bank = capabilities?.features?.bank
    const jurisdiction = country ? railJurisdictionForBank(country) : undefined
    const resolvedCurrency =
        currency?.toUpperCase() ?? (jurisdiction ? JURISDICTION_TO_CURRENCY[jurisdiction] : undefined)

    if (resolvedCurrency && bank) {
        const entry = bank.accounts[resolvedCurrency]
        if (entry && entryAction(entry, actions)?.kind === 'accept-tos') return entry.action
    }
    if (bank && entryAction(bank, actions)?.kind === 'accept-tos') return bank.action

    const tosActions = actions.filter((action) => action.kind === 'accept-tos')
    if (tosActions.length === 1) return tosActions[0].key
    if (resolvedCurrency === 'EUR') {
        const sepa = tosActions.find((action) => action.key === 'accept-tos:sepa')
        if (sepa) return sepa.key
    }
    return undefined
}

/** Derives the Bridge country scope from an `accept-tos` task when present. */
export function bridgeTosCountryForAction(action: NextAction | null | undefined): string | undefined {
    if (!action) return undefined
    if (action.key === 'accept-tos:sepa') return 'EU'
    if (action.currency) return CURRENCY_TO_COUNTRY[action.currency.toUpperCase()]
    return undefined
}
