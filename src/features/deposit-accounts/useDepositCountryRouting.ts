'use client'

import type { CountryData } from '@/components/AddMoney/consts'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { PUSH_PROMPT_TRIGGERS } from '@/constants/push-prompt.consts'
import { addMoneyRoutesForCountry, hasAddMoneyRoute, prefersStandingAccount } from '@/features/add-money/countryRoutes'
import { soleLiveRailForCountry } from '@/features/destinations/country-rails'
import { addMoneyCountryUrl, rewriteMethodPath } from '@/utils/native-routes'
import { offerPushPrompt } from '@/hooks/useNotifications'
import { useRouter } from 'next/navigation'
import { parseAsStringEnum, useQueryStates } from 'nuqs'
import { trackAddMoney } from '@/features/add-money/analytics'
import type { ClosedRow } from './hubRows'
import { DEPOSIT_ACCOUNT_SCREENS, DEPOSIT_CORRIDORS } from './params'
import { isPausedCorridor, pauseReasonOf } from './pausedCorridor'
import type { ClaimableCorridor, DepositAccountView, DepositCorridor, UnavailableCorridor } from './types'
import { useDepositAccountsEnabled } from './useDepositAccountsEnabled'
import { useOfferedCorridors } from './useOfferedCorridors'

/**
 * Where a country leads, on the one screen that offers every way in.
 *
 * A country has up to two ways in and they are different products: the
 * standing account the user holds or can open, and the top-up they send
 * themselves. The standing account is preferred — it is reusable and
 * shareable — but only when it can actually take the money: the user holds a
 * working one, or this tap can open one. Otherwise the top-up answers, because
 * it needs no account and no free account slot, and it is how money reached
 * Peanut before standing accounts existed.
 *
 * A country the catalogue does not cover keeps the bank flow that works today,
 * and one with neither is not supported at all — the list offers the waitlist
 * for it.
 */
export function useDepositCountryRouting({
    accounts,
    claimable,
    unavailable,
    isLoading = false,
    onPaused,
}: {
    /** the accounts the user holds, by corridor, where the caller has read them */
    accounts?: Record<DepositCorridor, DepositAccountView | undefined>
    /** the terms of each corridor the user could open, and what blocks it */
    claimable?: Record<DepositCorridor, ClaimableCorridor | undefined>
    /** why the backend withholds a corridor — one waiting on identity verification still leads somewhere */
    unavailable?: Record<DepositCorridor, UnavailableCorridor | undefined>
    /** the two above are still being read, so neither answers yet */
    isLoading?: boolean
    /** opens the paused corridor's drawer: the pause holds the top-up on its rail too */
    onPaused?: (closed: ClosedRow) => void
} = {}) {
    const router = useRouter()
    // the flow's own cursor, written here so a country opens the account
    // screens in place rather than navigating to a second flow
    const [, setParams] = useQueryStates({
        corridor: parseAsStringEnum([...DEPOSIT_CORRIDORS]),
        step: parseAsStringEnum([...DEPOSIT_ACCOUNT_SCREENS]),
    })
    const depositAccountsEnabled = useDepositAccountsEnabled()
    // The corridors the user has a rail for, plus the ones the backend leads
    // to ahead of a rail: a corridor it offers (its endorsement is asked for on
    // the tap, or the user has not done Bridge's verification yet), and one it
    // withholds until identity is verified. Each screen behind them names the
    // verification the corridor needs. Left out, Colombia had no route at all
    // and the country pick sent a Colombian to the waitlist. A corridor closed
    // to the user's residence leads to the screen that says so.
    const railCorridors = useOfferedCorridors()
    const residenceClosed = (corridor: DepositCorridor) => unavailable?.[corridor]?.cause === 'residence-restricted'
    const offeredCorridors = [
        ...railCorridors,
        ...DEPOSIT_CORRIDORS.filter(
            (corridor) =>
                !railCorridors.includes(corridor) &&
                (claimable?.[corridor] ||
                    unavailable?.[corridor]?.reason === 'identity-required' ||
                    unavailable?.[corridor]?.cause === 'not_started' ||
                    residenceClosed(corridor))
        ),
    ]

    /** false when the country opened in place, on the account screens over the list */
    const openCountry = (country: CountryData): boolean => {
        trackAddMoney(ANALYTICS_EVENTS.DEPOSIT_METHOD_SELECTED, { method_type: 'bank', country: country.path })
        void offerPushPrompt(PUSH_PROMPT_TRIGGERS.DEPOSIT_INTENT)

        const routes = addMoneyRoutesForCountry(country, offeredCorridors, depositAccountsEnabled)
        const standing = routes.find((route) => route.kind === 'standing')
        const topUp = routes.find((route) => route.kind === 'top-up')
        // While the accounts are still being read, nothing contradicts the
        // standing account, so it keeps the tap: the account screens have their
        // own loading state and resolve to the right one by themselves.
        const standingWorks =
            !!standing &&
            (isLoading ||
                unavailable?.[standing.corridor]?.cause === 'not_started' ||
                prefersStandingAccount(accounts?.[standing.corridor], claimable?.[standing.corridor]))

        // A top-up rides the same rail, so a pause holds it too, also where no
        // standing account is offered: the paused account's drawer says why, and
        // a transfer would be refused (TASK-25643).
        const paused = [standing, topUp].find((route) => route && isPausedCorridor(unavailable?.[route.corridor]))
        if (paused && onPaused) {
            const withheld = unavailable?.[paused.corridor]
            onPaused({ kind: 'paused', corridor: paused.corridor, pauseReason: pauseReasonOf(withheld) })
            return false
        }
        // A top-up rides the same rail, so a residence that closes the account
        // closes it too: the account screen explains, the top-up would not.
        if (standing && (standingWorks || !topUp || residenceClosed(standing.corridor))) {
            void setParams({ corridor: standing.corridor, step: 'details' })
            return false
        }
        if (topUp) {
            router.push(rewriteMethodPath(topUp.href))
            return true
        }

        const rail = soleLiveRailForCountry(country.id, 'add')
        router.push(rail?.path ? rewriteMethodPath(rail.path) : addMoneyCountryUrl(country.path))
        return true
    }

    return {
        openCountry,
        /** a country with no corridor and no live rail has nothing behind its row */
        isCountrySupported: (country: CountryData) =>
            hasAddMoneyRoute(country, offeredCorridors, depositAccountsEnabled),
    }
}
