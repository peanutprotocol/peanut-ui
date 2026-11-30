'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { ProviderHelp } from '@/components/Provider/ProviderHelp'
import { PROVIDERS } from '@/constants/providers.consts'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'

/** Who provides the accounts and the transfers, and the Limits link (spec 5.1). */
export function ProvidersLimitsDrawer({
    open,
    onClose,
    accountsProvider,
    transferProviders,
    onLimits,
}: {
    open: boolean
    onClose: () => void
    accountsProvider: ProviderId
    /** each provider of a transfer the drawer lists, once */
    transferProviders: ProviderId[]
    onLimits: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tCommon = useTranslations('common')
    const row = (label: string, providerId: ProviderId) => (
        <DataRow
            key={`${label}-${providerId}`}
            label={label}
            value={PROVIDERS[providerId].brand}
            trailing={<ProviderHelp providerId={providerId} nested />}
        />
    )
    return (
        <Drawer nested open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-providers-drawer">
                    <DrawerHeader className="p-0 text-left">
                        <DrawerTitle>{t('providersAndLimits')}</DrawerTitle>
                    </DrawerHeader>
                    <Card position="solo" className="divide-y divide-dashed divide-border-default px-4 py-0">
                        {row(t('providerAccounts'), accountsProvider)}
                        {transferProviders.map((providerId) => row(t('providerTransfers'), providerId))}
                    </Card>
                    <LinkButton onClick={onLimits}>{t('limits')}</LinkButton>
                    <Button variant="primary" className="w-full" onClick={onClose}>
                        {tCommon('gotIt')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
