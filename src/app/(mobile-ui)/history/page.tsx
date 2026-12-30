'use client'

import { useHydrationSnapshot } from '@/utils/native-platform'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Skeleton } from '@/components/0_Bruddle/Skeleton'
import { SkeletonList } from '@/components/0_Bruddle/SkeletonList'
import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import NoDataEmptyState from '@/components/Global/EmptyStates/NoDataEmptyState'
import NavHeader from '@/components/Global/NavHeader'
import { NAV_CIRCLE_BUTTON_CLASSES } from '@/components/Global/NavHeader/navHeader.consts'
import { Icon } from '@/components/Global/Icons/Icon'
import { KycStatusItem } from '@/components/Kyc/KycStatusItem'
import TransactionCard from '@/components/TransactionDetails/TransactionCard'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { useTransactionHistory } from '@/hooks/useTransactionHistory'
import { useTransactionDetailsDrawer } from '@/hooks/useTransactionDetailsDrawer'

import { DateGroup, getDateGroup, getDateGroupKey } from '@/utils/dateGrouping.utils'
import * as Sentry from '@sentry/nextjs'
import { isKycStatusItem, type KycHistoryEntry } from '@/components/Kyc/KycStatusItem'
import { buildKycHistoryEntry } from '@/utils/kyc-grouping.utils'
import { useAuth } from '@/context/authContext'
import { BadgeStatusItem } from '@/components/Badges/BadgeStatusItem'
import { isBadgeHistoryItem, type BadgeHistoryEntry } from '@/components/Badges/badge.types'
import React, { useEffect, useMemo } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useWebSocket } from '@/hooks/useWebSocket'
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll'
import { TRANSACTIONS } from '@/constants/query.consts'
import type { HistoryEntry, HistoryResponse } from '@/hooks/useTransactionHistory'
import { AccountType } from '@/interfaces/interfaces'
import { completeHistoryEntry, dedupeHistoryEntriesByUuid } from '@/utils/history.utils'
import { twMerge } from '@/utils/tw'
import { formatUnits } from 'viem'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { displayableBadges } from '@/constants/badges.consts'
import { getUserPreferences } from '@/utils/general.utils'
import { VerificationActivityRow } from '@/features/home/components/VerificationActivityRow'
import { useVerificationActivityRows } from '@/features/home/useVerificationActivityRows'
import { isVerificationActivityEntry, mergeVerificationRows } from '@/features/home/verificationActivityEntry'

/** The date group of an entry without a time: it has no header, and it sits below every dated group. */
const NO_TIME_GROUP = 'no-time'
// rows per date group in the first-load skeleton
const HISTORY_SKELETON_GROUPS = [2, 3, 3]

/**
 * the oldest timestamp history is known to be loaded through while more pages
 * can still load, for placing badge, kyc and verification rows. Infinity means nothing older
 * can be placed yet.
 *
 * uses the api cursor, not the oldest visible row: sources are interleaved and
 * some rows are filtered out, so a visible row can sit below unread ones.
 */
function getLoadedThroughMs(pages: HistoryResponse[] | undefined): number {
    if (!pages?.length) return Infinity
    // an earlier page's cursor is still a safe (newer) boundary if the latest is unusable
    for (let i = pages.length - 1; i >= 0; i--) {
        const ms = Date.parse(pages[i].cursor?.split('::')[0] ?? '')
        if (Number.isFinite(ms)) return ms
    }
    return Infinity
}

/**
 * displays the user's transaction history with infinite scrolling and date grouping.
 */
