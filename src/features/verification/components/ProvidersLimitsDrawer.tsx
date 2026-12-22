'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { Section } from '@/components/0_Bruddle/Section'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { ProviderHelp } from '@/components/Provider/ProviderHelp'
import { PROVIDERS } from '@/constants/providers.consts'
import ProviderLimitCard from '@/features/limits/components/ProviderLimitCard'
import { providerLimits } from '@/features/limits/providerLimits'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useLimits } from '@/hooks/useLimits'
import type { MantecaLimitIncreaseGeo } from '@/services/manteca-limit-increase'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

/**
 * Who provides the accounts and the transfers (spec 5.1), then their limits in one Limits section, as the
 * QR payments drawer on production has them. The old "Payment limits" page is out of date, so the limits
 * live here (Aleks, 30 Nov 2026: layout A).
 */
export function ProvidersLimitsDrawer({
    open,
    onClose,
    accountsProvider,
    transferProviders,
    mantecaHelp,
    onRequestHigherLimit,
}: {
    open: boolean
    onClose: () => void
    accountsProvider: ProviderId
    /** each provider of a transfer the drawer lists, once */
    transferProviders: ProviderId[]
    /**
     * added to the info drawer of the Manteca entity (ARS or BRL) whose rail hit its monthly limit: the
     * "Verify income" nudge (Aleks, 30 Nov 2026)
     */
    mantecaHelp?: { providerId: ProviderId | null; content: ReactNode; hasAction: boolean; onSheetChange?: () => void }
    onRequestHigherLimit?: (geo: MantecaLimitIncreaseGeo) => void
}) {
    const t = useTranslations('verification.drawers')
    const tCommon = useTranslations('common')
    const { limits } = useLimits({ enabled: open })
    const { capabilities } = useCapabilities()
    // The Manteca entity at its monthly limit may serve none of the rows above: a resident of Brazil reads
    // Avenia on BRL. It then gets a row of its own, under its limit, so "Verify income" has a place.
    const capProvider = mantecaHelp?.providerId
    const capRow =
        capProvider && capProvider !== accountsProvider && !transferProviders.includes(capProvider)
            ? [{ label: t('limits'), providerId: capProvider }]
            : []
    const providers = [
        { label: t('providerAccounts'), providerId: accountsProvider },
        ...transferProviders.map((providerId) => ({ label: t('providerTransfers'), providerId })),
        ...capRow,
    ]
    // in the order of the providers; a provider with no limits read adds nothing
    const boxes = providers.flatMap(({ providerId }) => providerLimits(providerId, limits, capabilities.routes))
    return (
        <Drawer nested open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-providers-drawer">
                    <DrawerHeader className="p-0 text-left">
                        <DrawerTitle>{t('providersAndLimits')}</DrawerTitle>
                    </DrawerHeader>
                    <Card position="solo" className="divide-y divide-dashed divide-border-default px-4 py-0">
                        {providers.map(({ label, providerId }) => (
                            <DataRow
                                key={`${label}-${providerId}`}
                                label={label}
                                value={PROVIDERS[providerId].brand}
                                trailing={
                                    <ProviderHelp
                                        providerId={providerId}
                                        nested
                                        dismissAsLink={providerId === mantecaHelp?.providerId && mantecaHelp.hasAction}
                                        onOpenChange={
                                            providerId === mantecaHelp?.providerId
                                                ? mantecaHelp.onSheetChange
                                                : undefined
                                        }
                                    >
                                        {providerId === mantecaHelp?.providerId && mantecaHelp.content}
                                    </ProviderHelp>
                                }
                            />
                        ))}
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
