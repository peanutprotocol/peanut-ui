'use client'

import { Callout } from '@/components/0_Bruddle/Callout'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { extractMerchantIso2 } from '@/components/TransactionDetails/transaction-details.utils'
import { LOCAL_RAIL_BY_COUNTRY } from '@/components/TransactionDetails/provider-rows/local-rail-countries'
import { useCardMarkupRate } from '@/hooks/useCardMarkupRate'
import { hasCardMarkupComparison, markupToSavingsPercent } from '@/utils/qr-payment.utils'
import { localizedCountryName } from '@/utils/country-name.utils'
import { useLocale, useTranslations } from 'next-intl'

/**
 * Informational nudge on a card-spend receipt: when the merchant is in a
 * country where Peanut has a local rail (Argentina → QR, Brazil → Pix), let
 * the user know they could pay that way next time.
 *
 * Only a currency with a live card comparison (ARS) gets a percentage, computed
 * as `(card - peanut) / card` via `markupToSavingsPercent`. Brazil (and ARS
 * when the live comparison is unavailable) gets the neutral callout without a
 * percentage: never show a static or stale savings number.
 */
export function LocalRailNudge({ transaction }: { transaction: TransactionDetails }) {
    // Card spends only. Refunds map to a 'receive' card type, so gating on
    // 'card_pay' naturally excludes them — a refund is not a payment choice.
    if (transaction.extraDataForDrawer?.transactionCardType !== 'card_pay') return null

    const iso2 = extractMerchantIso2(transaction.extraDataForDrawer.cardPayment?.merchantCountry)?.toUpperCase()
    const local = iso2 ? LOCAL_RAIL_BY_COUNTRY[iso2] : undefined
    if (!iso2 || !local) return null

    return <LocalRailNudgeBody iso2={iso2} local={local} />
}

function LocalRailNudgeBody({ iso2, local }: { iso2: string; local: (typeof LOCAL_RAIL_BY_COUNTRY)[string] }) {
    const t = useTranslations('transaction')
    const locale = useLocale()
    const compares = hasCardMarkupComparison(local.currency)
    // No currency means no request: a backend that still publishes a BRL
    // figure must not put it on screen.
    const { data: cardMarkup } = useCardMarkupRate(compares ? local.currency : undefined)
    const country = localizedCountryName(locale, iso2, local.countryName)

    if (!compares) {
        return (
            <Callout priority="info" title={t('nudge.localRailTitle')}>
                {t('nudge.localRailAvailableDescription', { iso2, country, rail: local.rail })}
            </Callout>
        )
    }

    // Wait for the live rate to settle rather than flashing a static estimate.
    if (cardMarkup === undefined) return null

    const percent = cardMarkup?.source === 'live' ? markupToSavingsPercent(cardMarkup.rate) : 0
    if (!percent) {
        return (
            <Callout priority="info" title={t('nudge.localRailTitle')}>
                {t('nudge.localRailAvailableDescription', { iso2, country, rail: local.rail })}
            </Callout>
        )
    }

    return (
        <Callout priority="info" title={t('nudge.localRailTitle')}>
            {t('nudge.localRailDescription', {
                iso2,
                country,
                rail: local.rail,
                percent,
            })}
        </Callout>
    )
}
