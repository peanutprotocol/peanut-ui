'use client'

import { useLocale, useTranslations } from 'next-intl'
import GlobalCard from '@/components/Global/Card'
import { PaymentInfoRow } from '@/components/Payment/PaymentInfoRow'
import { formatFiatRate } from '@/utils/currency'

/**
 * The rate of a Pix deposit (`pixQuotePrice`), every fee inside, with the label and row of the payment
 * details card: "Exchange rate 1 USD = 5.80 BRL". `rate` null waits for the amount's quote.
 */
export function PixRateCard({ rate }: { rate: number | null }) {
    const tCommon = useTranslations('common')
    const locale = useLocale()
    return (
        <GlobalCard className="px-4">
            <PaymentInfoRow
                label={tCommon('exchangeRate')}
                value={rate !== null ? `1 USD = ${formatFiatRate(rate, locale)} BRL` : ''}
                loading={rate === null}
                hideBottomBorder
            />
        </GlobalCard>
    )
}
