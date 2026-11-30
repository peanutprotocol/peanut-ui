'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useTranslations } from 'next-intl'

/**
 * What a user taps before the ID check (spec 5.2): it opens after the check. After a final refusal
 * of the documents nothing opens, and support is the one step.
 */
export function AfterIdCheckDrawer({
    open,
    onClose,
    title,
    documentsRefused,
    onContactSupport,
}: {
    open: boolean
    onClose: () => void
    title: string
    documentsRefused: boolean
    onContactSupport: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tCommon = useTranslations('common')
    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={title} className="py-4">
                <div
                    className="flex flex-col items-center gap-4 text-center"
                    data-testid="verification-after-id-drawer"
                >
                    <IconBubble icon="user-id" color="yellow" />
                    <TitleBlock
                        align="center"
                        title={title}
                        description={documentsRefused ? t('afterIdRefused') : t('afterIdCheck')}
                    />
                    {documentsRefused ? (
                        <Button variant="primary" className="w-full" onClick={onContactSupport}>
                            {tCommon('contactSupport')}
                        </Button>
                    ) : (
                        <Button variant="primary" className="w-full" onClick={onClose}>
                            {tCommon('gotIt')}
                        </Button>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
