'use client'

import { lazy, Suspense, useRef } from 'react'
import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'
import { isMotionFixture, peekActiveFixture } from '@/dev/fixtures/active'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import Loading from '@/components/Global/Loading'
import HomeHistory from '@/components/Home/HomeHistory'
import { HomeAttention } from '@/features/attention/AttentionZone'
import { HomeActionDrawers } from './components/HomeActionDrawers'
import { HomeModals } from './components/HomeModals'
import { useHomeFlow } from './useHomeFlow'
import { BalanceSection } from './views/BalanceSection'
import { WrappedGiftLink } from './views/WrappedGiftLink'
import { useWrappedArrival } from '@/features/wrapped/useWrappedArrival'
import { HomeTopNav } from './views/HomeTopNav'
import { useHomeViewAnalytics } from './useHomeViewAnalytics'
import { useAddMoneyReadiness } from '@/features/add-money/useAddMoneyReadiness'
import { useBankReadyReminder } from '@/features/add-money/verified/useBankReadyReminder'

const MotionReplay = DEV_TOOLS_ENABLED ? lazy(() => import('@/dev/fixtures/MotionReplay')) : null

/**
 * home page (figma board 17830:75689): top nav (menu / rewards), balance
 * block with add-send-request submenu, the attention zone, activity feed.
 *
 * The zone is one card, the attention manager's pick (features/attention):
 * the getting-started checklist until the first payment, then the next-best
 * action with rotation. Never two calls to action at once.
 */
export function HomePage() {
    const {
        isPageLoading,
        isUserConfirmed,
        isUserLive,
        address,
        username,
        showWrapped,
        isActivated,
        isIdentityVerified,
        isOnboardingComplete,
        onboarding,
        totalBalance,
        isFetchingSpendableBalance,
        isSpendableBalanceStale,
        isBalanceUnavailable,
        isBalanceRetrying,
        retryBalance,
        isSpendableBalanceReady,
        isBalanceHidden,
        toggleBalanceVisibility,
    } = useHomeFlow()
    const addMoney = useAddMoneyReadiness(!!address)
    useHomeViewAnalytics(isPageLoading)
    useWrappedArrival(!isPageLoading)
    const wrappedInvitedAt = useRef<number | null>(null)
    // "never added money" waits for the live balance: a cached or unread balance is not an empty one
    useBankReadyReminder(
        !isSpendableBalanceReady || totalBalance === undefined
            ? undefined
            : onboarding.addMoneyDone || totalBalance > 0n,
        addMoney.isLoading ? undefined : addMoney.pickerMethods
    )

    if (isPageLoading) {
        return <Loading variant="mascot" coverFullScreen />
    }

    const home = (
        <PageContainer>
            <div className="flex h-full w-full flex-col gap-6">
                <HomeTopNav showRewards={isActivated} />
                <BalanceSection
                    addMoneyEntry={addMoney.entry}
                    isVerified={isIdentityVerified}
                    balance={totalBalance}
                    isFetching={isFetchingSpendableBalance}
                    isStale={isSpendableBalanceStale}
                    isUnavailable={isBalanceUnavailable}
                    isRetrying={isBalanceRetrying}
                    onRetry={retryBalance ? () => void retryBalance() : undefined}
                    isHidden={isBalanceHidden}
                    onToggleVisibility={toggleBalanceVisibility}
                />
                <div className="flex flex-col gap-2">
                    <HomeAttention isUserConfirmed={isUserConfirmed} isUserLive={isUserLive} />
                    <HomeHistory
                        onHome
                        activityAction={showWrapped ? <WrappedGiftLink invitedAt={wrappedInvitedAt} /> : undefined}
                        username={username ?? undefined}
                        hideTxnAmount={isBalanceHidden}
                        hideEmptyState={!isOnboardingComplete}
                    />
                </div>
            </div>
            <HomeModals />
            <HomeActionDrawers addMoney={addMoney} />
        </PageContainer>
    )
    const fixture = peekActiveFixture()
    if (!MotionReplay || !isMotionFixture(fixture)) return home
    return (
        <Suspense fallback={<Loading variant="mascot" coverFullScreen />}>
            <MotionReplay key={fixture} name={fixture}>
                {home}
            </MotionReplay>
        </Suspense>
    )
}
