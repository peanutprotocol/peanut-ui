'use client'

import { useLocale } from 'next-intl'
import { useCallback, useMemo } from 'react'
import { formatFiniteDisplay } from '@/utils/currency'
import { withoutTrailingPeriod } from '@/utils/referral-offer.utils'

// pt-BR's short month ends in its own period ("5 de mar."), which a line without one must not show
function shortDate(formatter: Intl.DateTimeFormat, date: Date) {
    // Chinese needs the month first and both date units, e.g. 1月7日.
    if (formatter.resolvedOptions().locale.startsWith('zh')) return formatter.format(date)
    const parts = formatter.formatToParts(date)
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value
    return withoutTrailingPeriod(`${part('day')} ${part('month')}`)
}

/** dollar amounts and short dates ("5 Mar") as the rewards screens print them */
export function useRewardsFormat() {
    const locale = useLocale()
    // rewards screens always print both decimals ("$10.00"), so a column of amounts lines up; everywhere else
    // keeps design.md's format with no ".00" (Kush, 9 dec 2026). en-US in every language, like the home balance:
    // es-AR printed "$9,12" here next to home's "$8,392.96"
    const money = useCallback(
        (usd: number) =>
            `$${formatFiniteDisplay(usd, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, roundingMode: 'halfExpand' })}`,
        []
    )
    // compact dollar amounts for inline labels, chips, share copy and home cards: whole dollars drop ".00"
    const compactMoney = useCallback((usd: number) => {
        const whole = Math.round(usd * 100) % 100 === 0
        return `$${formatFiniteDisplay(usd, 'en-US', {
            minimumFractionDigits: whole ? 0 : 2,
            maximumFractionDigits: 2,
            roundingMode: 'halfExpand',
        })}`
    }, [])
    // day before month in Latin scripts ("9 Jan", "9 ene", "9 jan"): en-US would print "Jan 9" and pt-BR
    // "9 de jan", which the history's last row has no room for (Kush, 11 dec 2026). the season row and
    // sheet print the same way (TASK-25867). one formatter per time zone, made once per locale
    const formatters = useMemo(() => {
        const dayMonth = (timeZone?: string) =>
            new Intl.DateTimeFormat(
                locale,
                timeZone ? { day: 'numeric', month: 'short', timeZone } : { day: 'numeric', month: 'short' }
            )
        return { utc: dayMonth('UTC'), local: dayMonth(), argentina: dayMonth('America/Argentina/Buenos_Aires') }
    }, [locale])
    // a calendar date (season end, season start, spend deadline) is the same day everywhere, so it is read in utc
    const calendarDay = useCallback((date: string) => shortDate(formatters.utc, new Date(date)), [formatters])
    // an instant timestamp (unlocksAt) is read in the viewer's local calendar day so it matches local "tomorrow"
    const localCalendarDay = useCallback((date: string) => shortDate(formatters.local, new Date(date)), [formatters])
    // a reward dies at 03:00 in argentina on its expiry day, so that morning is not a day to use it. the card
    // prints the day the pushes name: the argentina calendar day 12 hours before the expiry
    // (peanut-api-ts src/rewards/reward-notices.ts lastUsableDay), whatever the viewer's time zone
    const lastUsableDay = useCallback(
        (expiresAt: string) => shortDate(formatters.argentina, new Date(Date.parse(expiresAt) - 12 * 60 * 60 * 1000)),
        [formatters]
    )
    return { money, compactMoney, calendarDay, localCalendarDay, lastUsableDay }
}
