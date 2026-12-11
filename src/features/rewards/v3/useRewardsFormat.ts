'use client'

import { useFormatter, useLocale } from 'next-intl'
import { useCallback, useMemo } from 'react'
import { formatFiniteDisplay } from '@/utils/currency'
import { withoutTrailingPeriod } from '@/utils/referral-offer.utils'

/** dollar amounts and short dates ("5 Mar") as the rewards screens print them */
export function useRewardsFormat() {
    const format = useFormatter()
    const locale = useLocale()
    // rewards screens always print both decimals ("$10.00"), so a column of amounts lines up; everywhere else
    // keeps design.md's format with no ".00" (Kush, 9 dec 2026). en-US in every language, like the home balance:
    // es-AR printed "$9,12" here next to home's "$8,392.96"
    const money = useCallback(
        (usd: number) =>
            `$${formatFiniteDisplay(usd, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, roundingMode: 'halfExpand' })}`,
        []
    )
    // a calendar date (season end, season start) is the same day everywhere, so it is read in utc
    const calendarDay = useCallback(
        // pt-BR's short month ends in its own period ("5 de mar."), which a line without one must not show
        (date: string) =>
            withoutTrailingPeriod(format.dateTime(new Date(date), { day: 'numeric', month: 'short', timeZone: 'UTC' })),
        [format]
    )
    // a reward dies at 03:00 in argentina on its expiry day, so that morning is not a day to use it. the card
    // prints the day the pushes name: the argentina calendar day 12 hours before the expiry
    // (peanut-api-ts src/rewards/reward-notices.ts lastUsableDay), whatever the viewer's time zone
    // day before month in every locale ("9 Jan", "9 ene", "9 jan"): en-US would print "Jan 9" and pt-BR
    // "9 de jan", which the history's last row has no room for (Kush, 11 dec 2026)
    const lastUsableDayFormatter = useMemo(
        () =>
            new Intl.DateTimeFormat(locale, {
                day: 'numeric',
                month: 'short',
                timeZone: 'America/Argentina/Buenos_Aires',
            }),
        [locale]
    )
    const lastUsableDay = useCallback(
        (expiresAt: string) => {
            const parts = lastUsableDayFormatter.formatToParts(new Date(Date.parse(expiresAt) - 12 * 60 * 60 * 1000))
            const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value
            return withoutTrailingPeriod(`${part('day')} ${part('month')}`)
        },
        [lastUsableDayFormatter]
    )
    return { money, calendarDay, lastUsableDay }
}
