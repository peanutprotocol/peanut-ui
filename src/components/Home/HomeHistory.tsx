'use client'

import TransactionCard from '@/components/TransactionDetails/TransactionCard'
import { Section } from '@/components/0_Bruddle/Section'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { SkeletonList } from '@/components/0_Bruddle/SkeletonList'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { type HistoryEntry, useTransactionHistory } from '@/hooks/useTransactionHistory'
import { useTransactionDetailsDrawer } from '@/hooks/useTransactionDetailsDrawer'
import type { IntentKind } from '@/components/TransactionDetails/strategies/registry'
import { useWebSocket } from '@/hooks/useWebSocket'
import * as Sentry from '@sentry/nextjs'
import { useAuth } from '@/context/authContext'
import { useQueryClient } from '@tanstack/react-query'
import { TRANSACTIONS } from '@/constants/query.consts'
import { useTranslations } from 'next-intl'
import { useHomeVisible } from '@/features/home/useHomeVisible'
import { HomeMotion } from '@/components/Global/AppShell/motion'
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { twMerge } from '@/utils/tw'
import { getCardPosition } from '../Global/Card/card.utils'
import EmptyState from '../Global/EmptyStates/EmptyState'
import { KycStatusItem, isKycStatusItem, type KycHistoryEntry } from '../Kyc/KycStatusItem'
import { buildKycHistoryEntry } from '@/utils/kyc-grouping.utils'
import { useWallet } from '@/hooks/wallet/useWallet'
import { BadgeStatusItem } from '@/components/Badges/BadgeStatusItem'
import { isUnrevealedWrappedBadge } from '@/components/Badges/badgeCelebration.utils'
import { isBadgeHistoryItem, type BadgeHistoryEntry } from '@/components/Badges/badge.types'
import { useUserInteractions } from '@/hooks/useUserInteractions'
import { completeHistoryEntry } from '@/utils/history.utils'
import { RECENT_ACTIVITY_FETCH_LIMIT, RECENT_ACTIVITY_LIMIT, upsertEntryByUuid } from './homeHistory.utils'
import { formatUnits } from 'viem'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { ActivityHeading } from './ActivityHeading'
import { displayableBadges } from '@/constants/badges.consts'
import { VerificationActivityRow } from '@/features/home/components/VerificationActivityRow'
import { useVerificationActivityRows } from '@/features/home/useVerificationActivityRows'
import {
    isVerificationActivityEntry,
    mergeVerificationRows,
    type VerificationActivityEntry,
} from '@/features/home/verificationActivityEntry'

/** Kinds that affect the user's wallet balance. Hoisted to module scope to avoid re-allocation. */
const BALANCE_AFFECTING_KINDS: ReadonlySet<IntentKind> = new Set<IntentKind>([
    'DIRECT_TRANSFER',
    'CRYPTO_DEPOSIT',
    'CRYPTO_WITHDRAW',
    'OFFRAMP',
    'ONRAMP',
    'SEND_LINK',
    'PERK_REWARD',
])

/**
 * component to display a preview of the most recent transactions on the home page.
 */
