'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { useTranslations } from 'next-intl'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardNotApprovedSheetProps {
    /** the refused amount; null keeps the sheet closed */
    amountUsd: number | null
    onClose: () => void
    onContactSupport: () => void
}

/** a refused reward: the api sends no reason, so the sheet says support can tell why (design.md "Not approved") */
export function RewardNotApprovedSheet({ amountUsd, onClose, onContactSupport }: RewardNotApprovedSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const tCommon = useTranslations('common')
    const { money } = useRewardsFormat()

    return (
        <Drawer open={amountUsd !== null} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent
                accessibleTitle={amountUsd !== null ? t('notApprovedTitle', { amount: money(amountUsd) }) : ''}
                className="py-4"
            >
                {amountUsd !== null && (
                    <div className="flex flex-col gap-6" data-testid="rewards-not-approved">
                        <TitleBlock
                            title={t('notApprovedTitle', { amount: money(amountUsd) })}
                            description={t('notApprovedBody')}
                        />
                        <Button variant="primary" className="w-full" onClick={onContactSupport}>
                            {tCommon('contactSupport')}
                        </Button>
                    </div>
                )}
            </DrawerContent>
        </Drawer>
    )
}
