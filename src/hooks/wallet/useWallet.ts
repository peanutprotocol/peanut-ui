'use client'

import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import * as peanutInterfaces from '@/interfaces/peanut-sdk-types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHydrationSnapshot } from '@/utils/native-platform'
import { useIsFetching } from '@tanstack/react-query'
import { formatUnits, type Address } from 'viem'
import { useZeroDev } from '../useZeroDev'
import { useAuth } from '@/context/authContext'
import { AccountType } from '@/interfaces/interfaces'
import { useBalance } from './useBalance'
import { useBalanceRecheck } from './useBalanceRecheck'
import { useSendMoney as useSendMoneyMutation } from './useSendMoney'
import { useRainCardOverview, RAIN_CARD_OVERVIEW_QUERY_KEY } from '../useRainCardOverview'
import {
    computeAvailableSpendable,
    inTransitCentsToShow,
    rainCentsToUsdcUnits,
    isAmountWithinBalance,
    isRainBalanceKnown,
    formatUsdcBalance,
} from '@/utils/balance.utils'
import { useSpendBundle, type SpendBundleInput } from './useSpendBundle'
import { toUserOpCalls } from './userOpCalls'
import type { SpendStrategy } from './spendPreflight'
import type { RainCollateralKind } from '@/services/rain'
import { isDemoMode } from '@/utils/demo'
import { peekActiveFixture } from '@/dev/fixtures/active'
import { useDemoBalanceUnits } from '@/utils/demo-balance'
import { readLastKnownSpendable, writeLastKnownSpendable } from './lastKnownSpendable'
import { resolveSpendableBalanceState, type SpendableBalanceState } from './spendableBalanceState'

type OwnedSpendable = { owner: string | undefined; value: bigint }

type SendTransactionsOptions = {
    chainId?: string
    /**
     * Total USDC (token smallest units) the bundle needs available on the
     * smart account for its calls to succeed. When set, the kernel UserOp
     * is prepended with a Rain collateral withdraw if the smart-account
     * balance is short but the user's spendable total covers it.
     *
     * Omit for flows that don't move user USDC (e.g., fund recovery from
     * another chain) — legacy behaviour is preserved.
     */
    requiredUsdcAmount?: bigint
    /**
     * Final recipient when the spend is a plain transfer that collateral-only
     * routing could serve (no intermediate kernel calls needed). Omit for
     * approve+deposit-style flows.
     */
    recipient?: Address
    /** User-semantic kind for history categorization. Required whenever
     *  `requiredUsdcAmount` is set (i.e. the bundle may touch Rain collateral). */
    kind?: RainCollateralKind
    onStrategyDecided?: (strategy: Exclude<SpendStrategy, 'insufficient'>) => void
    /** See SpendBundleInput.onBroadcast. Only on the requiredUsdcAmount path. */
    onBroadcast?: SpendBundleInput['onBroadcast']
    /** See SpendBundleInput.warm. Only on the requiredUsdcAmount path. */
    warm?: SpendBundleInput['warm']
    /** See SpendBundleInput.onPrepared. Only on the requiredUsdcAmount path. */
    onPrepared?: SpendBundleInput['onPrepared']
    /** See SpendBundleInput.prepared. Only on the requiredUsdcAmount path. */
    prepared?: SpendBundleInput['prepared']
    /** See SpendBundleInput.gate. Only on the requiredUsdcAmount path. */
    gate?: SpendBundleInput['gate']
}

