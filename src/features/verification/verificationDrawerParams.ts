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
 */
export const VERIFICATION_DRAWERS = ['accounts', 'account', 'qr', 'card', 'crypto', 'after-id-check'] as const
export type VerificationDrawer = (typeof VERIFICATION_DRAWERS)[number]

export const ACCOUNT_CURRENCIES = ['USD', 'EUR', 'GBP', 'MXN', 'COP', 'ARS', 'BRL'] as const
export type AccountCurrency = (typeof ACCOUNT_CURRENCIES)[number]

/** What the "after the ID check" drawer is about, besides one account. */
export const LOCKED_SUBJECTS = ['accounts', 'qr', 'card', 'bank'] as const
export type DrawerSubject = AccountCurrency | (typeof LOCKED_SUBJECTS)[number]

export const VERIFICATION_DRAWER_PARAMS = {
    verification: parseAsStringEnum([...VERIFICATION_DRAWERS]),
    verificationFor: parseAsStringEnum<DrawerSubject>([...ACCOUNT_CURRENCIES, ...LOCKED_SUBJECTS]),
}

/** The href query that opens a drawer, for links built outside React (pushes, emails, rows). */
export function verificationDrawerQuery(drawer: VerificationDrawer, subject?: DrawerSubject): string {
    return `verification=${drawer}${subject ? `&verificationFor=${subject}` : ''}`
}

/** Opens and closes the verification drawers on the current page. */
export function useVerificationDrawer() {
    const [{ verification, verificationFor }, setParams] = useQueryStates(VERIFICATION_DRAWER_PARAMS)
    const open = useCallback(
        (drawer: VerificationDrawer, subject?: DrawerSubject) =>
            setParams({ verification: drawer, verificationFor: subject ?? null }),
        [setParams]
    )
    const close = useCallback(() => setParams({ verification: null, verificationFor: null }), [setParams])
    return { drawer: verification, subject: verificationFor, open, close }
}
