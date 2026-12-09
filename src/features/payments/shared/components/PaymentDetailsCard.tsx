'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import GlobalCard from '@/components/Global/Card'
import { PaymentInfoRow } from '@/components/Payment/PaymentInfoRow'
import { ProviderHelp } from '@/components/Provider/ProviderHelp'
import { PROVIDERS } from '@/constants/providers.consts'
import { RateHelpTrigger } from '@/features/rates-fees/RateInfoDrawer'
import type { ProviderId } from '@/types/provider.types'
import { formatFiatRate } from '@/utils/currency'

/**
 * The details card of a payment form, one row per fact the user pays by. The
 * same card for the Pix-key payment and the Pix withdrawal (ruling
 * 2026-11-12, providers are cattle); each flow passes the rows it has:
 *
 * - Exchange rate (i): always, except where the provider states none (left out: no row).
 * - Savings vs card (i): the payment, when the card markup gives a saving.
 * - Provider fee: Avenia's flat fee per Pix (`providerFeeBrl`; its variable
 *   fees are in the rate). Where the flow knows there is none (`noFee`), a
 *   "Fee: No fee" row instead: blind QA (release 171) read a card with no fee
 *   row as a fee hidden until after paying.
 * - Bank receives / Total: the withdrawal, the exact reais and the exact
 *   wallet debit its quote names; each row waits while the quote is in flight.
 * - Provider (?): when the route names one.
 */
export function PaymentDetailsCard({
    rate,
    savings,
    providerFee,
    noFee = false,
    payout,
    total,
    providerId,
}: {
    /** The local currency per USD, as the quote gives it, and the currency's code; null loads while the quote is in flight, left out shows no row. */
    rate: { price: number; code: string } | null | undefined
    /** The USD saved against a foreign card, formatted, with the currency the comparison is for. */
    savings?: { usd: string } | null
    /** The provider's flat fee, formatted ("R$0.75"); null loads while the quote is in flight, left out shows no row. */
    providerFee?: string | null
    /** The flow knows the payment carries no fee: with no `providerFee`, a row says so. */
    noFee?: boolean
    /** The exact local amount the quote pays out ("R$503"), where it was not typed; null waits for the quote, left out shows no row. */
    payout?: string | null
    /** The exact wallet debit the quote names ("$92.50"); null waits for the quote, left out shows no row. */
    total?: string | null
    providerId: ProviderId | null
}) {
    const t = useTranslations('qrPay')
    const locale = useLocale()
    const tProvider = useTranslations('provider')
    const tPix = useTranslations('pix.withdraw')
    const tWithdraw = useTranslations('withdraw')

    const rows: Array<{ key: string; label: ReactNode; value: ReactNode; moreInfoText?: string; loading?: boolean }> =
        []
    if (rate !== undefined)
        rows.push({
            key: 'rate',
            label: rate ? (
                <span className="flex items-center gap-1">
                    {t('info.exchangeRate')}
                    <RateHelpTrigger currency={rate.code} lockedRate={rate.price} lockMode="qr" />
                </span>
            ) : (
                t('info.exchangeRate')
            ),
            value: rate ? `1 USD = ${formatFiatRate(rate.price, locale)} ${rate.code.toUpperCase()}` : '',
            loading: rate === null,
        })
    if (savings) {
        rows.push({
            key: 'savings',
            label: t('info.saveVsCard'),
            value: `~$${savings.usd}`,
            // ARS is the only currency with a card comparison (see CARD_COMPARISON_CURRENCIES)
            moreInfoText: t('info.saveVsCardTooltipArs'),
        })
    }
    if (providerFee !== undefined)
        rows.push({ key: 'provider-fee', label: tPix('fee'), value: providerFee ?? '', loading: providerFee === null })
    else if (noFee) rows.push({ key: 'no-fee', label: tWithdraw('bank.fee'), value: t('info.noFee') })
    if (payout !== undefined)
        rows.push({
            key: 'payout',
            label: tWithdraw('bank.bankReceives'),
            value: payout ?? '',
            loading: payout === null,
        })
    if (total !== undefined)
        rows.push({ key: 'total', label: tWithdraw('confirm.youPay'), value: total ?? '', loading: total === null })
    if (providerId) {
        rows.push({
            key: 'provider',
            label: (
                <span className="flex items-center gap-1">
                    {tProvider('label.provider')}
                    <ProviderHelp providerId={providerId} />
                </span>
            ),
            value: PROVIDERS[providerId].brand,
        })
    }

    return (
        <GlobalCard className="px-4">
            {rows.map((row, index) => (
                <PaymentInfoRow
                    key={row.key}
                    label={row.label}
                    value={row.value}
                    moreInfoText={row.moreInfoText}
                    loading={row.loading}
                    hideBottomBorder={index === rows.length - 1}
                />
            ))}
        </GlobalCard>
    )
}
