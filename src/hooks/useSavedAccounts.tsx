'use client'

import { useAuth } from '@/context/authContext'
import { type Account, AccountType } from '@/interfaces/interfaces'
import { useMemo } from 'react'
import { isUsableSavedAccount } from '@/utils/bridge-accounts.utils'
import { profileAccountsStatus } from '@/utils/profile-accounts-status'

/** The saved bank accounts, once the live profile holds them (`profileAccountsStatus`). */
export type SavedAccounts = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; accounts: Account[] }

/**
 * Used to get the user's saved bank accounts (IBAN, US/ACH, CLABE, GB sort-code,
 * and Manteca LATAM accounts — AR CBU/CVU, BR PIX — which the backend projects
 * under the single 'manteca' type).
 * NOTE: This hook can be extended to support more account types in the future based on requirements
 * Until the live /users/me answer the profile may be the copy saved on the device, which holds no
 * bank accounts, so the list comes only with `status: 'ready'`.
 */
export default function useSavedAccounts(): SavedAccounts {
    const { user, isUserConfirmed, isUserLive } = useAuth()
    const status = profileAccountsStatus({ isUserConfirmed, isUserLive })

    // keep only saved bank accounts. Manteca (AR/BR) was previously omitted, so
    // Manteca users' saved bank accounts never appeared in the claim/send-link
    // bank flows — they had to re-enter their CBU/CVU/PIX every time.
    const savedAccounts = useMemo(() => {
        return (
            user?.accounts.filter(
                (acc) =>
                    (acc.type === AccountType.IBAN ||
                        acc.type === AccountType.US ||
                        acc.type === AccountType.CLABE ||
                        acc.type === AccountType.GB ||
                        acc.type === AccountType.CO_BANK_TRANSFER ||
                        acc.type === AccountType.MANTECA) &&
                    isUsableSavedAccount(acc)
            ) ?? []
        )
    }, [user])

    return useMemo<SavedAccounts>(
        () => (status === 'ready' ? { status, accounts: savedAccounts } : { status }),
        [status, savedAccounts]
    )
}
