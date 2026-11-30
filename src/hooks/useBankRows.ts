'use client'

import { useAuth } from '@/context/authContext'
import {
    accountEntry,
    entryChip,
    isLocalResidenceRefusal,
    statusWord,
    UNKNOWN_REPORT,
    type StatusWord,
} from '@/features/kyc-features/report'
import { findPixRoute, pixDepositOffered, pixResidencePaused, withPixRoute } from '@/features/pix/pixRoute.utils'
import { useCapabilities } from '@/hooks/useCapabilities'
import { residenceAddressEntry } from '@/features/kyc-features/residenceAddressEntry'
import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { readDeclaredResidence, readSecondResidence, storeSecondResidence } from '@/utils/declared-residence.storage'
import { useHydrationSnapshot } from '@/utils/native-platform'
import { isBridgeSupportedCountry } from '@/utils/regions.utils'
import {
    buildBankRows,
    type BankRegionChip,
    type BankRowKey,
    type BankRowsInput,
    type UnlockChip,
    type UnlockRow,
} from '@/utils/unlock-payments.utils'
import { useCallback, useEffect, useMemo } from 'react'

const isEuropeIso2 = (iso2: string | null): boolean =>
    !!iso2 && iso2 !== 'US' && iso2 !== 'MX' && isBridgeSupportedCountry(iso2)

/** The account behind each bank row, as the feature report names it. */
const ROW_ACCOUNTS: Readonly<Record<BankRowKey, { feature: 'bank' | 'local'; currency: string }>> = {
    brl: { feature: 'local', currency: 'BRL' },
    ars: { feature: 'local', currency: 'ARS' },
    usd: { feature: 'bank', currency: 'USD' },
    mxn: { feature: 'bank', currency: 'MXN' },
    sepa: { feature: 'bank', currency: 'EUR' },
}

/** The banking residence rule's reasons (api kyc/paperwork/rules.ts); any other is the provider's own refusal. */
const RESIDENCE_BANK_REASONS: ReadonlySet<string> = new Set(['residence_bank_restricted', 'uk_resident_blocked'])

/** Which sentence explains a closed row: the residence's rule, the account's own, the country's, or the refusal's. */
function closedBecause(reason: string | undefined): NonNullable<UnlockRow['unavailableBecause']> {
    if (reason === 'account_unavailable_in_residence') return 'account-residence'
    if (isLocalResidenceRefusal(reason)) return 'residence'
    // a provider's refusal read as the residence rule, whatever the cause (TASK-24969)
    if (reason && !RESIDENCE_BANK_REASONS.has(reason)) return 'refused'
    return 'restricted-country'
}

/**
 * The feature report the account screens read: the API's, with the BRL account read from the Pix
 * deposit route where the API sends one (`withPixRoute`), so a resident of Brazil, whose local
 * feature is refused, sees the Pix the route serves.
 */
function useAccountsReport(): FeatureReport {
    const { capabilities } = useCapabilities()
    return useMemo(
        () => withPixRoute(capabilities.features ?? UNKNOWN_REPORT, capabilities.routes),
        [capabilities.features, capabilities.routes]
    )
}

/** The report entry behind one bank row: its currency's account. */
export function useBankEntryFor(): (key: BankRowKey) => FeatureReportEntry {
    const report = useAccountsReport()
    return useCallback(
        (key: BankRowKey) => accountEntry(report, ROW_ACCOUNTS[key].feature, ROW_ACCOUNTS[key].currency),
        [report]
    )
}

/**
 * The chip for one currency's bank row: the API's answer for that account
 * (`capabilities.features`), so the row, the flow behind it and every other
 * screen say the same thing about it.
 */
export function useBankChipFor(): (key: BankRowKey) => UnlockChip {
    const entryFor = useBankEntryFor()
    return useCallback((key: BankRowKey) => entryChip(entryFor(key)), [entryFor])
}

/**
 * The bank rows both money screens list — Add money and Accounts and payments
 * — with the residence they were read against.
 *
 * One hook, so the two screens can never give one currency two statuses.
 */
