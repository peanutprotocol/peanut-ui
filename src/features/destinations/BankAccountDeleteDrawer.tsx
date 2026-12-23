'use client'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'

interface BankAccountDeleteDrawerProps {
    open: boolean
    busy: boolean
    /** `unconfirmed`: a withdrawal to the account is still open, so trying again does not help yet. */
    failed: 'delete' | 'unconfirmed' | null
    onConfirm: () => void
    onClose: () => void
}

/** Asks before a saved bank account is deleted, on top of the drawer that edits it. */
export default function BankAccountDeleteDrawer({
    open,
    busy,
    failed,
    onConfirm,
    onClose,
}: BankAccountDeleteDrawerProps) {
    const t = useTranslations('global')
    const tCommon = useTranslations('common')
    return (
        <Drawer nested open={open} dismissible={!busy} onOpenChange={(isOpen) => !isOpen && !busy && onClose()}>
            <DrawerContent>
                <div className="flex flex-col items-center gap-4 pt-1 pb-6" data-testid="destination-delete">
                    <IconBubble icon="trash" color="red" />
                    <DrawerHeader className="w-full gap-1 p-0 text-center sm:text-center">
                        <DrawerTitle className="text-heading-card text-foreground-primary">
                            {t('savedAccounts.deleteTitle')}
                        </DrawerTitle>
                        <DrawerDescription className="text-body-s text-foreground-secondary">
                            {t('savedAccounts.deleteBody')}
                        </DrawerDescription>
                    </DrawerHeader>
                    {failed && (
                        <Callout priority="error" className="w-full">
                            {t(
                                failed === 'unconfirmed'
                                    ? 'savedAccounts.deleteUnconfirmed'
                                    : 'savedDestinations.deleteFailed'
                            )}
                        </Callout>
                    )}
                    <Button
                        variant="primary"
                        shadowSize="4"
                        className="w-full"
                        loading={busy}
                        disabled={busy}
                        onClick={onConfirm}
                    >
                        {t('savedDestinations.deleteCta')}
                    </Button>
                    {/* mt-2 on the gap-4 column: 24px above the tertiary */}
                    <div className="mt-2 flex justify-center">
                        <LinkButton onClick={onClose} disabled={busy}>
                            {tCommon('cancel')}
                        </LinkButton>
                    </div>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
