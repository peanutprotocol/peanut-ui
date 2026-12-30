'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { useCallback, useMemo } from 'react'
import { formatBankAmount } from '@/utils/currency'
import { claimErrorKey } from './claimErrors'
import { namedRails, type RailLabels } from './instructionRows'
import { depositRuleLines, senderLimitKey, type DepositRuleKey } from './ruleLines'
import type { DepositCorridor, DepositInstructions, DepositRowLabels, DepositRules, DepositSenderTerms } from './types'

/**
 * Catalog keys per corridor, written out rather than built by template so the
 * typed catalog checks them: a corridor added without its copy fails the
 * build instead of rendering a raw key.
 */
const RAIL_NAME_KEYS = {
    SEPA_EU: 'corridors.SEPA_EU.railName',
    FASTER_PAYMENTS_GB: 'corridors.FASTER_PAYMENTS_GB.railName',
    ACH_US: 'corridors.ACH_US.railName',
    SPEI_MX: 'corridors.SPEI_MX.railName',
    BANK_TRANSFER_CO: 'corridors.BANK_TRANSFER_CO.railName',
    PIX_BR: 'corridors.PIX_BR.railName',
    BANK_TRANSFER_AR: 'corridors.BANK_TRANSFER_AR.railName',
} as const satisfies Record<DepositCorridor, string>

const ARRIVAL_DETAIL_KEYS = {
    SEPA_EU: 'corridors.SEPA_EU.arrivalDetail',
    FASTER_PAYMENTS_GB: 'corridors.FASTER_PAYMENTS_GB.arrivalDetail',
    ACH_US: 'corridors.ACH_US.arrivalDetail',
    SPEI_MX: 'corridors.SPEI_MX.arrivalDetail',
    BANK_TRANSFER_CO: 'corridors.BANK_TRANSFER_CO.arrivalDetail',
    PIX_BR: 'corridors.PIX_BR.arrivalDetail',
    BANK_TRANSFER_AR: 'corridors.BANK_TRANSFER_AR.arrivalDetail',
} as const satisfies Record<DepositCorridor, string>

/**
 * The same timing as one short row for the claim step's benefit list. The
 * full sentence stays for the details toggle and the payer's bank-transfer
 * screen, where it sits among other sentences.
 */
const ARRIVAL_SHORT_KEYS = {
    SEPA_EU: 'corridors.SEPA_EU.arrivalShort',
    FASTER_PAYMENTS_GB: 'corridors.FASTER_PAYMENTS_GB.arrivalShort',
    ACH_US: 'corridors.ACH_US.arrivalShort',
    SPEI_MX: 'corridors.SPEI_MX.arrivalShort',
    BANK_TRANSFER_CO: 'corridors.BANK_TRANSFER_CO.arrivalShort',
    PIX_BR: 'corridors.PIX_BR.arrivalShort',
    BANK_TRANSFER_AR: 'corridors.BANK_TRANSFER_AR.arrivalShort',
} as const satisfies Record<DepositCorridor, string>

/** The same timing as the value of one row in "Limits and fees"; the full sentence is behind its (i). */
const ARRIVAL_ROW_KEYS = {
    SEPA_EU: 'corridors.SEPA_EU.arrivalRow',
    FASTER_PAYMENTS_GB: 'corridors.FASTER_PAYMENTS_GB.arrivalRow',
    ACH_US: 'corridors.ACH_US.arrivalRow',
    SPEI_MX: 'corridors.SPEI_MX.arrivalRow',
    BANK_TRANSFER_CO: 'corridors.BANK_TRANSFER_CO.arrivalRow',
    PIX_BR: 'corridors.PIX_BR.arrivalRow',
    BANK_TRANSFER_AR: 'corridors.BANK_TRANSFER_AR.arrivalRow',
} as const satisfies Record<DepositCorridor, string>

/**
 * Every payment rail a corridor can name, written out for the same reason as
 * the corridor keys above: a rail Bridge starts returning without its copy
 * fails the build instead of reaching a user as `transfer_ar`.
 */
const RAIL_LABEL_KEYS = [
    'ach_push',
    'fednow',
    'rtp',
    'wire',
    'sepa',
    'faster_payments',
    'spei',
    'pix',
    'bre_b',
    'transfer_ar',
] as const

/** one rule: the row the holder reads, and the explanation behind its (i) */
export interface ResolvedRuleLine {
    key: DepositRuleKey
    label: string
    value: string
    why: string
}

/**
 * Copy for the deposit-account screens, in one place.
 *
 * Row labels are needed by the cards AND by the share text, so they are
 * resolved once here rather than per screen: what a user reads and what they
 * paste to a payer can then never disagree.
 */
