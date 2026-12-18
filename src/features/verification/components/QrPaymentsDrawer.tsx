'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Section } from '@/components/0_Bruddle/Section'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import type { StatusWord } from '@/features/kyc-features/report'
import ProviderLimitCard from '@/features/limits/components/ProviderLimitCard'
import { qrLimits } from '@/features/limits/providerLimits'
import { usePixPayBlock } from '@/features/pix/usePixPayBlock'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useLimits } from '@/hooks/useLimits'
import type { MantecaLimitIncreaseGeo } from '@/services/manteca-limit-increase'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'
import { DrawerStatusHeader } from './DrawerStatusHeader'

/**
 * QR payments (spec 5.2): what they pay, who provides them, and, while they work, their limits as the QR
 * payments drawer on production shows them (Aleks, 30 Nov 2026).
 */
export function QrPaymentsDrawer({
    open,
    onClose,
    word,
    providerId,
    onRequestHigherLimit,
}: {
    open: boolean
    onClose: () => void
    word: StatusWord | null
    providerId: ProviderId
    onRequestHigherLimit?: (geo: MantecaLimitIncreaseGeo) => void
}) {
    const t = useTranslations('verification.drawers')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const available = word === 'available'
    const { limits } = useLimits({ enabled: open && available })
    const { capabilities } = useCapabilities()
    const pixBlocked = usePixPayBlock() === 'residence'
    const boxes = available ? qrLimits(limits, capabilities.routes, pixBlocked) : []
    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-qr-drawer">
                    <DrawerStatusHeader title={tRoot('kyc.documents.qr')} word={word} />
                    <p className="text-body-m text-foreground-primary">{t('qrBody')}</p>
                    <Card position="solo" className="px-4 py-0">
                        <ProviderRow providerId={providerId} nested />
                    </Card>
                    {boxes.length > 0 && (
                        <Section title={t('limits')}>
                            {boxes.map((limit) => (
                                <ProviderLimitCard
                                    key={`${limit.kind}-${limit.currency}-${limit.kind === 'manteca' ? limit.geo : ''}`}
                                    limit={limit}
                                    onRequestHigherLimit={onRequestHigherLimit}
                                />
                            ))}
                        </Section>
                    )}
                    <Button variant="primary" className="w-full" onClick={onClose}>
                        {tCommon('gotIt')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