const HomeHistory = ({
    username,
    onHome = false,
    hideTxnAmount = false,
    hideEmptyState = false,
    activityAction,
}: {
    username?: string
    onHome?: boolean
    hideTxnAmount?: boolean
    /** when true, hides the "No activity yet" empty state (pre-activation users) but still shows history if exists */
    hideEmptyState?: boolean
    activityAction?: React.ReactNode
}) => {
    const t = useTranslations('home.history')
    const tCommon = useTranslations('common')
    const { user } = useAuth()
    // one `?tx=` subscription for the whole widget — rows are memo'd and get
    // isSelected/open/close as props (see useTransactionDetailsDrawer)
    const { isTransactionSelected, openTransactionDetails, closeTransactionDetails } = useTransactionDetailsDrawer()
    const isLoggedIn = !!user?.user.userId || false
    // Only filter when user is requesting for some different user's history
    const filterMutualTxs = username !== user?.user.username
    const {
        data: historyData,
        isLoading,
        isError,
        error,
        refetch,
    } = useTransactionHistory({
        mode: 'latest',
        limit: RECENT_ACTIVITY_FETCH_LIMIT,
        username,
        filterMutualTxs,
        enabled: isLoggedIn,
    })
    // check if the username is the same as the current user
    const { fetchBalance } = useWallet()
    const queryClient = useQueryClient()
    const { fetchUser } = useAuth()
    const isViewingOwnHistory = useMemo(
        () => (isLoggedIn && !username) || (isLoggedIn && username === user?.user.username),
        [isLoggedIn, username, user?.user.username]
    )
    // Pull /card response to derive the synthetic "card unlocked" history
    // entry. Mirrors how kyc derives from user state. Only meaningful when
    // viewing your own history.
    // The card-unlock row gates on an ACTUALLY-issued card, not mere access.
    // Same query key the wallet already loads on home → cache read, no extra
    // fetch. Card *access* (skip badge / admin grant) is held by ~33% of
    // users who never got a card; only an issued card means they got through.

    // WebSocket for real-time updates.
    //
    // Always subscribe to the SIGNED-IN user's own channel, never the `username`
    // prop. On a public profile that prop is the profile owner, and this used to
    // open a socket on their channel — which streamed their charge activity and
    // KYC state to whoever was looking. The socket is now authenticated and the
    // server rejects a channel that isn't yours, so passing someone else's
    // username would simply fail to connect.
    //
    // The list itself is unaffected: it still comes from useTransactionHistory
    // above, keyed on `username` with filterMutualTxs, which is what makes a
    // profile show transactions mutual to the viewer.
    const { historyEntries: wsHistoryEntries } = useWebSocket({
        username: user?.user.username ?? undefined,
        onHistoryEntry: useCallback(
            (entry: HistoryEntry) => {
                const kind = entry.extraData?.kind as IntentKind | undefined
                const status = entry.status?.toUpperCase()
                const isCompleted = status === 'COMPLETED' || (kind === 'ONRAMP' && status === 'PAYMENT_PROCESSED')
                const isBalanceAffecting = !!kind && BALANCE_AFFECTING_KINDS.has(kind) && isCompleted

                if (isBalanceAffecting || (kind === 'P2P_REQUEST_FULFILL' && isCompleted)) {
                    fetchBalance()
                }
                // Any history-entry event invalidates the cached transactions
                // query, so the Activity widget refetches immediately instead
                // of waiting up to 30s tanstack staleTime. Covers OFFRAMP /
                // ONRAMP / SEND_LINK / SEND_LINK_CLAIM / DIRECT_SEND / DEPOSIT
                // / WITHDRAW / PERK_REWARD / etc — every WS-broadcast event.
                queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            },
            [fetchBalance, queryClient]
        ),
        onKycStatusUpdate: useCallback(
            async (newStatus: string) => {
                // refetch user data when kyc status changes so the status item appears immediately
                console.log('KYC status updated via WebSocket:', newStatus)
                await fetchUser()
            },
            [fetchUser]
        ),
        onSumsubKycStatusUpdate: useCallback(
            async (newStatus: string) => {
                console.log('Sumsub KYC status updated via WebSocket:', newStatus)
                await fetchUser()
            },
            [fetchUser]
        ),
    })

    // Live entries only belong in the list when the list IS the signed-in
    // user's. The socket is now always our OWN channel, so on someone else's
    // profile `wsHistoryEntries` are the VIEWER's transactions — merging them
    // would inject them into the profile owner's history.
    const liveEntries = useMemo(
        () => (isViewingOwnHistory ? wsHistoryEntries : []),
        [isViewingOwnHistory, wsHistoryEntries]
    )

    // Keep the fetched headroom for settlement checks. A verification row can displace a payment
    // from the five displayed rows without changing the payment.
    const [recentEntries, setRecentEntries] =
        useState<Array<HistoryEntry | KycHistoryEntry | BadgeHistoryEntry | VerificationActivityEntry>>()
    const combinedEntries = useMemo(() => recentEntries?.slice(0, RECENT_ACTIVITY_LIMIT) ?? [], [recentEntries])

    // get all the user ids from the combined entries to check for interactions
    const userIds = useMemo(() => {
        if (!combinedEntries.length) return []
        return Array.from(
            new Set(
                combinedEntries
                    .map((entry) => {
                        if (isKycStatusItem(entry) || isBadgeHistoryItem(entry) || isVerificationActivityEntry(entry))
                            return null
                        if (entry.userRole === 'SENDER') return entry.recipientAccount.userId
                        if (entry.userRole === 'RECIPIENT') return entry.senderAccount?.userId
                        return null
                    })
                    .filter((userId) => userId) as string[]
            )
        )
    }, [combinedEntries])

    // fetch the interaction status for the user ids
    const { interactions } = useUserInteractions(userIds)
    // after the first payment, a wait or a refusal is one Activity row at its own time (TASK-25133)
    const verificationRows = useVerificationActivityRows(isViewingOwnHistory)
    const memory = useContext(HomeMotion)
    const isVisible = useHomeVisible()
    const [arrival, setArrival] = useState<string>()

    useEffect(() => {
        if (!isLoading && historyData?.entries) {
            let cancelled = false

            // Process entries asynchronously to handle completeHistoryEntry
            const processEntries = async () => {
                // Start with the fetched entries
                const entries: Array<HistoryEntry | KycHistoryEntry | BadgeHistoryEntry | VerificationActivityEntry> = [
                    ...historyData.entries,
                ]

                // inject badge entries using user's badges (newest first) and earnedAt chronology
                // filter out beta tester badge — it creates confusing first impressions for new users
                if (isViewingOwnHistory) {
                    const badges = displayableBadges(user?.user?.badges ?? []).filter(
                        (b) => b.code !== 'BETA_TESTER' && !isUnrevealedWrappedBadge(b.code, user?.user?.userId)
                    )
                    badges.forEach((b) => {
                        if (!b.earnedAt) return
                        entries.push({
                            isBadge: true,
                            uuid: b.id ?? b.code,
                            timestamp: new Date(b.earnedAt).toISOString(),
                            code: b.code,
                            name: b.name,
                            description: b.description ?? undefined,
                            shareLine: b.shareLine,
                            iconUrl: b.iconUrl ?? undefined,
                        })
                    })
                }

                // The socket prepends updates. When two carry the same payment time,
                // apply the later message last so an old pending row cannot erase settlement.
                const sortedWsEntries = [...liveEntries]
                    .reverse()
                    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())

                // Process WebSocket entries through completeHistoryEntry to format amounts correctly
                for (const wsEntry of sortedWsEntries) {
                    // Check cancellation before processing each entry
                    if (cancelled) return

                    let completedEntry
                    try {
                        completedEntry = await completeHistoryEntry(wsEntry)
                    } catch (error) {
                        console.error('[HomeHistory] Failed to process WebSocket entry:', error)
                        Sentry.captureException(error, {
                            tags: { feature: 'websocket-home-history' },
                            extra: { entryType: wsEntry.type, entryUuid: wsEntry.uuid },
                        })

                        // Fallback: Use raw entry with proper amount formatting
                        let fallbackAmount = wsEntry.amount.toString()

                        if (wsEntry.extraData?.kind === 'CRYPTO_DEPOSIT' && wsEntry.extraData?.blockNumber) {
                            try {
                                fallbackAmount = formatUnits(BigInt(wsEntry.amount), PEANUT_WALLET_TOKEN_DECIMALS)
                            } catch (formatError) {
                                console.error('[HomeHistory fallback] Failed to format deposit amount:', formatError)
                                fallbackAmount = '0.00' // Safer than showing wei
                            }
                        }

                        completedEntry = {
                            ...wsEntry,
                            timestamp: new Date(wsEntry.timestamp),
                            extraData: {
                                ...wsEntry.extraData,
                                usdAmount: fallbackAmount,
                            },
                        }
                    }

                    upsertEntryByUuid(entries, completedEntry)
                }

                // add the single identity-verification row (provider-agnostic)
                if (isViewingOwnHistory && user) {
                    const kycEntry = buildKycHistoryEntry(user)
                    if (kycEntry) entries.push(kycEntry)
                }

                // Check cancellation before setting state
                if (cancelled) return

                setRecentEntries(
                    mergeVerificationRows(entries, verificationRows, { limit: RECENT_ACTIVITY_FETCH_LIMIT })
                )
            }

            processEntries()

            // Cleanup function to prevent state updates after unmount
            return () => {
                cancelled = true
            }
        }
        return undefined
    }, [historyData, liveEntries, user, isLoading, isViewingOwnHistory, verificationRows])

    // Memoize per-row drawer projection — `mapTransactionDataForDrawer`
    // dispatches a strategy + builds derived view-model state per call;
    // without this memo each rendered row recomputes on every parent
    // rerender (websocket tick, hover, etc.).
    const pendingRequests = useMemo(() => {
        if (!combinedEntries.length) return []
        return combinedEntries.filter(
            (entry): entry is HistoryEntry =>
                !isKycStatusItem(entry) &&
                !isBadgeHistoryItem(entry) &&
                !isVerificationActivityEntry(entry) &&
                String(entry.type) === 'REQUEST' &&
                entry.userRole === 'SENDER' &&
                entry.status === 'NEW'
        )
    }, [combinedEntries])

    const drawerByUuid = useMemo(() => {
        const m = new Map<string, ReturnType<typeof mapTransactionDataForDrawer>>()
        for (const item of recentEntries ?? []) {
            if (isKycStatusItem(item) || isBadgeHistoryItem(item) || isVerificationActivityEntry(item)) continue
            if (!m.has(item.uuid)) m.set(item.uuid, mapTransactionDataForDrawer(item))
        }
        return m
    }, [recentEntries])

    // Use the same mapped status as the receipt. A settled bank deposit can say PAYMENT_PROCESSED.
    useLayoutEffect(() => {
        if (!onHome || !isVisible || !memory || !isViewingOwnHistory || isLoading || isError || !recentEntries) {
            setArrival(undefined)
            return
        }
        const seen = new Set<string>()
        for (const [id, row] of drawerByUuid) {
            if (row.transactionDetails.status === 'completed') seen.add(id)
        }
        const visible = combinedEntries.map((row) => row.uuid).filter((id) => seen.has(id))
        // A pending deposit can settle below a newer payment.
        const previous = memory.activity
        const first = previous && visible.find((id) => !previous.has(id))
        // A refresh may drop a settled payment and bring it back. Keep at most two pages of IDs.
        for (const id of previous ?? []) {
            if (seen.size >= 2 * RECENT_ACTIVITY_FETCH_LIMIT) break
            seen.add(id)
        }
        memory.activity = seen
        setArrival((current) => first ?? (current && visible.includes(current) ? current : undefined))
    }, [
        onHome,
        isVisible,
        memory,
        isViewingOwnHistory,
        isLoading,
        isError,
        recentEntries,
        combinedEntries,
        drawerByUuid,
    ])

    useLayoutEffect(() => {
        if (!arrival) return
        const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
        const clear = () => setArrival(undefined)
        if (!preference || preference.matches) return clear()
        preference.addEventListener('change', clear)
        return () => preference.removeEventListener('change', clear)
    }, [arrival])

    const activityHeader = !isViewingOwnHistory ? (
        <h2 className="text-heading-card text-foreground-primary">{t('latestTransactions')}</h2>
    ) : (
        <ActivityHeading action={activityAction} />
    )

    // show loading state
    if (isLoading) {
        // a pre-activation user usually has no activity: 5 rows that then vanish would shrink the page
        if (hideEmptyState && isViewingOwnHistory) return null
        // the loaded header and spacing, so the rows do not drop when data lands; the link works before it does
        return (
            <div
                className={twMerge('mx-auto space-y-3 w-full md:space-y-3 md:max-w-2xl', isLoggedIn ? 'pb-4' : 'pb-0')}
            >
                {activityHeader}
                <SkeletonList count={5} body trailing />
            </div>
        )
    }

    // show error state
    if (isError) {
        const isNetworkError =
            error instanceof Error &&
            (error.name === 'ServiceUnavailableError' ||
                error.name === 'ConnectionTimeoutError' ||
                (typeof navigator !== 'undefined' && !navigator.onLine))
        // Network timeouts are already captured at the fetch layer — don't
        // re-report them here (and not on every re-render). Only surface
        // genuinely unexpected errors to Sentry.
        if (!isNetworkError) {
            console.error(error)
            Sentry.captureException(error)
        }
        // a failed refresh lands here too: the saved rows give way to this card (Kush, 29 Dec)
        return (
            <Section title={t('activity')} className="mx-auto mt-6 w-full gap-3 md:max-w-2xl">
                <EmptyState
                    icon="alert"
                    iconColor="red"
                    title={isNetworkError ? t('networkErrorTitle') : t('errorTitle')}
                    description={isNetworkError ? t('networkErrorDescription') : t('errorDescription')}
                    cta={
                        <LinkButton onClick={() => void refetch()} data-testid="home-history-retry">
                            {tCommon('tryAgain')}
                        </LinkButton>
                    }
                />
            </Section>
        )
    }

    // check source data directly — combinedEntries lags behind due to async processing
    const hasSourceEntries = (historyData?.entries?.length ?? 0) > 0 || liveEntries.length > 0

    // Synthetic entries (KYC region rows, card-unlock) live in
    // combinedEntries but NOT in source-side historyData/wsHistoryEntries.
    // Without this, a user whose only activity is "card unlocked" sees
    // their unlock row suppressed by the hide-empty guard on /home.
    const hasSyntheticEntries = combinedEntries.length > 0

    // hide empty activity for pre-activation users when there's genuinely nothing
    if (!isLoading && !hasSourceEntries && !hasSyntheticEntries && hideEmptyState && isViewingOwnHistory) {
        return null
    }

    // show empty state UI if no processed entries yet (but source data may still be processing)
    if (!isLoading && !combinedEntries.length && !hasSourceEntries) {
        return (
            <Section className="mx-auto mt-6 w-full gap-3 md:max-w-2xl">
                {isViewingOwnHistory && activityAction ? (
                    <ActivityHeading action={activityAction} />
                ) : (
                    <h2 className="text-heading-card text-foreground-primary">{t('activity')}</h2>
                )}
                {isViewingOwnHistory &&
                    user &&
                    (() => {
                        const kycEntry = buildKycHistoryEntry(user)
                        return kycEntry ? (
                            <div className="space-y-3">
                                <KycStatusItem position="solo" />
                            </div>
                        ) : (
                            <EmptyState
                                icon="txn-off"
                                title={t('noActivityTitle')}
                                description={t('emptyDescription')}
                            />
                        )
                    })()}

                {!isViewingOwnHistory && (
                    <EmptyState icon="txn-off" title={t('noTransactionsTitle')} description={t('emptyDescription')} />
                )}
            </Section>
        )
    }

    return (
        <div className={twMerge('mx-auto space-y-3 w-full md:space-y-3 md:max-w-2xl', isLoggedIn ? 'pb-4' : 'pb-0')}>
            {/* link to the full history page */}
            {pendingRequests.length > 0 && (
                <>
                    <h2 className="text-heading-card text-foreground-primary">{t('pendingTransactions')}</h2>
                    <div className="h-full w-full">
                        {/* map over the latest entries and render transactioncard */}
                        {pendingRequests.map((item, index) => {
                            const { transactionDetails, transactionCardType } =
                                drawerByUuid.get(item.uuid) ?? mapTransactionDataForDrawer(item)

                            // determine card position for styling (first, middle, last, single)
                            const position = getCardPosition(index, pendingRequests.length)

                            return (
                                <TransactionCard
                                    key={item.uuid}
                                    type={transactionCardType}
                                    name={transactionDetails.userName}
                                    amount={Number(transactionDetails.amount)}
                                    status={transactionDetails.status}
                                    initials={transactionDetails.initials}
                                    transaction={transactionDetails}
                                    position={position}
                                    isPending={true}
                                    haveSentMoneyToUser={transactionDetails.haveSentMoneyToUser}
                                    hideTxnAmount={hideTxnAmount}
                                    isSelected={isTransactionSelected(transactionDetails.id)}
                                    onOpen={openTransactionDetails}
                                    onClose={closeTransactionDetails}
                                />
                            )
                        })}
                    </div>
                </>
            )}
            {activityHeader}
            {/* container for the transaction cards */}
            <div
                className="h-full w-full"
                onAnimationEnd={(event) => {
                    if (event.animationName === 'app-arrival') setArrival(undefined)
                }}
            >
                {/* map over the latest entries and render transactioncard */}
                {combinedEntries.map((item, index) => {
                    const position = getCardPosition(index, combinedEntries.length)

                    // Render the identity-verification status row when it's its turn in the
                    // sorted list. KycStatusItem self-sources its status from
                    // useIdentityVerification() — the entry is just a timeline marker.
                    if (isKycStatusItem(item)) {
                        return <KycStatusItem key={item.uuid} position={position} />
                    }

                    if (isVerificationActivityEntry(item)) {
                        return <VerificationActivityRow key={item.uuid} row={item.row} position={position} />
                    }

                    // render badge milestone entries
                    if (isBadgeHistoryItem(item)) {
                        return <BadgeStatusItem key={item.uuid} position={position} entry={item} />
                    }

                    const { transactionDetails, transactionCardType } =
                        drawerByUuid.get(item.uuid) ?? mapTransactionDataForDrawer(item)

                    const haveSentMoneyToUser =
                        item.userRole === 'SENDER'
                            ? item.recipientAccount.userId
                                ? interactions[item.recipientAccount.userId]
                                : false
                            : item.senderAccount?.userId
                              ? interactions[item.senderAccount.userId]
                              : false

                    return (
                        <TransactionCard
                            key={item.uuid}
                            arriving={arrival === item.uuid && transactionDetails.status === 'completed'}
                            type={transactionCardType}
                            name={transactionDetails.userName}
                            amount={Number(transactionDetails.amount)}
                            status={transactionDetails.status}
                            initials={transactionDetails.initials}
                            transaction={transactionDetails}
                            position={position}
                            haveSentMoneyToUser={haveSentMoneyToUser}
                            hideTxnAmount={hideTxnAmount}
                            isSelected={isTransactionSelected(transactionDetails.id)}
                            onOpen={openTransactionDetails}
                            onClose={closeTransactionDetails}
                        />
                    )
                })}
            </div>
        </div>
    )
}

export default HomeHistory
