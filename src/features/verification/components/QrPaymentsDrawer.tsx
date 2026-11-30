'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import type { StatusWord } from '@/features/kyc-features/report'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'
import { DrawerStatusHeader } from './DrawerStatusHeader'

/** QR payments (spec 5.2): what they pay, who provides them, and the limits. */
export function QrPaymentsDrawer({
    open,
    onClose,
    word,
    providerId,
    onLimits,
}: {
    open: boolean
    onClose: () => void
    word: StatusWord | null
    providerId: ProviderId
    onLimits: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-qr-drawer">
                    <DrawerStatusHeader title={tRoot('kyc.documents.qr')} word={word} />
                    <p className="text-body-m text-foreground-primary">{t('qrBody')}</p>
                    <Card position="solo" className="px-4 py-0">
                        <ProviderRow providerId={providerId} nested />
                    </Card>
                    <div>
                        <LinkButton onClick={onLimits}>{t('limits')}</LinkButton>
                    </div>
                    <Button variant="primary" className="w-full" onClick={onClose}>
                        {tCommon('gotIt')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
