'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { ProviderHelp } from '@/components/Provider/ProviderHelp'
import { PROVIDERS } from '@/constants/providers.consts'
import ProviderLimitCard from '@/features/limits/components/ProviderLimitCard'
import { providerLimits } from '@/features/limits/providerLimits'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useLimits } from '@/hooks/useLimits'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'

/**
 * Who provides the accounts and the transfers (spec 5.1), each with its limits under it. The old
 * "Payment limits" page is out of date, so the limits live here (Aleks, 30 Nov 2026).
 */
export function ProvidersLimitsDrawer({
    open,
    onClose,
    accountsProvider,
    transferProviders,
}: {
    open: boolean
    onClose: () => void
    accountsProvider: ProviderId
    /** each provider of a transfer the drawer lists, once */
    transferProviders: ProviderId[]
}) {
    const t = useTranslations('verification.drawers')
    const tCommon = useTranslations('common')
    const { limits } = useLimits({ enabled: open })
    const { capabilities } = useCapabilities()
    const providers = [
        { label: t('providerAccounts'), providerId: accountsProvider },
        ...transferProviders.map((providerId) => ({ label: t('providerTransfers'), providerId })),
    ].map((provider) => ({ ...provider, limits: providerLimits(provider.providerId, limits, capabilities.routes) }))
    // a provider with limits stands in its own card, its limits under it; the others share one card
    const groups = providers.reduce<(typeof providers)[]>((all, provider) => {
        const last = all[all.length - 1]
        if (provider.limits.length === 0 && last?.[last.length - 1].limits.length === 0) last.push(provider)
        else all.push([provider])
        return all
    }, [])
    return (
        <Drawer nested open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-providers-drawer">
                    <DrawerHeader className="p-0 text-left">
                        <DrawerTitle>{t('providersAndLimits')}</DrawerTitle>
                    </DrawerHeader>
                    {groups.map((group) => (
                        <div key={group[0].providerId} className="flex flex-col gap-2">
                            <Card position="solo" className="divide-y divide-dashed divide-border-default px-4 py-0">
                                {group.map(({ label, providerId }) => (
                                    <DataRow
                                        key={`${label}-${providerId}`}
                                        label={label}
                                        value={PROVIDERS[providerId].brand}
                                        trailing={<ProviderHelp providerId={providerId} nested />}
                                    />
                                ))}
                            </Card>
                            {group
                                .flatMap((provider) => provider.limits)
                                .map((limit) => (
                                    <ProviderLimitCard key={limit.currency} limit={limit} />
                                ))}
                        </div>
                    ))}
                    <Button variant="primary" className="w-full" onClick={onClose}>
                        {tCommon('gotIt')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
