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
    /** amount already paid back before refusal that stays in the user's wallet */
    keptUsd?: number
    onClose: () => void
    onContactSupport: () => void
}

/** a refused reward: explains any amount already kept when present, and points to support for the reason */
export function RewardNotApprovedSheet({
    amountUsd,
    keptUsd = 0,
    onClose,
    onContactSupport,
}: RewardNotApprovedSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const tCommon = useTranslations('common')
    const { compactMoney } = useRewardsFormat()

    return (
        <Drawer open={amountUsd !== null} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent
                accessibleTitle={amountUsd !== null ? t('notApprovedTitle', { amount: compactMoney(amountUsd) }) : ''}
                className="py-4"
            >
                {amountUsd !== null && (
                    <div className="flex flex-col gap-6" data-testid="rewards-not-approved">
                        <TitleBlock
                            title={t('notApprovedTitle', { amount: compactMoney(amountUsd) })}
                            description={
                                keptUsd > 0
                                    ? t('notApprovedBodyKept', { kept: compactMoney(keptUsd) })
                                    : t('notApprovedBody')
                            }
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