const HistoryPage = () => {
    const t = useTranslations('history')
    const tCommon = useTranslations('common')
    const tStatements = useTranslations('statements')
    const format = useFormatter()
    const { user } = useAuth()
    const queryClient = useQueryClient()
    // one `?tx=` subscription for the whole list — rows are memo'd and get
    // isSelected/open/close as props (see useTransactionDetailsDrawer)
    const { isTransactionSelected, openTransactionDetails, closeTransactionDetails } = useTransactionDetailsDrawer()
    const { fetchUser } = useAuth()
    // Synthetic card-unlock row inputs — same cached queries HomeHistory uses.
    const userId = user?.user.userId
    const hideTxnAmount = useHydrationSnapshot(
        () => (userId ? (getUserPreferences(userId)?.balanceHidden ?? false) : false),
        () => false
    )

    const {
        data: historyData,
        hasNextPage,
        fetchNextPage,
        isFetchingNextPage,
        isLoading,
        error,
        isError,
        refetch,
    } = useTransactionHistory({
        mode: 'infinite',
        limit: 20,
    })
    // the account and card rows Home shows, so a row stays in Activity after newer ones pass it (TASK-25133)
    const verificationRows = useVerificationActivityRows(true)

    useEffect(() => {
        if (!error) return
        console.error(error)
        Sentry.captureException(error)
    }, [error])

    // infinite scroll hook
    const { loaderRef } = useInfiniteScroll({
        hasNextPage,
        isFetchingNextPage,
        fetchNextPage,
    })

    // Real-time updates via WebSocket
    useWebSocket({
        username: user?.user.username ?? undefined,
        onHistoryEntry: async (newEntry) => {
            console.log('[History] New transaction received via WebSocket:', newEntry)

            // Process the entry through completeHistoryEntry to format amounts and add computed fields
            // This ensures WebSocket entries match the format of API-fetched entries
            let completedEntry
            try {
                completedEntry = await completeHistoryEntry(newEntry)
            } catch (error) {
                console.error('[History] Failed to process WebSocket entry:', error)
                Sentry.captureException(error, {
                    tags: { feature: 'websocket-history' },
                    extra: { entryType: newEntry.type, entryUuid: newEntry.uuid },
                })

                // Fallback: Use raw entry with proper amount formatting
                let fallbackAmount = newEntry.amount.toString()

                if (newEntry.extraData?.kind === 'CRYPTO_DEPOSIT' && newEntry.extraData?.blockNumber) {
                    try {
                        fallbackAmount = formatUnits(BigInt(newEntry.amount), PEANUT_WALLET_TOKEN_DECIMALS)
                    } catch (formatError) {
                        console.error('[History fallback] Failed to format deposit amount:', formatError)
                        fallbackAmount = '0.00' // Safer than showing wei
                    }
                }

                completedEntry = {
                    ...newEntry,
                    timestamp: new Date(newEntry.timestamp),
                    extraData: {
                        ...newEntry.extraData,
                        usdAmount: fallbackAmount,
                    },
                }
            }

            // Update TanStack Query cache with processed transaction
            queryClient.setQueryData<InfiniteData<HistoryResponse>>(
                [TRANSACTIONS, 'infinite', { limit: 20 }],
                (oldData) => {
                    if (!oldData) return oldData

                    // Check if entry exists on ANY page to prevent duplicates
                    const existsAnywhere = oldData.pages.some((p) =>
                        p.entries.some((e) => e.uuid === completedEntry.uuid)
                    )

                    if (existsAnywhere) {
                        console.log('[History] Duplicate transaction ignored:', completedEntry.uuid)
                        return oldData
                    }

                    // Add new entry to the first page
                    return {
                        ...oldData,
                        pages: oldData.pages.map((page, index) => {
                            if (index === 0) {
                                return {
                                    ...page,
                                    entries: [completedEntry, ...page.entries],
                                }
                            }
                            return page
                        }),
                    }
                }
            )

            // Invalidate balance query to refresh it (scoped to user's wallet address)
            const walletAddress = user?.accounts.find(
                (account) => account.type === AccountType.PEANUT_WALLET
            )?.identifier
            if (walletAddress) {
                queryClient.invalidateQueries({ queryKey: ['balance', walletAddress] })
            }
        },
        onKycStatusUpdate: async (newStatus: string) => {
            // refetch user data when kyc status changes so the status item appears immediately
            console.log('KYC status updated via WebSocket:', newStatus)
            await fetchUser()
        },
        onSumsubKycStatusUpdate: async (newStatus: string) => {
            console.log('Sumsub KYC status updated via WebSocket:', newStatus)
            await fetchUser()
        },
    })

    // Deduped: page overlap on the API cursor would otherwise render the same
    // payment twice in a row, which reads as a double charge.
    const allEntries = useMemo(
        () => dedupeHistoryEntriesByUuid(historyData?.pages.flatMap((page) => page.entries) ?? []),
        [historyData]
    )

    const combinedAndSortedEntries = useMemo(() => {
        if (isLoading) {
            return []
        }
        const entries: Array<HistoryEntry | BadgeHistoryEntry | KycHistoryEntry> = [...allEntries]

        // badge and kyc rows wait until history is loaded past them, so they
        // don't sit at the bottom and jump when older pages arrive. rows at the
        // cursor timestamp itself wait too, since equal timestamps can span pages.
        // once no further page can load, all of them show
        const loadedThroughMs = hasNextPage ? getLoadedThroughMs(historyData?.pages) : null
        const isLoadedThrough = (timestamp: string | Date) =>
            loadedThroughMs === null || new Date(timestamp).getTime() > loadedThroughMs

        // inject badge items from user profile, placed by earnedAt
        const badges = displayableBadges(user?.user?.badges ?? [])
        badges.forEach((b) => {
            if (!b.earnedAt || !isLoadedThrough(b.earnedAt)) return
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

        // add the single identity-verification row (provider-agnostic)
        if (user) {
            const kycEntry = buildKycHistoryEntry(user)
            if (kycEntry && isLoadedThrough(kycEntry.timestamp)) entries.push(kycEntry)
        }

        return mergeVerificationRows(entries, verificationRows, { loadedThroughMs })
    }, [allEntries, historyData, hasNextPage, user, isLoading, verificationRows])

    // Memoize per-row drawer projection so the .map() below doesn't recompute
    // mapTransactionDataForDrawer per row on every parent rerender (websocket
    // tick, infinite-scroll fetch). One Map<uuid, mapped> per visible page.
    const drawerByUuid = useMemo(() => {
        const m = new Map<string, ReturnType<typeof mapTransactionDataForDrawer>>()
        for (const item of combinedAndSortedEntries) {
            if (isKycStatusItem(item) || isBadgeHistoryItem(item) || isVerificationActivityEntry(item)) continue
            if (!m.has(item.uuid)) m.set(item.uuid, mapTransactionDataForDrawer(item))
        }
        return m
    }, [combinedAndSortedEntries])

    if (isLoading && combinedAndSortedEntries.length === 0) {
        return (
            <PageStack>
                <NavHeader title={t('title')} />
                <div className="w-full">
                    {/* date groups as the loaded list draws them: a label 8px above each group, 8px more
                        above every later group. the real split varies; groups land closer than one block */}
                    {HISTORY_SKELETON_GROUPS.map((count, index) => (
                        <React.Fragment key={index}>
                            <Skeleton className={twMerge('mb-2 h-4 w-20', index > 0 && 'mt-2')} />
                            <SkeletonList count={count} body trailing />
                        </React.Fragment>
                    ))}
                </div>
            </PageStack>
        )
    }

    if (isError) {
        return (
            <PageStack>
                <NavHeader title={t('title')} />
                <PageStack.Center className="gap-4">
                    <CenteredStatusCard title={t('errorTitle')} description={t('errorDescription')} />
                    <Button variant="primary" shadowSize="4" onClick={() => refetch()} data-testid="history-retry">
                        {tCommon('tryAgain')}
                    </Button>
                </PageStack.Center>
            </PageStack>
        )
    }

    // keep the list (and its loader) while more pages can load: an empty first
    // page can still have older rows behind it
    if (!isLoading && !hasNextPage && combinedAndSortedEntries.length === 0) {
        return (
            <PageStack>
                <NavHeader title={t('title')} />
                <PageStack.Center>
                    <NoDataEmptyState animSize="lg" message={t('empty')} />
                </PageStack.Center>
            </PageStack>
        )
    }

    const groupHeader = (date: Date, group: DateGroup): string => {
        if (group === DateGroup.Today) return t('today')
        if (group === DateGroup.Yesterday) return t('yesterday')
        return format.dateTime(date, { month: 'long', day: 'numeric', year: 'numeric' })
    }

    let lastGroupHeaderKey: string | null = null
    const today = new Date()
    const groupKeyOf = (timestamp: Date | string | undefined) => {
        if (!timestamp) return NO_TIME_GROUP
        const date = new Date(timestamp)
        return getDateGroupKey(date, getDateGroup(date, today))
    }

    return (
        <PageStack>
            <NavHeader
                title={t('title')}
                rightElement={
                    // statements export lived only under Profile, so users thought export did not exist.
                    // badge, ID check and verification rows are not payments, so alone they leave nothing to export
                    allEntries.length > 0 ? (
                        <Button
                            variant="ghost"
                            href="/profile/statements"
                            className={NAV_CIRCLE_BUTTON_CLASSES}
                            aria-label={tStatements('title')}
                            data-testid="history-export"
                        >
                            <Icon name="download" size={20} />
                        </Button>
                    ) : undefined
                }
            />
            <div className="h-full w-full">
                {combinedAndSortedEntries.map((item, index) => {
                    const itemDate = item.timestamp ? new Date(item.timestamp) : null
                    const currentGroupHeaderKey = groupKeyOf(item.timestamp)
                    const showHeader = currentGroupHeaderKey !== lastGroupHeaderKey
                    if (showHeader) {
                        lastGroupHeaderKey = currentGroupHeaderKey
                    }

                    // corners are per DATE GROUP: peek at the next entry to see
                    // if it starts a new group
                    const isFirstInGroup = showHeader
                    const nextItem = combinedAndSortedEntries[index + 1]
                    const isLastInGroup = !nextItem || groupKeyOf(nextItem.timestamp) !== currentGroupHeaderKey

                    let position: CardPosition = 'middle'
                    if (isFirstInGroup && isLastInGroup) position = 'solo'
                    else if (isFirstInGroup) position = 'top'
                    else if (isLastInGroup) position = 'bottom'

                    return (
                        <React.Fragment key={item.uuid}>
                            {/* date group header — board 17966:12128: Label/M, 8px above the group's rows */}
                            {showHeader && itemDate && (
                                <div
                                    className={twMerge(
                                        'mb-2 text-label-m text-foreground-primary',
                                        index > 0 && 'mt-2'
                                    )}
                                >
                                    {groupHeader(itemDate, getDateGroup(itemDate, today))}
                                </div>
                            )}
                            {/* an entry without a time has no date to show: its group starts after a gap */}
                            {showHeader && !itemDate && index > 0 && <div className="h-4" />}
                            {isKycStatusItem(item) ? (
                                <KycStatusItem position={position} />
                            ) : isVerificationActivityEntry(item) ? (
                                <VerificationActivityRow row={item.row} position={position} />
                            ) : isBadgeHistoryItem(item) ? (
                                <BadgeStatusItem position={position} entry={item} />
                            ) : (
                                (() => {
                                    const { transactionDetails, transactionCardType } =
                                        drawerByUuid.get(item.uuid) ?? mapTransactionDataForDrawer(item)
                                    return (
                                        <TransactionCard
                                            type={transactionCardType}
                                            name={transactionDetails.userName}
                                            amount={transactionDetails.amount ? Number(transactionDetails.amount) : 0}
                                            status={transactionDetails.status}
                                            initials={transactionDetails.initials}
                                            transaction={transactionDetails}
                                            position={position}
                                            haveSentMoneyToUser={transactionDetails.haveSentMoneyToUser}
                                            hideTxnAmount={hideTxnAmount}
                                            isSelected={isTransactionSelected(transactionDetails.id)}
                                            onOpen={openTransactionDetails}
                                            onClose={closeTransactionDetails}
                                        />
                                    )
                                })()
                            )}
                        </React.Fragment>
                    )
                })}

                <div ref={loaderRef} className="w-full py-4">
                    {isFetchingNextPage && <SkeletonList count={2} body trailing />}
                </div>
            </div>
        </PageStack>
    )
}

export default HistoryPage
