import { formatBankAmount } from '@/utils/currency'
import { formatFeePercent } from '@/utils/fee-percent'
import type { UsdPayoutFeeParts, UsdPayoutSpeedOption } from './usd-payout-speed'

/** What a USD fee is made of, for the tooltip of its row: "0.3%", "0.3% + $5", or "$1" with no percentage. */
export function usdFeePartsText({ percent, fixedUsd }: UsdPayoutFeeParts): string {
    const parts = percent > 0 ? [formatFeePercent(percent)] : []
    if (fixedUsd > 0) parts.push(formatBankAmount(fixedUsd, 'USD'))
    return parts.join(' + ')
}

/**
 * What same day costs on top of standard ACH: "+$5", or null when it costs nothing more. Read from what the
 * rails cost themselves: the totals can come from two reads of the fee table after a refused fee.
 */
export function sameDayExtraText(ach?: UsdPayoutSpeedOption, sameDay?: UsdPayoutSpeedOption): string | null {
    if (!ach || !sameDay) return null
    const extraCents = Math.round(Number(sameDay.railFeeUsd) * 100) - Math.round(Number(ach.railFeeUsd) * 100)
    return extraCents > 0 ? `+${formatBankAmount(extraCents / 100, 'USD')}` : null
}
