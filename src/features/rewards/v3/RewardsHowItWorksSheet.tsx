'use client'

import { Callout } from '@/components/0_Bruddle/Callout'
import { NumberedList } from '@/components/0_Bruddle/NumberedList'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { REFERRAL_V3_REWARD_LIFE_MONTHS, REFERRAL_V3_UNLOCK_WAIT_DAYS } from '@/constants/referral-v3.consts'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'

interface RewardsHowItWorksSheetProps {
    open: boolean
    onClose: () => void
}

/** the four steps of a reward, opened from a waiting history row; the wait and the life follow the config */
export function RewardsHowItWorksSheet({ open, onClose }: RewardsHowItWorksSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const step = (title: string, body: string, extra?: React.ReactNode) => (
        <div className="flex flex-col gap-2">
            <p>
                <span className="text-body-s-semibold">{title}</span> {body}
            </p>
            {extra}
        </div>
    )

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={t('howTitle')} className="py-4">
                <div className="flex flex-col gap-4" data-testid="rewards-how-it-works">
                    <TitleBlock title={t('howTitle')} />
                    <NumberedList
                        items={[
                            step(t('howStep1Title'), t('howStep1Body')),
                            step(
                                t('howStep2Title'),
                                t('howStep2Body', { days: REFERRAL_V3_UNLOCK_WAIT_DAYS }),
                                <Callout priority="info" title={t('stateInReview')}>
                                    {t('howReviewBody')}
                                </Callout>
                            ),
                            step(t('howStep3Title'), t('howStep3Body', { months: REFERRAL_V3_REWARD_LIFE_MONTHS })),
                            step(t('howStep4Title'), t('howStep4Body')),
                        ]}
                    />
                </div>
            </DrawerContent>
        </Drawer>
    )
}
