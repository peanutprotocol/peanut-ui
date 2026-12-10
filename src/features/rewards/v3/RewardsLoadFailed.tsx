'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import NavHeader from '@/components/Global/NavHeader'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'

/** the page a rewards screen shows when GET /rewards fails, under that screen's own header */
export function RewardsLoadFailed({
    title,
    onPrev,
    onRetry,
}: {
    title: string
    onPrev: () => void
    onRetry: () => void
}) {
    const t = useReferralOfferTranslations('referralRewards')
    const tCommon = useTranslations('common')
    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={title} onPrev={onPrev} />
                <EmptyState
                    icon="alert"
                    iconColor="red"
                    title={t('loadFailed')}
                    cta={
                        <Button variant="primary" className="w-full" onClick={onRetry}>
                            {tCommon('tryAgain')}
                        </Button>
                    }
                />
            </PageStack>
        </PageContainer>
    )
}
