'use client'

import { useMemo } from 'react'
import { useAuth } from '@/context/authContext'
import { type Account } from '@/interfaces/interfaces'
import { isUsableSavedAccount } from '@/utils/bridge-accounts.utils'
import { profileAccountsStatus } from '@/utils/profile-accounts-status'

/**
 * The query parameter that names a saved account on /withdraw/manteca: its id,
 * never its CBU, alias or Pix key. A query value reaches PostHog's
 * `$current_url`, the browser history and the request logs, and an account
 * number is personal data. The id survives a refresh and means nothing outside
 * the user's own accounts.
 */
export const SAVED_ACCOUNT_PARAM = 'account'

/** The account the URL names: known only from the live profile (`profileAccountsStatus`). */
export type SavedAccountParam =
    | { status: 'loading' }
    | { status: 'failed' }
    | { status: 'ready'; account: Account | null }

/**
 * The usable saved account the URL names, or null when it names none. The profile saved on the
 * device holds no bank accounts, so an account named in the URL waits for the live /users/me.
 */
export function useSavedAccountParam(searchParams: Pick<URLSearchParams, 'get'>): SavedAccountParam {
    const { user, isUserConfirmed, isUserLive } = useAuth()
    const status = profileAccountsStatus({ isUserConfirmed, isUserLive })
    const id = searchParams.get(SAVED_ACCOUNT_PARAM)
    return useMemo<SavedAccountParam>(() => {
        if (!id) return { status: 'ready', account: null }
        if (status !== 'ready') return { status }
        const account = ((user?.accounts ?? []) as unknown as Account[]).find((acc) => acc.id === id)
        return { status, account: account && isUsableSavedAccount(account) ? account : null }
    }, [id, user, status])
}
