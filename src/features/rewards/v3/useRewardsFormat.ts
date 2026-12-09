'use client'

import { useFormatter, useLocale } from 'next-intl'
import { useCallback } from 'react'
import { formatAmountNumber } from '@/utils/currency'
import { withoutTrailingPeriod } from '@/utils/referral-offer.utils'

/** dollar amounts and short dates ("5 Mar") as the rewards screens print them */
export function useRewardsFormat() {
    const locale = useLocale()
    const format = useFormatter()
    const money = useCallback((usd: number) => `$${formatAmountNumber(usd, 2, 2, locale)}`, [locale])
    // an instant (expiry, unlock) shows in the viewer's own time zone, which the intl provider carries
    const instant = useCallback(
        // pt-BR's short month ends in its own period ("5 de mar."), which a line without one must not show
        (iso: string) => withoutTrailingPeriod(format.dateTime(new Date(iso), { day: 'numeric', month: 'short' })),
        [format]
    )
    // a calendar date (season end, season start) is the same day everywhere, so it is read in utc
    const calendarDay = useCallback(
        (date: string) =>
            withoutTrailingPeriod(format.dateTime(new Date(date), { day: 'numeric', month: 'short', timeZone: 'UTC' })),
        [format]
    )
    return { money, instant, calendarDay }
}
