'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useTranslations } from 'next-intl'
import type { ExtraAccountOffer } from '@/features/deposit-accounts/types'
import { formatBankAmount } from '@/utils/currency'
import type { AccountHolders } from '../accountsDrawerModel'

/**
 * The "?" beside "My bank accounts", with no title: what the accounts are, which accounts of the list are
 * in the user's name and which the provider holds for them, then the limit. The rows of the list carry
 * none of this (Aleks, 30 Nov 2026: only the tooltip explains it, for every account, opened or not).
 */
export function AccountLimitDrawer({
    open,
    onClose,
    onContactSupport,
    holders,
    limit,
    offer,
    canSwitch = false,
}: {
    open: boolean
    onClose: () => void
    onContactSupport: () => void
    holders: AccountHolders
    /** how many accounts this user may hold: the API's answer, or the default on an old API */
    limit: number
    /** what one more account costs, so support is not the way to it */
    offer?: ExtraAccountOffer
    /** the one account can be switched to another currency: the list offers it, so support is not the way */
    canSwitch?: boolean
}) {
    const t = useTranslations('verification.drawers')
    const tCommon = useTranslations('common')
    const tAccounts = useTranslations('depositAccounts')
    return (
        <Drawer nested open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={t('limitHelpLabel')} className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-limit-drawer">
                    <div className="flex flex-col gap-2 text-body-m text-foreground-primary">
                        <p>{t('myAccountsBody')}</p>
                        {(holders.user.length > 0 || holders.provider.length > 0) && (
                            <p className="flex flex-col" data-testid="verification-limit-holders">
                                {holders.user.length > 0 && (
                                    <span>{t('holdersUser', { accounts: holders.user.join(', ') })}</span>
                                )}
                                {holders.provider.length > 0 && (
                                    <span>{t('holdersProvider', { accounts: holders.provider.join(', ') })}</span>
                                )}
                            </p>
                        )}
                        {offer ? (
                            <p className="flex flex-col">
                                <span>{tAccounts('claim.freeAccounts', { limit })}</span>
                                <span>
                                    {tAccounts('claim.moreCost', {
                                        price: formatBankAmount(offer.priceUsd, 'USD'),
                                        months: offer.months,
                                    })}
                                </span>
                            </p>
                        ) : (
                            <p>{t(canSwitch ? 'limitBodySwitch' : 'limitBody', { limit })}</p>
                        )}
                    </div>
                    {canSwitch || offer ? (
                        <div className="flex justify-center">
                            <LinkButton onClick={onContactSupport}>{tCommon('contactSupport')}</LinkButton>
                        </div>
                    ) : (
                        <Button variant="primary" className="w-full" onClick={onContactSupport}>
                            {tCommon('contactSupport')}
                        </Button>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
