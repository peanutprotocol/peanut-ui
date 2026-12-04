/**
 * The bank rows Add money lists, one per currency, each with a status chip read
 * from the API's feature report.
 *
 * Pure: the caller reads each row's chip and passes it in, so this stays
 * unit-testable with plain values.
 */

import { DEPOSIT_RAILS, isClaimable } from '@/features/deposit-accounts/rails'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import type { Concept } from '@/components/0_Bruddle/conceptIcons'
import { VERIFICATION_ACCOUNTS_HREF } from '@/features/verification/verificationRoutes'
import type { StatusWord } from '@/features/kyc-features/report'

export type UnlockChip = 'active' | 'alwaysOn' | 'unlock' | 'processing' | 'attention' | 'notAvailable'

/** A bank row's chip, from its account's feature report entry. */
export type BankRegionChip = Exclude<UnlockChip, 'alwaysOn'>

/** The bank corridors, one per currency (2026-09-21); exact, so next-intl's typed t() accepts the derived keys. */
export type BankRowKey = 'brl' | 'ars' | 'usd' | 'mxn' | 'sepa'
type BankRowGroup = 'southAmerica' | 'northAmerica' | 'europe'

export interface UnlockRow {
    id: string
    /** i18n key under profile.unlockPayments.rows */
    labelKey: BankRowKey
    /** the product concept the row leads with; CONCEPT_ICONS holds its icon and color */
    concept: Extract<Concept, 'bank'>
    chip: UnlockChip
    /** the row's pill: its account's status word (`statusWord`); the chip decides only the tap */
    word: StatusWord | null
    /** region path the tap routes into (existing region modal machinery); absent = not tappable */
    regionPath?: 'europe' | 'north-america' | 'latam'
    /** the card row, and a BRL row that sends to a Pix key: navigate instead of opening a region modal */
    href?: string
    /** the bank account row: the currencies it can hold, named under the title */
    currencies?: readonly string[]
    /**
     * Which limits apply once the row is active: Manteca per-currency
     * allowances (BRL/ARS) and/or the shared Bridge per-transaction cap.
     */
    limitRefs?: readonly ('BRL' | 'ARS' | 'bridge')[]
    /**
     * Currency-first accounts list (2026-09-18): the flag that replaces the
     * concept bubble as this row's leading glyph. One per row, and
     * since 2026-09-21 one country per row, so it is simply that country's.
     * Absent on `p2p`/`card`, which keep their icons in the "Peanut" group.
     */
    flag?: string
    /** bank rows: the ISO code the accounts page shows as the row title (2026-09-24) */
    currency?: string
    /** bank rows: the deposit corridor the row adds money through */
    corridor?: DepositCorridor
    /**
     * why a `notAvailable` bank row is closed: the residence country, the
     * rail's own country rule, the provider not offering this one account
     * in the user's residence (the paperwork engine), or the BRL row's Pix
     * route refused for its own reason (`pix-route`: an outage, the rollout,
     * a pause), which the drawer words as the Pix pages do, or the provider's
     * own refusal (`refused`), which the drawer words by `refusalReason`
     */
    unavailableBecause?: 'restricted-country' | 'residence' | 'account-residence' | 'pix-route' | 'refused'
    /** the report's reason for a `refused` row */
    refusalReason?: string
}

/** What the bank rows are derived from: the per-currency chips and the residence they are listed for. */
export interface BankRowsInput {
    /** Per currency, the API's answer for that account (`capabilities.features`). */
    bankChips: Record<BankRowKey, BankRegionChip>
    /** Per currency, the word on the row's pill, from the same entry. */
    bankWords: Record<BankRowKey, StatusWord | null>
    /** Per currency, which sentence explains a `notAvailable` row. */
    closedBecause: Partial<Record<BankRowKey, NonNullable<UnlockRow['unavailableBecause']>>>
    /** Per currency, the report's refusal reason, for a `refused` row's drawer. */
    refusalReasons?: Partial<Record<BankRowKey, string>>
    /** ISO-2 residence (verified preferred, else declared) for the "Your region" order */
    residenceIso2: string | null
    /** second declared residence (device mirror), so both regions sort first */
    secondResidenceIso2?: string | null
    /** whether the residence country is served by Bridge's Europe coverage */
    isEuropeResidence: boolean
}

/**
 * The bank corridors, in catalog order within their group.
 *
 * One row per CURRENCY (ruled 2026-09-21, hugo — "prob makes sense to split
 * usa and Mexico"). The merged rows claimed one status for two currencies: a
 * user with a working US rail and no Mexican one read "Available" on a row
 * that named both. `country` is the rail jurisdiction the view scopes each
 * chip to; `regionPath` is the unlock intent behind the tap, which stays
 * shared — Brazil and Argentina open on one Manteca verification, the US and
 * Mexico on one Bridge verification.
 */
