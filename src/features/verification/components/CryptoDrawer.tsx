'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useTranslations } from 'next-intl'
import { DrawerStatusHeader } from './DrawerStatusHeader'

/** Crypto (spec 5.2): always available, with no ID check and no provider approval. */
export function CryptoDrawer({
    open,
    onClose,
    onDeposit,
}: {
    open: boolean
    onClose: () => void
    onDeposit: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tCommon = useTranslations('common')
    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-crypto-drawer">
                    <DrawerStatusHeader title={t('cryptoTitle')} word="available" />
                    <p className="text-body-m text-foreground-primary">{t('cryptoBody')}</p>
                    <Button variant="primary" className="w-full" onClick={onDeposit}>
                        {t('depositCrypto')}
                    </Button>
                    <div className="mt-2 flex justify-center">
                        <LinkButton onClick={onClose}>{tCommon('close')}</LinkButton>
                    </div>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
