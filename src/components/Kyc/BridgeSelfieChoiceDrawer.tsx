'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'

interface BridgeSelfieChoiceDrawerProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    /** Opened from inside another drawer (the deposit-gate step): stack above it. */
    nested?: boolean
    onTakeSelfie: () => void
    onUpload: () => void
    uploading?: boolean
}

/**
 * The two ways to answer Bridge's proof-of-address step when Bridge also takes a
 * selfie on its own page (TASK-25642): the selfie first, the upload second. The
 * step's Continue opens it, on every surface that shows the step.
 */
export function BridgeSelfieChoiceDrawer({
    open,
    onOpenChange,
    nested = false,
    onTakeSelfie,
    onUpload,
    uploading = false,
}: BridgeSelfieChoiceDrawerProps) {
    const t = useTranslations('kyc')
    const tCard = useTranslations('card')
    return (
        <Drawer open={open} onOpenChange={onOpenChange} nested={nested}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="bridge-selfie-choice">
                    {/* the user picks one: the title and the line say so before the two buttons */}
                    <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                        <DrawerTitle>{t('selfieChoice.title')}</DrawerTitle>
                        <DrawerDescription>{t('selfieChoice.description')}</DrawerDescription>
                    </DrawerHeader>
                    <Button variant="primary" className="w-full" onClick={onTakeSelfie} disabled={uploading}>
                        {t('takeSelfie')}
                    </Button>
                    <Button
                        variant="secondary"
                        className="w-full"
                        onClick={onUpload}
                        loading={uploading}
                        disabled={uploading}
                    >
                        {tCard('uploadProofOfAddress')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
