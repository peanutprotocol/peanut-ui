import { formatBankAmount } from '@/utils/currency'
import { formatFeePercent } from '@/utils/fee-percent'
import type { UsdPayoutFeeParts, UsdPayoutSpeedOption } from './usd-payout-speed'

/** What a USD fee is made of, for the tooltip of its row: "0.3%", "0.3% + $5". */
export function usdFeePartsText({ percent, fixedUsd }: UsdPayoutFeeParts): string {
    const parts = [formatFeePercent(percent)]
    if (fixedUsd > 0) parts.push(formatBankAmount(fixedUsd, 'USD'))
    return parts.join(' + ')
}

/** What same day costs on top of standard ACH: "+$5", or null when it costs nothing more. */
export function sameDayExtraText(ach?: UsdPayoutSpeedOption, sameDay?: UsdPayoutSpeedOption): string | null {
    if (!ach?.feeUsd || !sameDay?.feeUsd) return null
    const extraCents = Math.round(Number(sameDay.feeUsd) * 100) - Math.round(Number(ach.feeUsd) * 100)
    return extraCents > 0 ? `+${formatBankAmount(extraCents / 100, 'USD')}` : null
}
