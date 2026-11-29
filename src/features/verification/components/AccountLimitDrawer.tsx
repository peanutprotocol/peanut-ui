'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useTranslations } from 'next-intl'

/** The "?" beside "My bank accounts": what the accounts are, then the limit, with no title (ruling of 29 Nov). */
export function AccountLimitDrawer({
    open,
    onClose,
    onContactSupport,
}: {
    open: boolean
    onClose: () => void
    onContactSupport: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tCommon = useTranslations('common')
    return (
        <Drawer nested open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={t('limitHelpLabel')} className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-limit-drawer">
                    <p className="text-body-m text-foreground-primary">
                        {t('myAccountsBody')} {t('limitBody')}
                    </p>
                    <Button variant="primary" className="w-full" onClick={onContactSupport}>
                        {tCommon('contactSupport')}
                    </Button>
                    <div className="mt-2 flex justify-center">
                        <LinkButton onClick={onClose}>{tCommon('close')}</LinkButton>
                    </div>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
