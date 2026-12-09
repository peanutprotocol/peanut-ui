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
    // an instant (the cutover) shows in the viewer's own time zone, which the intl provider carries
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
    // a reward dies at 03:00 in argentina on its expiry day, so that morning is not a day to use it. the card
    // prints the day the pushes name: the argentina calendar day 12 hours before the expiry
    // (peanut-api-ts src/rewards/reward-notices.ts lastUsableDay), whatever the viewer's time zone
    const lastUsableDay = useCallback(
        (expiresAt: string) =>
            withoutTrailingPeriod(
                format.dateTime(new Date(Date.parse(expiresAt) - 12 * 60 * 60 * 1000), {
                    day: 'numeric',
                    month: 'short',
                    timeZone: 'America/Argentina/Buenos_Aires',
                })
            ),
        [format]
    )
    return { money, instant, calendarDay, lastUsableDay }
}
