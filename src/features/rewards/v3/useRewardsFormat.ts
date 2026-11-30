'use client'

import { useFormatter, useLocale } from 'next-intl'
import { useCallback } from 'react'
import { formatAmountNumber } from '@/utils/currency'

/** Dollar amounts and short dates ("5 Mar") as the Rewards screens print them. */
export function useRewardsFormat() {
    const locale = useLocale()
    const format = useFormatter()
    const money = useCallback((usd: number) => `$${formatAmountNumber(usd, 2, 2, locale)}`, [locale])
    // the api sends utc instants and utc calendar dates, so a date never shifts by the viewer's zone
    const day = useCallback(
        (iso: string) => format.dateTime(new Date(iso), { day: 'numeric', month: 'short', timeZone: 'UTC' }),
        [format]
    )
    return { money, day }
}