export function useBankRows() {
    const { user } = useAuth()
    const { nextActions, capabilities } = useCapabilities()
    const entryFor = useBankEntryFor()
    // The BRL row reads the Pix deposit route. It leaves the bank lists where Pix leads Home's Add money
    // drawer (`pixDepositOffered`, a route on Avenia), so Pix is not offered twice (Aleks, 2026-11-12),
    // and under the Brazil pause. A Manteca route keeps the row as it was before the drawer row: on
    // Add money its tap opens the Pix page (Aleks, 2026-11-14). A refused route keeps the row, closed
    // for the route's own reason, never a residence rule, so the refusal has a place; without a route
    // the row keeps the report's rule.
    const pixRoute = findPixRoute(capabilities.routes, 'deposit')
    const brlAddressStep = residenceAddressEntry(entryFor('brl'), nextActions)
    const brlLeaves = !brlAddressStep && (pixDepositOffered(pixRoute) || pixResidencePaused(pixRoute))
    const pixRouteRefused = pixRoute?.state === 'refused'
    // `withPixRoute` reads a paused route as an entry not answered yet, which has no word: the row says Paused
    const pixRoutePaused = pixRoute?.state === 'paused'

    // Server copy first; the localStorage mirror of the signup answer covers
    // reloads before /users/me returns it (or an API without the fields yet).
    const residence = user?.residence ?? null
    const userId = user?.user?.userId
    const localDeclared = useHydrationSnapshot(
        () => readDeclaredResidence(userId),
        () => null
    )
    const localSecond = useHydrationSnapshot(
        () => readSecondResidence(userId),
        () => null
    )
    // `declaredSecond` is authoritative when the server sends it AT ALL: `null`
    // means "no second residence", which `??` would wrongly treat like the
    // pre-deploy absent field and revive a stale device mirror. Only `undefined`
    // — an API that predates the field — falls back.
    const serverSecond = residence?.secondaryDeclaredCountry
    const secondResidenceIso2 = serverSecond === undefined ? localSecond : serverSecond
    // Re-sync the mirror to the server's answer, including clearing it: it is
    // read elsewhere (useResidenceRestrictions), so leaving a disowned country
    // there would keep shaping availability.
    useEffect(() => {
        if (userId && serverSecond !== undefined) storeSecondResidence(userId, serverSecond)
    }, [userId, serverSecond])

    // Once /users/me carries the residence, the server's answer stands, "none" included.
    const residenceIso2 = residence
        ? (residence.verified?.country ?? residence.declared?.country ?? null)
        : (localDeclared ?? null)

    const input: BankRowsInput = useMemo(() => {
        const keys = Object.keys(ROW_ACCOUNTS) as BankRowKey[]
        const entries = keys.map((key) => [key, entryFor(key)] as const)
        return {
            bankChips: Object.fromEntries(entries.map(([key, entry]) => [key, entryChip(entry)])) as Record<
                BankRowKey,
                BankRegionChip
            >,
            bankWords: Object.fromEntries(
                entries.map(([key, entry]): [BankRowKey, StatusWord | null] => [
                    key,
                    key === 'brl' && pixRoutePaused && entry.state === 'pending' ? 'paused' : statusWord(entry),
                ])
            ) as Record<BankRowKey, StatusWord | null>,
            closedBecause: Object.fromEntries(
                entries.map(([key, entry]) => [
                    key,
                    key === 'brl' && pixRouteRefused ? 'pix-route' : closedBecause(entry.reason),
                ])
            ),
            refusalReasons: Object.fromEntries(entries.map(([key, entry]) => [key, entry.reason])),
            residenceIso2,
            secondResidenceIso2,
            isEuropeResidence: isEuropeIso2(residenceIso2) || isEuropeIso2(secondResidenceIso2),
        }
    }, [entryFor, pixRouteRefused, pixRoutePaused, residenceIso2, secondResidenceIso2])
    const rows = useMemo(
        () => buildBankRows(input).filter((row) => row.labelKey !== 'brl' || !brlLeaves),
        [input, brlLeaves]
    )
    return { rows, input, residence, residenceIso2, secondResidenceIso2 }
}
