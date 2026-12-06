'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { BridgeTermsSentence } from '@/components/Kyc/BridgeTermsSentence'

/**
 * "Set up bank accounts" while Bridge's terms are owed (TASK-25694, Aleks 2026-12-04): Bridge's sentence
 * with the documents of the user's region and one Accept, which records the acceptance and then sets
 * the bank accounts up. No icon and no close control (design.md, drawer); opened from inside another
 * drawer it is `nested`.
 */
export function BankSetupDrawer({
    open,
    onOpenChange,
    nested = false,
    documents,
    accepting,
    failed,
    onAccept,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    nested?: boolean
    documents: { terms: string; privacy: string }
    accepting: boolean
    /** the last acceptance was not saved */
    failed: boolean
    onAccept: () => void
}) {
    const t = useTranslations('kyc')
    const title = t('paperworkVerification.activation.title.bank')
    return (
        <Drawer nested={nested} open={open} onOpenChange={onOpenChange}>
            <DrawerContent accessibleTitle={title} className="py-4">
                <div className="flex flex-col gap-6" data-testid="bank-setup-drawer">
                    <TitleBlock title={title} description={<BridgeTermsSentence documents={documents} />} />
                    {failed && <Callout priority="error">{t('bridgeTerms.saveFailed')}</Callout>}
                    <Button
                        variant="primary"
                        className="w-full"
                        loading={accepting}
                        disabled={accepting}
                        onClick={onAccept}
                        data-testid="bank-setup-accept"
                    >
                        {t('bridgeTerms.accept')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
