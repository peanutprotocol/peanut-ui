'use client'

import { useIsMutating } from '@tanstack/react-query'
import { BALANCE_DECREASE } from '@/constants/query.consts'
import { showWrappedEntry } from '@/features/wrapped/season'
import { useAuth } from '@/context/authContext'
import { useClaimBankFlow } from '@/context/ClaimBankFlowContext'
import { useActivationStatus } from '@/hooks/useActivationStatus'
import { useCardInfo } from '@/hooks/useCardInfo'
import { useVerification } from '@/hooks/useVerification'
import { useWallet } from '@/hooks/wallet/useWallet'
import { useEffect } from 'react'
import { useAccount, useDisconnect } from 'wagmi'
import { useBalanceVisibility } from './useBalanceVisibility'

/**
 * flow hook for the home page — owns every behaviour so the page and views
 * stay dumb (same model as features/payments/flows/semantic-request).
 */
export function useHomeFlow() {
    const {
        address,
        totalBalance,
        spendableBalanceState,
        isFetchingSpendableBalance,
        isSpendableBalanceStale,
        isSpendableBalanceReady,
        isSpendableBalanceSettled,
        retryBalance,
    } = useWallet()
    // A send can write an optimistic debit before either wallet read starts.
    const pendingSpends = useIsMutating({ mutationKey: [BALANCE_DECREASE] })
    const { user, isFetchingUser, isUserConfirmed, isUserLive, fetchUser } = useAuth()
    const { isActivated, onboarding, isOnboardingComplete } = useActivationStatus()
    const { identityVerified: isIdentityVerified } = useVerification()
    const { resetFlow: resetClaimBankFlow } = useClaimBankFlow()
    const { isConnected: isWagmiConnected } = useAccount()
    const { disconnect: disconnectWagmi } = useDisconnect()

    // fire-and-forget: warms the card-info cache so /card mounts fast.
    // return values intentionally unused — only the fetch side effect matters.
    useCardInfo()

    const username = user?.user.username
    const userId = user?.user.userId
    const { isBalanceHidden, toggleBalanceVisibility } = useBalanceVisibility(userId)
    const isPageLoading = isFetchingUser && !username

    // re-fetch user on mount to pick up activation status changes (e.g. after qr payment)
    useEffect(() => {
        fetchUser()
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    // landing on home resets any in-progress money flows. (The withdraw flow
    // no longer needs a reset here: its provider is scoped to /withdraw and
    // unmounts on exit — TASK-21816.)
    useEffect(() => {
        resetClaimBankFlow()
    }, [resetClaimBankFlow])

    // always reset external wallet connection on home page
    useEffect(() => {
        if (isWagmiConnected) {
            disconnectWagmi()
        }
    }, [isWagmiConnected, disconnectWagmi])

    const isBalanceUnavailable =
        spendableBalanceState?.status === 'unavailable' ||
        (spendableBalanceState?.status === 'stale' && spendableBalanceState.failed)
    const isBalanceRetrying =
        (spendableBalanceState?.status === 'unavailable' || spendableBalanceState?.status === 'stale') &&
        spendableBalanceState.isRetrying

    return {
        address,
        isPageLoading,
        isUserConfirmed,
        isUserLive,
        username,
        userId,
        showWrapped: showWrappedEntry(user?.user.createdAt),
        isActivated,
        onboarding,
        isIdentityVerified,
        isOnboardingComplete,
        totalBalance,
        isFetchingSpendableBalance,
        isSpendableBalanceStale,
        isBalanceUnavailable,
        isBalanceRetrying,
        retryBalance,
        isSpendableBalanceReady,
        isBalanceSettled: isSpendableBalanceSettled && pendingSpends === 0,
        isBalanceHidden,
        toggleBalanceVisibility,
    }
}
