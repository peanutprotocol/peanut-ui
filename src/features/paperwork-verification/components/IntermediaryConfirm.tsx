'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { DrawerTitle } from '@/components/Global/Drawer'

/**
 * The picker's second page after "On behalf of others": Bridge declines an intermediary for good, and in
 * the Dec 2026 China wave all 40 audited intermediary declines gave a personal source of funds (a misread).
 */
export function IntermediaryConfirm({ onOnlyMyself, onConfirm }: { onOnlyMyself: () => void; onConfirm: () => void }) {
    const t = useTranslations('kyc.paperworkVerification.intermediaryConfirm')
    return (
        <div className="flex flex-col gap-4 pb-4" data-testid="verify-intermediary-confirm">
            <DrawerTitle>{t('title')}</DrawerTitle>
            <p className="text-body-s text-foreground-secondary">{t('meaning')}</p>
            <p className="text-body-s text-foreground-secondary">{t('declined')}</p>
            {/* Same weight for both answers: the page explains the term, it does not pick for the user. */}
            <Button
                variant="secondary"
                shadowSize="4"
                className="w-full"
                onClick={onOnlyMyself}
                data-testid="verify-intermediary-no"
            >
                {t('onlyMyself')}
            </Button>
            <Button
                variant="secondary"
                shadowSize="4"
                className="w-full"
                onClick={onConfirm}
                data-testid="verify-intermediary-yes"
            >
                {t('confirm')}
            </Button>
        </div>
    )
}