export function useDepositAccountCopy() {
    const t = useTranslations('depositAccounts')
    const format = useFormatter()

    const rowLabels: DepositRowLabels = useMemo(
        () => ({
            accountHolder: t('rows.accountHolder'),
            bank: t('rows.bank'),
            iban: t('rows.iban'),
            bic: t('rows.bic'),
            sortCode: t('rows.sortCode'),
            accountNumber: t('rows.accountNumber'),
            routingNumber: t('rows.routingNumber'),
            clabe: t('rows.clabe'),
            brCode: t('rows.brCode'),
            breBKey: t('rows.breBKey'),
            reference: t('rows.reference'),
            bankAddress: t('rows.bankAddress'),
            beneficiaryAddress: t('rows.beneficiaryAddress'),
            accepts: t('rows.accepts'),
        }),
        [t]
    )

    const railLabels: RailLabels = useMemo(() => {
        const labels = { fallback: t('rows.rails.fallback') } as RailLabels
        for (const key of RAIL_LABEL_KEYS) labels[key] = t(`rows.rails.${key}`)
        return labels
    }, [t])

    /**
     * The rules for one account: a `label` and `value` for the holder reading
     * their own screen, `why` for the (i) in the row. The shared text carries only
     * `senderLimit`, not the full rules (`buildShareText`).
     */
    const ruleLines = useCallback(
        (matching: DepositSenderTerms, rules: DepositRules | undefined, user: string): ResolvedRuleLine[] =>
            depositRuleLines(matching, rules, formatBankAmount).map(({ key, values }) => {
                // `user` is only read by the provider-held line; passing it to
                // every string is cheaper than a per-key values table.
                const all = { user, ...values }
                return {
                    key,
                    label: t(`rules.${key}.label`, all),
                    value: t(`rules.${key}.value`, all),
                    why: t(`rules.${key}.why`, all),
                }
            }),
        [t]
    )

    /**
     * Who may pay into this account, where the corridor limits it: `text` for
     * the holder, `payer` for whoever pays them. Undefined when anyone may.
     */
    const senderLimit = (matching: DepositSenderTerms): { text: string; payer: string } | undefined => {
        const key = senderLimitKey(matching)
        if (!key) return undefined
        return { text: t(`senderLimit.${key}.line`), payer: t(`senderLimit.${key}.payer`) }
    }

    /**
     * Why a claim failed, in the user's language. The backend answers in
     * English whatever the locale, so the code decides the sentence and the
     * backend's own message never reaches a screen.
     */
    const claimErrorBody = (code: string | undefined, status: number | undefined) =>
        t(`errors.${claimErrorKey(code, status)}`)

    const railName = (corridor: DepositCorridor) => t(RAIL_NAME_KEYS[corridor])
    const arrivalDetail = (corridor: DepositCorridor) => t(ARRIVAL_DETAIL_KEYS[corridor])
    const arrivalShort = (corridor: DepositCorridor) => t(ARRIVAL_SHORT_KEYS[corridor])

    /**
     * The "Arrives" row of one account, and what is behind its (i). A dollar
     * account names only the rails it takes: "1 to 3 business days" is wrong
     * for a wire, and a wire day is wrong for an account that takes only ACH.
     * FedNow and RTP get no sentence: product/networks.md confirms no time for
     * them. With neither ACH nor wire we know no time, so there is no row.
     */
    const accountArrival = (corridor: DepositCorridor, paymentRails: readonly string[]) => {
        if (corridor !== 'ACH_US') return { value: t(ARRIVAL_ROW_KEYS[corridor]), why: arrivalDetail(corridor) }
        const ach = paymentRails.includes('ach_push')
        const wire = paymentRails.includes('wire')
        if (!ach && !wire) return undefined
        const instant = paymentRails.includes('fednow') || paymentRails.includes('rtp')
        const row = !ach ? 'arrivalRowWire' : wire || instant ? 'arrivalRowFaster' : 'arrivalRow'
        return {
            value: t(`corridors.ACH_US.${row}`),
            why: [
                ach && t('corridors.ACH_US.arrivalByRail.ach'),
                wire && t('corridors.ACH_US.arrivalByRail.wire'),
                t('details.achPushOnly'),
            ]
                .filter(Boolean)
                .join(' '),
        }
    }

    /**
     * The rails ONE account takes, for the heading above its details. The
     * provider's own rails win over the corridor's name: a dollar account that
     * only takes ACH must not read "ACH or wire", or its holder asks a payer
     * for a wire that never arrives. The share text names the same rails, from
     * the same list. Before the details exist, the corridor's name stands in.
     */
    const accountRailName = (corridor: DepositCorridor, instructions: DepositInstructions | undefined) => {
        const rails = namedRails(instructions?.paymentRails ?? [], railLabels)
        if (rails.length === 0) return railName(corridor)
        return format.list(rails, { type: 'disjunction' })
    }

    return {
        t,
        rowLabels,
        railLabels,
        ruleLines,
        senderLimit,
        railName,
        accountRailName,
        arrivalDetail,
        arrivalShort,
        accountArrival,
        claimErrorBody,
    }
}
