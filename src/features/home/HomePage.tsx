'use client'

import MotionReplay from '@/dev/fixtures/MotionReplay'
import { useRef } from 'react'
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
import { useWrappedPreload } from '@/features/wrapped/useWrappedPreload'
import { HomeTopNav } from './views/HomeTopNav'
import { useHomeViewAnalytics } from './useHomeViewAnalytics'
import { useAddMoneyReadiness } from '@/features/add-money/useAddMoneyReadiness'
import { useBankReadyReminder } from '@/features/add-money/verified/useBankReadyReminder'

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
        userId,
        showWrapped,
        isActivated,
        isIdentityVerified,
        isOnboardingComplete,
        onboarding,
        totalBalance,
        isFetchingSpendableBalance,
        isSpendableBalanceStale,
        isBalanceSettled,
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
    // not before the live profile: the recap counts its badges and friends
    useWrappedPreload(showWrapped && isUserLive)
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

    const fixture = peekActiveFixture()
    return (
        <PageContainer>
            <div className="flex h-full w-full flex-col gap-6">
                <HomeTopNav showRewards={isActivated} />
                <BalanceSection
                    addMoneyEntry={addMoney.entry}
                    isVerified={isIdentityVerified}
                    balance={totalBalance}
                    isFetching={isFetchingSpendableBalance}
                    isStale={isSpendableBalanceStale}
                    isSettled={isBalanceSettled}
                    isUnavailable={isBalanceUnavailable}
                    isRetrying={isBalanceRetrying}
                    onRetry={retryBalance ? () => void retryBalance() : undefined}
                    isHidden={isBalanceHidden}
                    onToggleVisibility={toggleBalanceVisibility}
                />
                <div className="flex flex-col gap-2">
                    <HomeAttention isUserConfirmed={isUserConfirmed} isUserLive={isUserLive} />
                    {/* A different account must start with an empty socket buffer. */}
                    <HomeHistory
                        key={userId}
                        onHome
                        activityAction={showWrapped ? <WrappedGiftLink invitedAt={wrappedInvitedAt} /> : undefined}
                        username={username ?? undefined}
                        hideTxnAmount={isBalanceHidden}
                        settledBalance={isBalanceSettled && !isSpendableBalanceStale ? totalBalance : undefined}
                        hideEmptyState={!isOnboardingComplete}
                    />
                </div>
            </div>
            {DEV_TOOLS_ENABLED && isMotionFixture(fixture) && <MotionReplay name={fixture} />}
            <HomeModals />
            <HomeActionDrawers addMoney={addMoney} />
        </PageContainer>
    )
}
