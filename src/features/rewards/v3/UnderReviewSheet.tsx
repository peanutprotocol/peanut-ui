'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { useTranslations } from 'next-intl'
import { useRewardsFormat } from './useRewardsFormat'

interface UnderReviewSheetProps {
    /** what is held for review; 0 when the amount is not known */
    amountUsd: number
    showMoney: boolean
    open: boolean
    onClose: () => void
}

/** explains a reward held for review. it names no wait time: the reviewer decides when (design.md status words) */
export function UnderReviewSheet({ amountUsd, showMoney, open, onClose }: UnderReviewSheetProps) {
    const t = useAppTranslations('referralRewards')
    const tCommon = useTranslations('common')
    const { money } = useRewardsFormat()
    const title = showMoney && amountUsd > 0 ? t('underReviewTitle', { amount: money(amountUsd) }) : t('underReview')

    return (
        <Drawer nested open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={title} className="py-4">
                <div className="flex flex-col items-center gap-4 text-center" data-testid="rewards-under-review-sheet">
                    <IconBubble icon="clock" color="yellow" />
                    <TitleBlock align="center" title={title} description={t('underReviewBody')} />
                    <Button variant="primary" className="w-full" onClick={onClose}>
                        {tCommon('gotIt')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
