'use client'

import { parseAsStringEnum, useQueryStates } from 'nuqs'
import { useCallback } from 'react'

/**
 * The verification drawers live in the URL (TASK-25133, spec section 5), so a link, a push or a
 * Home row can open any screen with a drawer already open. The values are names and currency
 * codes only: never personal data.
 *
 * `verification` picks the drawer; `verificationFor` names the account (a currency) or, for the
 * "after the ID check" drawer, what the user tapped.
 * `drawer=manteca-limit-increase&geo=AR|BR` opens the Manteca proof-of-funds limit-increase drawer
 * (TASK-26141, wire contract §5).
 */
export const VERIFICATION_DRAWERS = ['accounts', 'account', 'qr', 'card', 'crypto', 'after-id-check'] as const
export type VerificationDrawer = (typeof VERIFICATION_DRAWERS)[number]

export const ACCOUNT_CURRENCIES = ['USD', 'EUR', 'GBP', 'MXN', 'COP', 'ARS', 'BRL'] as const
export type AccountCurrency = (typeof ACCOUNT_CURRENCIES)[number]

/** What the "after the ID check" drawer is about, besides one account. */
export const LOCKED_SUBJECTS = ['accounts', 'qr', 'card', 'bank'] as const
export type DrawerSubject = AccountCurrency | (typeof LOCKED_SUBJECTS)[number]

export const MANTECA_LIMIT_INCREASE_DRAWER = 'manteca-limit-increase' as const
export const MANTECA_LIMIT_INCREASE_GEOS = ['AR', 'BR'] as const
export type MantecaLimitIncreaseGeoParam = (typeof MANTECA_LIMIT_INCREASE_GEOS)[number]
export const MANTECA_LIMIT_INCREASE_TRIGGERS = ['user_initiated', 'cap_block', 'close_to_limit', 'uif_block'] as const
export type MantecaLimitIncreaseTriggerParam = (typeof MANTECA_LIMIT_INCREASE_TRIGGERS)[number]

export const VERIFICATION_DRAWER_PARAMS = {
    verification: parseAsStringEnum([...VERIFICATION_DRAWERS]),
    verificationFor: parseAsStringEnum<DrawerSubject>([...ACCOUNT_CURRENCIES, ...LOCKED_SUBJECTS]),
    drawer: parseAsStringEnum([MANTECA_LIMIT_INCREASE_DRAWER]),
    geo: parseAsStringEnum([...MANTECA_LIMIT_INCREASE_GEOS]),
    trigger: parseAsStringEnum([...MANTECA_LIMIT_INCREASE_TRIGGERS]),
}

/** Opens and closes the verification and limit-increase drawers on the current page. */
export function useVerificationDrawer() {
    const [{ verification, verificationFor, drawer, geo, trigger }, setParams] =
        useQueryStates(VERIFICATION_DRAWER_PARAMS)
    const open = useCallback(
        (targetDrawer: VerificationDrawer, subject?: DrawerSubject) =>
            setParams({
                verification: targetDrawer,
                verificationFor: subject ?? null,
                drawer: null,
                geo: null,
                trigger: null,
            }),
        [setParams]
    )
    const openLimitIncrease = useCallback(
        (targetGeo?: MantecaLimitIncreaseGeoParam, targetTrigger?: MantecaLimitIncreaseTriggerParam) =>
            setParams({
                verification: null,
                verificationFor: null,
                drawer: MANTECA_LIMIT_INCREASE_DRAWER,
                geo: targetGeo ?? null,
                trigger: targetTrigger ?? null,
            }),
        [setParams]
    )
    const close = useCallback(
        () => setParams({ verification: null, verificationFor: null, drawer: null, geo: null, trigger: null }),
        [setParams]
    )
    return {
        drawer: verification,
        subject: verificationFor,
        limitIncreaseOpen: drawer === MANTECA_LIMIT_INCREASE_DRAWER,
        limitIncreaseGeo: geo,
        limitIncreaseTrigger: trigger,
        open,
        openLimitIncrease,
        close,
    }
}
