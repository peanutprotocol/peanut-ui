'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Section } from '@/components/0_Bruddle/Section'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent, DrawerDescription } from '@/components/Global/Drawer'
import { Icon } from '@/components/Global/Icons/Icon'
import { CorridorFlag } from '@/features/deposit-accounts/components/CorridorFlag'
import { DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'
import type { AccountLink, AccountRow, AccountsDrawerModel } from '../accountsDrawerModel'
import { AccountLimitDrawer } from './AccountLimitDrawer'
import { DrawerStatusHeader } from './DrawerStatusHeader'
import { ProvidersLimitsDrawer } from './ProvidersLimitsDrawer'

/**
 * The Accounts drawer (TASK-25133, spec 5.1): the accounts the user holds, the ones still open to
 * them, the other currencies and the transfers. Each row is a name and one pill; a link beside it
 * names the one thing to do. Providers and limits sit behind one link.
 */
export function AccountsDrawer({
    open,
    onClose,
    model,
    providers,
    onLink,
    onOtherWays,
    onLimits,
    onContactSupport,
}: {
    open: boolean
    onClose: () => void
    model: AccountsDrawerModel
    providers: { accounts: ProviderId; transfers: ProviderId[] }
    /** a row's link: set up, the step, or support */
    onLink: (link: Exclude<AccountLink, 'ask-support'>, row: AccountRow) => void
    onOtherWays: () => void
    onLimits: () => void
    onContactSupport: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const [nested, setNested] = useState<'limit' | 'providers' | null>(null)

    const linkLabel = (row: AccountRow) => {
        switch (row.link) {
            case 'set-up':
            case 'hub':
                return tRoot('depositAccounts.list.badgeSetUp')
            case 'step':
                return row.addressStep ? tRoot('kyc.supplement.proofOfAddressCta') : t('stepCta')
            case 'support':
            case 'ask-support':
                return tCommon('contactSupport')
            default:
                return null
        }
    }
    const name = (corridor: DepositCorridor, title: string, sub?: string) => (
        <span className="flex items-center gap-2 text-foreground-primary">
            <CorridorFlag iso2={DEPOSIT_RAILS[corridor].flagIso2} />
            <span className="flex flex-col">
                <span className="text-body-m-semibold">{title}</span>
                {sub && <span className="text-body-s text-foreground-secondary">{sub}</span>}
            </span>
        </span>
    )
    const pillAndLink = (row: AccountRow) => (
        <span className="flex flex-wrap items-center justify-end gap-2">
            <StatusPill word={row.word} />
            {row.link && (
                <LinkButton
                    data-testid={`verification-account-link-${row.currency}`}
                    onClick={() => (row.link === 'ask-support' ? setNested('limit') : onLink(row.link!, row))}
                >
                    {linkLabel(row)}
                </LinkButton>
            )}
        </span>
    )
    const accountRow = (row: AccountRow) => (
        <DataRow
            key={row.corridor}
            label={name(row.corridor, t('accountName', { currency: row.currency }))}
            value={pillAndLink(row)}
        />
    )
    const group = (title: ReactNode, rows: ReactNode, trailing?: ReactNode) => (
        <Section title={title} trailing={trailing}>
            <Card position="solo" className="divide-y divide-dashed divide-border-default px-4 py-0">
                {rows}
            </Card>
        </Section>
    )

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-accounts-drawer">
                    <DrawerStatusHeader title={tRoot('depositAccounts.list.heldTitle')} word={model.word} />
                    <DrawerDescription className="text-body-m text-foreground-secondary">
                        {t('accountsSubtitle')}
                    </DrawerDescription>

                    {model.held.length > 0 &&
                        group(
                            t('heldTitle', model.slots),
                            model.held.map(accountRow),
                            <button
                                type="button"
                                aria-label={t('limitHelpLabel')}
                                data-testid="verification-limit-help"
                                onClick={() => setNested('limit')}
                                className="relative inline-flex items-center after:absolute after:-inset-3.5"
                            >
                                <Icon name="question-mark" size={16} />
                            </button>
                        )}
                    {model.open.length > 0 &&
                        group(t(model.held.length ? 'openAnotherTitle' : 'openTitle'), model.open.map(accountRow))}
                    {model.other &&
                        group(
                            t('otherCurrenciesTitle'),
                            model.other.kind === 'line' ? (
                                <DataRow
                                    label={
                                        <span className="text-body-m-semibold text-foreground-primary">
                                            {model.other.currencies.join(', ')}
                                        </span>
                                    }
                                    value={
                                        <LinkButton onClick={() => setNested('limit')}>
                                            {tCommon('contactSupport')}
                                        </LinkButton>
                                    }
                                />
                            ) : (
                                model.other.rows.map(accountRow)
                            )
                        )}
                    {(model.transfers.length > 0 || model.pixSend) &&
                        group(t('transfersTitle'), [
                            ...model.transfers.map((row) => (
                                <DataRow
                                    key={row.corridor}
                                    label={name(row.corridor, row.currency, t('depositAndWithdraw'))}
                                    value={pillAndLink(row)}
                                />
                            )),
                            model.pixSend && (
                                <DataRow
                                    key="pix-send"
                                    label={name('PIX_BR', t('pix'), tRoot('profile.unlockPayments.pixSendNote'))}
                                    value={<StatusPill word={model.pixSend} />}
                                />
                            ),
                        ])}

                    <div className="flex flex-col items-start gap-1">
                        {model.otherWays && <LinkButton onClick={onOtherWays}>{t('otherWays')}</LinkButton>}
                        <LinkButton onClick={() => setNested('providers')}>{t('providersAndLimits')}</LinkButton>
                    </div>
                    <Button variant="primary" className="w-full" onClick={onClose}>
                        {tCommon('gotIt')}
                    </Button>
                </div>
                <AccountLimitDrawer
                    open={nested === 'limit'}
                    onClose={() => setNested(null)}
                    onContactSupport={onContactSupport}
                />
                <ProvidersLimitsDrawer
                    open={nested === 'providers'}
                    onClose={() => setNested(null)}
                    accountsProvider={providers.accounts}
                    transferProviders={providers.transfers}
                    onLimits={onLimits}
                />
            </DrawerContent>
        </Drawer>
    )
}