export const useWallet = () => {
    const { address, isKernelClientReady, handleSendUserOpEncoded } = useZeroDev()
    const { user } = useAuth()

    // check if address matches user's wallet address
    const userAddress = user?.accounts.find((account) => account.type === AccountType.PEANUT_WALLET)?.identifier

    // signing / spending still require a validated kernel address that matches the profile
    const isAddressReady = !!address && !!userAddress && userAddress.toLowerCase() === address.toLowerCase()
    const hasAddressMismatch = !!address && !!userAddress && userAddress.toLowerCase() !== address.toLowerCase()
    // Read-only balance lookup uses the authenticated profile's wallet address as soon as
    // it is loaded (unless a mismatched kernel address is present), so a slow or failed
    // ZeroDev kernel init cannot silence balance reads for up to 60s.
    const balanceAddress = userAddress && !hasAddressMismatch ? (userAddress as Address) : undefined

    // Dev-only diagnostic: if signing/balance is blocked even though the user
    // has loaded, log WHY once so an address mismatch or missing wallet row
    // surfaces immediately.
    const loggedReasonRef = useRef<string | null>(null)
    useEffect(() => {
        if (process.env.NODE_ENV === 'production') return
        if (!user?.user?.userId) return // user still loading — don't log yet
        if (isAddressReady) {
            loggedReasonRef.current = null
            return
        }
        const reason = !address
            ? 'kernel address undefined (useZeroDev not ready or kernel init failed)'
            : !userAddress
              ? "no PEANUT_WALLET account in user.accounts (BE didn't return it)"
              : `address mismatch: kernel=${address} db=${userAddress}`
        if (loggedReasonRef.current !== reason) {
            console.warn('[useWallet] wallet address not ready for signing. reason:', reason)
            loggedReasonRef.current = reason
        }
    }, [address, userAddress, isAddressReady, user?.user?.userId])

    // Use TanStack Query for auto-refreshing balance
    const {
        data: balanceFromQuery,
        isLoading: isFetchingBalance,
        isFetching: isSmartQueryFetching,
        isError: isSmartBalanceError,
        errorUpdatedAt: smartErrorUpdatedAt = 0,
        dataUpdatedAt: smartDataUpdatedAt = 0,
        refetch: refetchBalance,
    } = useBalance(balanceAddress)

    // Rain collateral overview — loaded here so `sendTransactions` can consult
    // the current `spendingPower` when callers opt into collateral top-up.
    const {
        overview: rainOverview,
        error: rainOverviewError,
        isFetching: isRainQueryFetching,
        errorUpdatedAt: rainErrorUpdatedAt = 0,
        dataUpdatedAt: rainDataUpdatedAt = 0,
        refetch: refetchRainOverview,
    } = useRainCardOverview()

    // Mutation for sending money with optimistic updates
    const sendMoneyMutation = useSendMoneyMutation({ address: address as Address | undefined })
    const { spend: spendBundle } = useSpendBundle()

    const sendMoney = useCallback(
        async (
            toAddress: Address,
            amountInUsd: string,
            options?: {
                kind?: RainCollateralKind
                chargeId?: string
                unlockHoldId?: string
                fundsIntentId?: string
                onBroadcast?: SpendBundleInput['onBroadcast']
            }
        ) => {
            const result = await sendMoneyMutation.mutateAsync({
                toAddress,
                amountInUsd,
                kind: options?.kind,
                chargeId: options?.chargeId,
                unlockHoldId: options?.unlockHoldId,
                fundsIntentId: options?.fundsIntentId,
                onBroadcast: options?.onBroadcast,
            })
            // `strategy` lets same-chain callers distinguish "funds left the smart
            // account" (smart-only) from "funds left Rain collateral" (collateral-
            // only/mixed). Charge-backed callers should still recordPayment on
            // every strategy: collateral-only re-enters the backend's idempotent
            // trusted-completion path, and the others rely on it to complete the
            // charge — skipping it leaves the charge PENDING and the spend
            // invisible in Activity. (Mixed callers: only record a MINED tx
            // hash, never the bare userOp hash — see the withdraw page.)
            // `intentId` is the receipt handle for collateral/mixed spends —
            // `/receipt/<intentId>?kind=<IntentKind>`.
            return {
                userOpHash: result.userOpHash,
                txHash: result.txHash,
                receipt: result.receipt ?? null,
                strategy: result.strategy,
                intentId: result.intentId,
            }
        },
        [sendMoneyMutation]
    )

    const sendTransactions = useCallback(
        async (
            unsignedTxs: peanutInterfaces.IPeanutUnsignedTransaction[],
            optionsOrChainId?: SendTransactionsOptions | string
        ) => {
            const options: SendTransactionsOptions =
                typeof optionsOrChainId === 'string' ? { chainId: optionsOrChainId } : (optionsOrChainId ?? {})
            const chainId = options.chainId ?? PEANUT_WALLET_CHAIN.id.toString()
            // Only the spend path holds a gate or a prepared op: the plain op below would send past them.
            if (options.requiredUsdcAmount === undefined && (options.gate || options.prepared)) {
                throw new Error('sendTransactions: a gate or a prepared op needs requiredUsdcAmount')
            }

            const params = toUserOpCalls(unsignedTxs)

            // If caller told us how much USDC the kernel needs on-hand for these
            // calls, route through useSpendBundle so Rain collateral can top up
            // the smart account within the same UserOp when the balance is short.
            if (options.requiredUsdcAmount !== undefined) {
                const rainSpendingPower = rainCentsToUsdcUnits(rainOverview?.balance?.spendingPower)
                const result = await spendBundle({
                    requiredUsdcAmount: options.requiredUsdcAmount,
                    recipient: options.recipient,
                    subsequentCalls: params,
                    rainSpendingPower,
                    kind: options.kind ?? 'OTHER',
                    onStrategyDecided: options.onStrategyDecided,
                    onBroadcast: options.onBroadcast,
                    warm: options.warm,
                    onPrepared: options.onPrepared,
                    prepared: options.prepared,
                    gate: options.gate,
                })
                // `subsequentCalls` is non-empty here (we just passed `params`), so
                // the collateral-only branch inside useSpendBundle is never taken:
                // userOpHash is guaranteed defined, txHash is always undefined.
                if (!result.userOpHash) {
                    throw new Error('sendTransactions: unexpected collateral-only result')
                }
                return {
                    userOpHash: result.userOpHash,
                    receipt: result.receipt ?? null,
                    strategy: result.strategy,
                    intentId: result.intentId,
                }
            }

            // Legacy path — kernel UserOp, no Rain collateral involvement.
            const legacy = await handleSendUserOpEncoded(params, chainId)
            return { userOpHash: legacy.userOpHash, receipt: legacy.receipt }
        },
        [handleSendUserOpEncoded, spendBundle, balanceFromQuery, rainOverview]
    )

    // Legacy fetchBalance function for backward compatibility
    // now it just triggers a refetch of the tanstack query
    const fetchBalance = useCallback(async () => {
        if (!balanceAddress) {
            console.warn('Skipping fetch balance, wallet address not ready or does not match user address.')
            return
        }

        await refetchBalance()
    }, [balanceAddress, refetchBalance])

    // Refetch both balance legs in parallel (used by UI retry controls when a read fails).
    const retryBalance = useCallback(async () => {
        const tasks: Promise<unknown>[] = []
        if (balanceAddress) tasks.push(refetchBalance())
        if (refetchRainOverview) tasks.push(refetchRainOverview())
        await Promise.allSettled(tasks)
    }, [balanceAddress, refetchBalance, refetchRainOverview])

    // demo mode: mutable, persisted balance overlay (utils/demo-balance.ts) —
    // debited on each simulated send so the displayed balance updates and
    // survives relaunch.
    // Dev fixtures ride the same overlay: there is no kernel client to read a
    // real balance with, so the alternative is a balance skeleton that never
    // resolves.
    // peek, not ensure: this runs in the render body, and ensureActiveFixture
    // writes (sessionStorage + cookie). api-fetch does the promotion write.
    const demoMode = useHydrationSnapshot(
        () => isDemoMode() || !!peekActiveFixture(),
        () => false
    )
    const demoBalanceUnits = useDemoBalanceUnits()

    // The TanStack ['balance', address] query is the single owner (the redux
    // mirror it used to fall back on only ever echoed this same query —
    // TASK-21462). While the address gate is unresolved the balance is
    // undefined, which every downstream gate already treats as "loading",
    // never as headroom.
    const balance = demoMode ? demoBalanceUnits : balanceFromQuery

    // consider balance as fetching until: wallet address is known and query has resolved
    const isBalanceLoading = demoMode ? false : !balanceAddress || isFetchingBalance

    // Total spendable balance: smart-account balance + Rain collateral. What the
    // payment screens show, what useSpendBundle can route this instant, and what
    // every affordability gate runs on.
    const rawSpendableBalance = useMemo(() => {
        if (balance === undefined) return undefined
        return computeAvailableSpendable(balance, rainOverview?.balance?.spendingPower)
    }, [balance, rainOverview?.balance?.spendingPower])

    // The spendable total plus a card top-up on its way to Rain, for Home only.
    // Summed in cents before the clamp: a top-up pays a card debt first.
    const rawTotalBalance = useMemo(() => {
        if (balance === undefined) return undefined
        const card = rainOverview?.balance
        return computeAvailableSpendable(balance, (card?.spendingPower ?? 0) + inTransitCentsToShow(card, balance))
    }, [balance, rainOverview?.balance])

    // `/rain/cards` supplies BOTH Rain terms of the sum, so until it has answered
    // once, `rainCentsToUsdcUnits(undefined)` folds them to 0n — and a failed
    // fetch is indistinguishable from "no collateral". For a card user whose
    // funds were swept into collateral that renders a confident, wrong $0.
    // React Query keeps the last good data across a failed refetch, so this gate
    // only matters on a session's first load. Demo has no Rain call at all, so
    // its synthesized balance is always "ready".
    //
    // A response that arrived but couldn't read Rain (`balanceUnavailable` with
    // no balance to fall back on) is NOT ready either — summing its absent
    // spendingPower as 0 is exactly the $0 this guards against.
    const isRainReady = demoMode || isRainBalanceKnown(rainOverview)

    // The two inputs (smart-account + rain overview) refresh independently.
    // When both change at once (e.g. a card balance moving back to the wallet:
    // collateral goes down, smart goes up by the same amount), the queries settle at slightly
    // different times and the sum briefly shows a mid-state. Hold the last
    // "both-settled" value on-screen until both queries are idle again.
    const isSmartFetchingActive = useIsFetching({ queryKey: ['balance'] }) > 0
    const isRainFetchingActive = useIsFetching({ queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY] }) > 0
    const userId = user?.user?.userId
    const rechecking = useBalanceRecheck(userId)
    const anyFetching = isSmartFetchingActive || isRainFetchingActive || rechecking
    // Every in-memory hold is tagged with the user it belongs to: on an account
    // switch the previous user's number must neither paint for the next user nor
    // (via an equal total) suppress their cache write.
    const [stableSpendable, setStableSpendable] = useState<(OwnedSpendable & { total: bigint }) | undefined>(undefined)

    const stableForUser = stableSpendable?.owner === userId ? stableSpendable : undefined
    const [lastKnownSpendable, setLastKnownSpendable] = useState<OwnedSpendable | undefined>(undefined)
    useEffect(() => {
        const value = readLastKnownSpendable(userId)
        setLastKnownSpendable(value === undefined ? undefined : { owner: userId, value })
    }, [userId])
    const lastKnownForUser = lastKnownSpendable?.owner === userId ? lastKnownSpendable?.value : undefined

    // localStorage writes are synchronous disk I/O on native — only touch it when
    // the settled total actually moved, not on every 30s poll.
    const persistedSpendableRef = useRef<OwnedSpendable | undefined>(undefined)
    const rainBalanceUnavailable = !!rainOverview?.balanceUnavailable
    // TanStack Query v5 resets `isError` / `error` back to pending while refetching a
    // query that failed with no prior data. Compare `errorUpdatedAt > dataUpdatedAt` so
    // background or manual retries keep the explicit unavailable state on screen instead
    // of flashing back to a bare loading spinner.
    const smartReadFailed =
        Boolean(isSmartBalanceError) || (smartErrorUpdatedAt > 0 && smartErrorUpdatedAt > smartDataUpdatedAt)
    const rainReadFailed =
        Boolean(rainOverviewError) || (rainErrorUpdatedAt > 0 && rainErrorUpdatedAt > rainDataUpdatedAt)
    const queryFailed = !demoMode && (smartReadFailed || rainReadFailed)
    const hasReadError = queryFailed || (!demoMode && rainBalanceUnavailable)
    // A failed refetch leaves one old value in the query cache. Neither a
    // withdrawal nor a newly opened screen can use that pair as live funds.
    const availableSpendableBalance = hasReadError || rechecking ? undefined : rawSpendableBalance
    const isRetryingBalance = anyFetching || Boolean(isSmartQueryFetching) || Boolean(isRainQueryFetching)
    useEffect(() => {
        if (isRetryingBalance || !isRainReady || demoMode || hasReadError) return
        if (rawSpendableBalance === undefined || rawTotalBalance === undefined) return
        setStableSpendable((prev) =>
            prev !== undefined &&
            prev.owner === userId &&
            prev.value === rawSpendableBalance &&
            prev.total === rawTotalBalance
                ? prev
                : { owner: userId, value: rawSpendableBalance, total: rawTotalBalance }
        )
        // the spendable amount, not the total: payment screens fall back to this cache too
        const persisted = persistedSpendableRef.current
        if (persisted !== undefined && persisted.owner === userId && persisted.value === rawSpendableBalance) return
        persistedSpendableRef.current = { owner: userId, value: rawSpendableBalance }
        writeLastKnownSpendable(userId, rawSpendableBalance)
    }, [isRetryingBalance, isRainReady, rawSpendableBalance, rawTotalBalance, userId, demoMode, hasReadError])

    // The spendable amount and the total resolve from the same inputs, so they
    // always carry the same status and each holds its own both-settled value.
    const [spendableBalanceState, totalBalanceState] = useMemo(() => {
        const resolve = (liveTotal: bigint | undefined, stableTotal: bigint | undefined) =>
            resolveSpendableBalanceState({
                demoMode,
                // A newly mounted reader has no stable total yet. It must not show the mixed pair either.
                liveTotal: queryFailed || (!demoMode && isRetryingBalance) ? stableTotal : liveTotal,
                isRainKnown: isRainReady,
                hasReadError,
                stableTotal,
                lastKnownTotal: lastKnownForUser,
                isRetrying: isRetryingBalance,
            })
        return [
            resolve(rawSpendableBalance, stableForUser?.value),
            resolve(rawTotalBalance, stableForUser?.total),
        ] as const
    }, [
        demoMode,
        rawSpendableBalance,
        rawTotalBalance,
        queryFailed,
        isRainReady,
        hasReadError,
        stableForUser,
        lastKnownForUser,
        isRetryingBalance,
    ])

    const amountOf = (state: SpendableBalanceState) =>
        state.status === 'ready' || state.status === 'stale' ? state.amount : undefined
    const spendableBalance = amountOf(spendableBalanceState)
    const totalBalance = amountOf(totalBalanceState)
    const isSpendableBalanceLoading = spendableBalanceState.status === 'loading'
    const isSpendableBalanceStale = spendableBalanceState.status === 'stale'
    const isSpendableBalanceUnavailable = spendableBalanceState.status === 'unavailable'
    // True once `hasSufficientSpendableBalance` can give a real answer: both live
    // terms have arrived. The display cache plays no part, so a cached total on
    // screen never reads as spendable. Not `!isBalanceLoading`: a balance query
    // that failed with no data stops loading while the balance is still unknown.
    const isSpendableBalanceReady =
        isRainReady && availableSpendableBalance !== undefined && (demoMode || isAddressReady)
    // ready, and neither read is refetching: the raw sum cannot be a mid-move skew (money counted in
    // both the smart account and Rain). A "funded" decision waits for this; the gates do not.
    const isSpendableBalanceSettled = isSpendableBalanceReady && (demoMode || !isRetryingBalance)

    // formatted balance for display (e.g. "1,234.56"). Smart-account only —
    // use `formattedSpendableBalance` below for user-facing widgets that
    // should reflect total spendable (smart + Rain collateral). Returns '' when
    // unknown so an unreadable balance never renders as a confident "$0".
    const formattedBalance = useMemo(() => {
        if (balance === undefined) return ''
        return formatUsdcBalance(balance)
    }, [balance])

    // Total spendable (smart + Rain collateral) formatted for display. All
    // payment-input forms show THIS rather than the smart-only number — otherwise
    // a user with funds split across smart and collateral sees a smaller balance
    // than they actually have (2026-05-08 jotest097 report TASK-19573). Returns ''
    // when unknown or after a failed read so payment inputs never print a
    // confident "$0" or an unmarked stale cached balance (Home still renders the
    // dimmed cached amount from `spendableBalance` + `spendableBalanceState`).
    const formattedSpendableBalance = useMemo(() => {
        if (spendableBalance === undefined) return ''
        if (spendableBalanceState.status === 'stale' && spendableBalanceState.failed) return ''
        return formatUsdcBalance(spendableBalance)
    }, [spendableBalance, spendableBalanceState])

    // The live spendable total as a plain number, for the amount inputs whose
    // balance row fills in "everything" (AmountInput's balanceFillAmount).
    // Disabled (undefined) until both live reads succeed so payment inputs never
    // offer a cached or failed-read balance as a clickable full-balance fill.
    const spendableBalanceDecimal = useMemo(() => {
        if (spendableBalanceState.status !== 'ready') return undefined
        return Number(formatUnits(spendableBalanceState.amount, PEANUT_WALLET_TOKEN_DECIMALS))
    }, [spendableBalanceState])

    // STRICT affordability gate on the LIVE total (never the cached display
    // value). Used by the features/payments flows, which createCharge before
    // spending. Fail-late flows (send-link, qr-pay, withdraw) instead gate on the
    // displayed `spendableBalance` directly via isAmountWithinBalance. Logic is
    // the pure, unit-tested isAmountWithinBalance.
    const hasSufficientSpendableBalance = useCallback(
        (amountUsd: string | number): boolean => isAmountWithinBalance(amountUsd, availableSpendableBalance),
        [availableSpendableBalance]
    )

    return {
        address: isAddressReady ? address : undefined, // populate address only if it is validated and matches the user's wallet address
        balance,
        spendableBalance,
        /** what Home shows: `spendableBalance` plus a card top-up in transit. Never gate or fill a payment with it */
        totalBalance,
        spendableBalanceDecimal,
        /** the LIVE spendable total that `hasSufficientSpendableBalance` gates on; undefined until both terms read */
        availableSpendableBalance,
        formattedBalance,
        formattedSpendableBalance,
        hasSufficientSpendableBalance,
        isConnected: isKernelClientReady,
        sendTransactions,
        sendMoney,
        fetchBalance,
        retryBalance,
        spendableBalanceState,
        isFetchingBalance: isBalanceLoading,
        isFetchingSpendableBalance: isSpendableBalanceLoading,
        isSpendableBalanceStale,
        isSpendableBalanceUnavailable,
        isSpendableBalanceReady,
        isSpendableBalanceSettled,
    }
}
