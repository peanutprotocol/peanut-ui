'use client'

import { formatFiniteDisplay } from '@/utils/currency'

import Image from 'next/image'
import { type ReactNode } from 'react'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { type DisputeStatus, type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { declineReasonCode, type DeclineReasonCode } from '@/utils/cardDeclineReason'
import { getFlagUrl } from '@/constants/countryCurrencyMapping'
import { extractMerchantIso2, parseCents } from '@/components/TransactionDetails/transaction-details.utils'
import { formatFeePercent } from '@/utils/fee-percent'
import { useTranslations } from 'next-intl'

/** Strings from Rain's sandbox arrive whitespace-padded ("  ", " - ") and
 *  legacy intents in the DB pre-date the backend cleanField pass — treat any
 *  whitespace-only or placeholder-shaped value as absent. */
function nonBlank(value: string | null | undefined): string | null {
    if (!value) return null
    const trimmed = value.trim()
    if (trimmed.length === 0) return null
    if (/^[-_]{1,3}$/.test(trimmed)) return null
    return trimmed
}

/** "$24.60" from cents. */
const usdFromCents = (cents: number) =>
    `$${formatFiniteDisplay(cents / 100, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}`

/**
 * Catalog key for the dispute status row. The drawer shows ONE row labeled
 * "Dispute" with the status-mapped text. Keep terminal-state copy actionable:
 * "Resolved by merchant refund" / "Accepted (refund issued)" both signal that
 * money has been returned (or is being returned), which is the user's actual
 * concern at that point.
 */
export const DISPUTE_STATUS_KEYS = {
    pending: 'dispute.pending',
    inReview: 'dispute.inReview',
    accepted: 'dispute.accepted',
    rejected: 'dispute.rejected',
    canceled: 'dispute.canceled',
    resolvedByMerchant: 'dispute.resolvedByMerchant',
} as const satisfies Record<DisputeStatus, string>

const DECLINE_REASON_KEYS = {
    limitTooLow: 'decline.limitTooLow',
    insufficientBalance: 'decline.insufficientBalance',
    spendingLimitReached: 'decline.spendingLimitReached',
    blockedMerchant: 'decline.blockedMerchant',
    cashLikeMerchant: 'decline.cashLikeMerchant',
    cardLocked: 'decline.cardLocked',
    invalidPin: 'decline.invalidPin',
    generic: 'decline.generic',
} as const satisfies Record<DeclineReasonCode, string>

/**
 * Whether CardPaymentRows would render any visible sub-row for this
 * transaction. The row-config in the receipt uses this to gate the
 * `cardPayment` slot — without it, we'd end up with a "visible" but
 * empty slot, which throws off `shouldHideBorder` and dangles the
 * preceding row's border into empty space.
 *
 * Note: cross-currency `Charged in` USED to live here, but the local
 * fiat amount now flows through the receipt's heading (≈ ARS X) and
 * exchange-rate row instead — same treatment as Manteca QR pays.
 */
/**
 * KEEP IN SYNC with `CardPaymentRows` below — every condition that pushes
 * a sub-row in the renderer needs a matching predicate here. The parent
 * receipt uses this to decide whether to show the slot at all, so a
 * missed condition here means a row exists but its border gets clipped.
 * (No automated check today; verify by inspection when adding rows.)
 */
export function hasCardPaymentRowsContent(transaction: TransactionDetails): boolean {
    const card = transaction.extraDataForDrawer?.cardPayment
    if (!card) return false

    if (extractMerchantIso2(card.merchantCountry)) return true
    if (card.settlementAdjusted && parseCents(card.authAmount) != null) return true
    if (card.currencyFeePct || card.paymentFeeUsd) return true
    // declineCategory is BE-controlled (one of 3 enum literals) — no
    // whitespace risk. declineReason is Rain's free-form prose — gate it
    // through nonBlank.
    if (transaction.status === 'failed' && (nonBlank(card.declineReason) || card.declineCategory)) return true
    if (card.cancellationReason === 'auto_closed') return true
    // Hold-release explanation: Rain auths now sit at AWAITING_SETTLEMENT
    // (PENDING badge on the FE) until they settle or release. Both the
    // pending and cancelled states need a row in the receipt — pending so
    // the user understands the money isn't fully spent yet, cancelled so
    // they know why the hold released without a charge.
    if (transaction.status === 'pending' && !card.isRefund) return true
    if (card.cancellationReason === 'auth_reversed' || card.cancellationReason === 'auth_expired_uncaptured') {
        return true
    }
    if (card.dispute) return true
    return false
}

/**
 * Card-payment rows for the receipt's details Card.
 *
 * Slots into the row sequence between `txId` and `fee` via the
 * `cardPayment` rowVisibilityConfig key. Each sub-row is internally
 * gated on data presence so this component renders nothing when the
 * data is fully absent (which itself shouldn't happen — the parent's
 * row config should already gate the slot in that case).
 *
 * Source data: `transaction.extraDataForDrawer.cardPayment`, populated
 * in transactionTransformer for any Rain CARD_SPEND or card-refund
 * entry. Backend mirror: src/transaction-intent/history.ts.
 */
/** which theme of the receipt card each sub-row belongs to (receipt-rows ruling) */
export type CardPaymentRowGroup = 'who' | 'money' | 'trace'
const ROW_GROUP: Record<string, CardPaymentRowGroup> = {
    location: 'who',
    initialHold: 'money',
    settlementAdjustment: 'money',
    currencyFee: 'money',
    paymentFee: 'money',
    totalWithFee: 'money',
}
/** Sub-rows whose value is a sentence: it goes under the label, full width, so it does not wrap to 8 lines in the value column. */
const STACKED_ROWS = new Set(['declineReason'])

export function CardPaymentRows({
    transaction,
    group,
}: {
    transaction: TransactionDetails
    /** only the sub-rows of this theme; the card renders one call per group */
    group: CardPaymentRowGroup
}) {
    const t = useTranslations('transaction')
    const card = transaction.extraDataForDrawer?.cardPayment
    if (!card) return null

    // Compose the visible sub-rows in order, then mark the final one as
    // border-suppressed if this whole slot is also the receipt's last.
    const subRows: { label: string; value: ReactNode; key: string }[] = []

    // Merchant category was dropped — the MCC label adds noise without
    // signal for non-finance users ("Eating Places, Restaurants" tells them
    // nothing they don't already know from the merchant name).

    // Location renders ONLY when we can recover a 2-letter country code.
    // Country flag replaces the prior "City, COUNTRY" text — it's denser
    // and recognisable at a glance; the merchant name on the receipt head
    // carries the city information for users who want it.
    const iso2 = extractMerchantIso2(card.merchantCountry)
    if (iso2) {
        subRows.push({
            key: 'location',
            label: t('cardRows.location'),
            value: (
                <Image
                    src={getFlagUrl(iso2)}
                    alt={t('cardRows.flagAlt', { country: iso2.toUpperCase() })}
                    width={80}
                    height={80}
                    className="h-5 w-5 rounded-full object-cover object-center shadow-sm"
                    loading="lazy"
                />
            ),
        })
    }

    // Spec §4.6 — settled amount differs from the original auth (overcapture,
    // tip, partial capture). Break out the hold vs the delta so the math is
    // explicit. "Initial hold" over "Authorized": hold is the one card term
    // users already know (hotels, gas stations). The words — examples and the
    // merchant-recourse path — live in CardAdjustmentNotice below the details
    // card, visible instead of behind an info-icon tooltip nobody opens.
    if (card.settlementAdjusted) {
        const authCents = parseCents(card.authAmount)
        const settledCents = parseCents(card.settledAmount)
        if (authCents != null) {
            subRows.push({
                key: 'initialHold',
                label: t('cardRows.initialHold'),
                value: `$${formatFiniteDisplay(authCents / 100, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}`,
            })
            if (settledCents != null && settledCents !== authCents) {
                const deltaCents = settledCents - authCents
                subRows.push({
                    key: 'settlementAdjustment',
                    label: t('cardRows.adjustment'),
                    value: `${deltaCents > 0 ? '+' : '-'}$${formatFiniteDisplay(Math.abs(deltaCents) / 100, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}`,
                })
            }
        }
    }

    // The currency fee is inside the amount above; the flat fee comes on top, so it gets a total.
    if (card.currencyFeePct) {
        subRows.push({
            key: 'currencyFee',
            label: t('cardRows.currencyFee'),
            value: t('cardRows.feeIncluded', { percent: formatFeePercent(Number(card.currencyFeePct) * 100) }),
        })
    }
    if (card.paymentFeeUsd) {
        const feeCents = Math.round(Number(card.paymentFeeUsd) * 100)
        const paidCents = parseCents(card.settledAmount ?? card.authAmount)
        subRows.push({ key: 'paymentFee', label: t('cardRows.paymentFee'), value: usdFromCents(feeCents) })
        if (paidCents != null) {
            subRows.push({
                key: 'totalWithFee',
                label: t('cardRows.totalWithFee'),
                value: usdFromCents(paidCents + feeCents),
            })
        }
    }

    // Spec §4.4 — show why a card spend declined. Prefer the BE-computed
    // synthetic category (disambiguates INSUFFICIENT_FUNDS vs limit-too-low);
    // fall back to the raw Rain code for non-financial declines.
    // Pass declineReason through nonBlank so Rain's whitespace-padded
    // placeholders ("  ", " - ") don't sneak into copy and produce a
    // "Transaction declined" row for an intent with no real decline data.
    // declineCategory is BE-controlled (enum literal) — no whitespace risk.
    const declineReasonClean = nonBlank(card.declineReason)
    if (transaction.status === 'failed' && (declineReasonClean || card.declineCategory)) {
        subRows.push({
            key: 'declineReason',
            label: t('cardRows.declineReason'),
            value: t(
                DECLINE_REASON_KEYS[declineReasonCode(declineReasonClean, card.declineCategory, card.merchantMcc)]
            ),
        })
    }

    // Spec §4.7 — the periodic stale-auth sweep flips long-standing pending
    // auths to cancelled. Distinguish these from merchant-initiated reversals.
    if (card.cancellationReason === 'auto_closed') {
        subRows.push({
            key: 'autoCloseNote',
            label: t('cardRows.note'),
            value: t('cardRows.autoClosed'),
        })
    }

    // BE-driven cancellationReason taxonomy from peanut-api-ts auth-lifecycle
    // PR. `auth_reversed` = merchant explicitly dropped the hold;
    // `auth_expired_uncaptured` = Rain emitted completed-with-zero (the
    // 14-day window closed without a capture). Both translate to "funds
    // returned"; different copy so the user knows what to do next (nothing
    // for reversed; contact the merchant if expired-uncaptured was unwanted).
    // `else if` (rather than two independent `if`s) makes the mutual
    // exclusion explicit — guards against a future refactor that might
    // start storing both at once.
    if (card.cancellationReason === 'auth_reversed') {
        subRows.push({
            key: 'authReversedNote',
            label: t('cardRows.note'),
            value: t('cardRows.authReversed'),
        })
    } else if (card.cancellationReason === 'auth_expired_uncaptured') {
        subRows.push({
            key: 'authExpiredNote',
            label: t('cardRows.note'),
            value: t('cardRows.authExpired'),
        })
    }

    // Pending card spends now sit at AWAITING_SETTLEMENT (PENDING badge)
    // for up to ~14 days while Rain waits for the merchant to capture or
    // release. Without this row, users see "Pending" and worry the money
    // is stuck — exact wording per @jjramirezn on the auth-lifecycle PR.
    // Guarded against any cancellation-note already in place: a
    // transient pending+cancellationReason payload would otherwise render
    // both "Authorized, awaiting..." AND "Hold released..." simultaneously,
    // which is contradictory copy.
    const hasCancellationNote =
        card.cancellationReason === 'auto_closed' ||
        card.cancellationReason === 'auth_reversed' ||
        card.cancellationReason === 'auth_expired_uncaptured'
    // Active disputes flip the pill to pending too (see transactionTransformer),
    // but the dispute row IS the status — the spend already settled, so
    // "Authorized, awaiting settlement" is a lie next to "Disputed: in review".
    const hasActiveDispute = card.dispute?.status === 'pending' || card.dispute?.status === 'inReview'
    if (transaction.status === 'pending' && !card.isRefund && !hasCancellationNote && !hasActiveDispute) {
        subRows.push({
            key: 'pendingNote',
            label: t('cardRows.status'),
            value: t('cardRows.pendingNote'),
        })
    }

    // Dispute lifecycle. One row for the status; an additional row when Rain
    // has requested evidence so the user knows to upload it. Both render
    // regardless of the spend's status — disputes outlive the spend lifecycle.
    if (card.dispute) {
        subRows.push({
            key: 'disputeStatus',
            label: t('cardRows.dispute'),
            value: t(DISPUTE_STATUS_KEYS[card.dispute.status]),
        })
        // Rain prompt text is free-form prose; the same nonBlank gate the
        // decline-reason row uses keeps whitespace-only payloads from
        // rendering an empty "Evidence requested" row.
        const evidenceMessage = nonBlank(card.dispute.evidenceRequestedMessage)
        if (evidenceMessage) {
            subRows.push({
                key: 'disputeEvidenceRequest',
                label: t('cardRows.evidenceRequested'),
                value: evidenceMessage,
            })
        }
    }

    const rows = subRows.filter((row) => (ROW_GROUP[row.key] ?? 'trace') === group)
    if (rows.length === 0) return null

    return (
        <>
            {rows.map((row) => (
                <DataRow key={row.key} label={row.label} value={row.value} stacked={STACKED_ROWS.has(row.key)} />
            ))}
        </>
    )
}
