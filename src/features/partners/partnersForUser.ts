import { entryProviderId } from '@/features/kyc-features/reportFields'
import { isOffered, type KycFeature } from '@/features/kyc-features/report'
import type { CapabilityRoute, FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import type { ProviderId } from '@/types/provider.types'
import { bridgeProviderIdForResidence, pixProviderId } from '@/utils/provider.utils'

export interface PartnersForUser {
    /** the partners that serve this user's features, the residence's own local partner first */
    active: ProviderId[]
    /** every other partner, so the screen lists them all */
    others: ProviderId[]
}

/** The partner that serves a residence's local money: it leads the list for a resident. */
const LOCAL_HOME: Partial<Record<ProviderId, string>> = { 'manteca-ar': 'AR', 'avenia-br': 'BR' }

export const BRIDGE_IDS: readonly ProviderId[] = ['bridge-us', 'bridge-eea', 'bridge-row', 'bridge']

/**
 * The order of the list: the residence's local partner, then bank transfers, then the card, then the
 * rest (QR and Pix abroad), then Rhino, which serves everyone and holds no contract with the user.
 */
function rank(id: ProviderId, residenceIso2: string | null): number {
    if (residenceIso2 && LOCAL_HOME[id] === residenceIso2) return 0
    if (BRIDGE_IDS.includes(id)) return 1
    if (id === 'third-national') return 2
    if (id === 'rhino') return 4
    return 3
}

/**
 * Which partners serve this user, from the API's feature report and Pix routes (the same answers
 * every other screen reads), and which partners are left. A feature where the user lives does not
 * offer it names no partner. Without a report (older API, still loading) nothing is active and
 * every partner is listed. `residenceIso2` must be the verified residence: it picks Bridge's entity.
 */
export function partnersForUser(input: {
    report: FeatureReport | undefined
    routes: readonly CapabilityRoute[] | undefined
    residenceIso2: string | null | undefined
}): PartnersForUser {
    const residenceIso2 = input.residenceIso2?.toUpperCase() || null
    const active = new Set<ProviderId>()
    const { report } = input

    if (report) {
        const add = (entry: FeatureReportEntry | undefined, feature: KycFeature, currency?: string) => {
            if (!entry || !isOffered(entry) || entry.state === 'pending') return
            active.add(entryProviderId(entry, { feature, currency, residenceIso2 }))
        }
        add(report.qr, 'qr')
        for (const [currency, entry] of Object.entries(report.local?.accounts ?? {})) add(entry, 'local', currency)
        const bankAccounts = Object.entries(report.bank?.accounts ?? {})
        if (bankAccounts.length) for (const [currency, entry] of bankAccounts) add(entry, 'bank', currency)
        else add(report.bank, 'bank')
        add(report.card, 'card')
        for (const route of input.routes ?? []) {
            if (route.state === 'refused') continue
            const id = pixProviderId(route.provider)
            if (id) active.add(id)
        }
    }

    // Manteca's Brazilian entity is listed only where it serves the user (its record names no entity yet)
    const everyPartner: ProviderId[] = [
        'manteca-ar',
        'avenia-br',
        bridgeProviderIdForResidence(residenceIso2),
        'third-national',
        'rhino',
    ]
    const byRank = (a: ProviderId, b: ProviderId) => rank(a, residenceIso2) - rank(b, residenceIso2)
    const activeList = [...active].sort(byRank)
    const activeBridge = activeList.some((id) => BRIDGE_IDS.includes(id))
    const others = everyPartner
        .filter((id) => !active.has(id) && !(activeBridge && BRIDGE_IDS.includes(id)))
        .sort(byRank)
    return { active: activeList, others }
}