const BANK_ROWS: readonly {
    key: BankRowKey
    group: BankRowGroup
    country: string
    regionPath: NonNullable<UnlockRow['regionPath']>
    limitRefs: NonNullable<UnlockRow['limitRefs']>
    /**
     * The deposit corridor the row adds money through. It carries the
     * residence rule where there is one: the Argentine account opens to a
     * legal resident alone, and the Brazilian one needs a CPF, pre-checked
     * through a Brazilian residence (`residenceGate`, client-side). Those rows
     * are not an offer to anyone else. The row's currency and flag are the
     * corridor's own (`DEPOSIT_RAILS`).
     */
    corridor: DepositCorridor
}[] = [
    {
        key: 'brl',
        group: 'southAmerica',
        country: 'BR',
        regionPath: 'latam',
        limitRefs: ['BRL'],
        corridor: 'PIX_BR',
    },
    {
        key: 'ars',
        group: 'southAmerica',
        country: 'AR',
        regionPath: 'latam',
        limitRefs: ['ARS'],
        corridor: 'BANK_TRANSFER_AR',
    },
    {
        key: 'usd',
        group: 'northAmerica',
        country: 'US',
        regionPath: 'north-america',
        limitRefs: ['bridge'],
        corridor: 'ACH_US',
    },
    {
        key: 'mxn',
        group: 'northAmerica',
        country: 'MX',
        regionPath: 'north-america',
        limitRefs: ['bridge'],
        corridor: 'SPEI_MX',
    },
    {
        key: 'sepa',
        group: 'europe',
        country: 'EU',
        regionPath: 'europe',
        limitRefs: ['bridge'],
        corridor: 'SEPA_EU',
    },
]

/**
 * The bank rows, one per currency, in the order both money screens list them:
 * the user's own region first, the rest in catalog order.
 *
 * One row per currency, not per unlock (ruled 2026-09-21, hugo). Brazil and
 * Argentina still share one Manteca verification and the US and Mexico one
 * Bridge verification, so sibling rows route into the same flow — but each
 * states the truth about its OWN currency, which a merged row could not.
 * Mexico sits with the US, not in South America: it rides Bridge, and LATAM
 * would claim it for Manteca.
 */
export function buildBankRows(input: BankRowsInput): UnlockRow[] {
    const {
        bankChips,
        bankWords,
        closedBecause,
        refusalReasons,
        residenceIso2,
        secondResidenceIso2,
        isEuropeResidence,
    } = input
    const residences = new Set([residenceIso2, secondResidenceIso2].filter(Boolean) as string[])
    const isOwnRegion: Record<(typeof BANK_ROWS)[number]['group'], boolean> = {
        southAmerica: residences.has('BR') || residences.has('AR'),
        northAmerica: residences.has('US') || residences.has('MX'),
        europe: isEuropeResidence,
    }

    const bankRow = (spec: (typeof BANK_ROWS)[number]): UnlockRow => {
        const chip = bankChips[spec.key]
        const why = closedBecause[spec.key] ?? 'restricted-country'
        return {
            id: `${spec.key}-bank`,
            labelKey: spec.key,
            concept: 'bank',
            chip,
            word: bankWords[spec.key],
            limitRefs: spec.limitRefs,
            flag: DEPOSIT_RAILS[spec.corridor].flagIso2,
            currency: DEPOSIT_RAILS[spec.corridor].currency,
            corridor: spec.corridor,
            ...(chip === 'notAvailable'
                ? { unavailableBecause: why, ...(why === 'refused' && { refusalReason: refusalReasons?.[spec.key] }) }
                : {}),
            // active and unavailable rows are facts, not actions
            ...(chip === 'active' || chip === 'notAvailable' ? {} : { regionPath: spec.regionPath }),
        }
    }

    // `sort` is stable, so each region keeps its catalog order
    return [...BANK_ROWS].sort((a, b) => Number(isOwnRegion[b.group]) - Number(isOwnRegion[a.group])).map(bankRow)
}

/** Where the one bank account row leads: the Accounts drawer, where the currency is picked. */
export const BANK_ACCOUNT_HREF = VERIFICATION_ACCOUNTS_HREF

/**
 * The bank rows that survive once a virtual account already covers the same
 * currency.
 *
 * A row goes only when nothing is lost with it: the account is ACTIVE and the
 * row's own chip is `active`. A revoked or provisioning account does not cover
 * the corridor, and a row with any other chip is the user's only way into the
 * fix or rejection modal for that rail.
 *
 * Scoped to rows whose corridor is itself a virtual-account product (EUR, USD,
 * MXN). Brazil/Argentina are deliberately left alone — their one-off Manteca
 * transfers are a distinct product from any virtual account in the same
 * currency, so both may legitimately show at once.
 *
 * Known gap (2026-09-21): a dropped row takes its details drawer with it, and
 * the account surface it defers to does not state the Bridge per-transfer
 * caps. Those caps are still stated where they bind, in the add money and
 * withdraw flows (`useLimitsValidation`).
 */
export function dedupeHeldBankRows(
    rows: readonly UnlockRow[],
    activeAccountCurrencies: ReadonlySet<string>
): UnlockRow[] {
    return rows.filter(
        (row) =>
            row.chip !== 'active' ||
            !row.corridor ||
            !isClaimable(DEPOSIT_RAILS[row.corridor]) ||
            !activeAccountCurrencies.has(DEPOSIT_RAILS[row.corridor].currency)
    )
}
