'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Section } from '@/components/0_Bruddle/Section'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { Icon } from '@/components/Global/Icons/Icon'
import type { WorkingRouteKind } from '@/features/add-money/workingRoute'
import { CorridorFlag } from '@/features/deposit-accounts/components/CorridorFlag'
import { DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import type { MantecaLimitIncreaseGeo } from '@/services/manteca-limit-increase'
import type { ProviderId } from '@/types/provider.types'
import { useLocale, useTranslations } from 'next-intl'
import { formatBankAmount } from '@/utils/currency'
import { formatEffectiveDate } from '@/utils/format.utils'
import { useState, type ReactNode } from 'react'
import {
    accountsDrawerButtons,
    rowPill,
    type AccountLink,
    type AccountRow,
    type AccountsDrawerButton,
    type AccountsDrawerModel,
    type SupportLine,
} from '../accountsDrawerModel'
import { AccountLimitDrawer } from './AccountLimitDrawer'
import { ProvidersLimitsDrawer } from './ProvidersLimitsDrawer'

/**
 * The Accounts drawer (TASK-25133, spec 5.1): "My bank accounts" (every bank currency, held or not)
 * and the transfers. Each row is a name and one pill; a link beside it
 * names the one thing to do. Support is never on a row: it is a button under the list, with the reason
 * (TASK-26181). Providers and limits sit behind one link. It opens straight on
 * "My bank accounts": no title row, group pill or subtitle of its own (Aleks, 29 Nov 2026), so
 * its name is for screen readers only.
 */
export function AccountsDrawer({
    open,
    onClose,
    model,
    providers,
    onLink,
    onOtherWays,
    workingRoute,
    onContactSupport,
    onSupportCase,
    mantecaHelp,
    onRequestHigherLimit,
    onLateWait,
    nestedDrawer,
}: {
    open: boolean
    onClose: () => void
    model: AccountsDrawerModel
    providers: { accounts: ProviderId; transfers: ProviderId[] }
    /** a row's link: set up, the step, a held account's details, or a paused rail's drawer */
    onLink: (link: Exclude<AccountLink, 'ask-support'>, row: AccountRow) => void
    onOtherWays: () => void
    /** the one add-money route that works for this user now (crypto deposit, or enabled local rail) */
    workingRoute?: { kind: WorkingRouteKind; onOpen: () => void }
    /** the limit drawer's button: more accounts */
    onContactSupport: () => void
    /** the drawer's own button: the refused and closed accounts (`model.supportCase`) */
    onSupportCase: () => void
    /** added to Manteca's info drawer in "Providers and limits" */
    mantecaHelp?: { providerId: ProviderId | null; content: ReactNode; hasAction: boolean; onSheetChange?: () => void }
    onRequestHigherLimit?: (geo: MantecaLimitIncreaseGeo) => void
    /** a wait of over a week: support chases it */
    onLateWait: () => void
    /** a drawer the host opens over this one, nested in it (Bridge's terms, `BankSetupDrawer`) */
    nestedDrawer?: ReactNode
}) {
    const t = useTranslations('verification.drawers')
    const tAction = useTranslations('verification.actionSummary')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const [nested, setNested] = useState<'limit' | 'providers' | null>(null)

    const allRows = [...model.mine, ...model.transfers]
    const isUnderReview = allRows.some((row) => row.word === 'under_review')
    // the bank wording and the deletion note are about a bank account in review, not a transfer (ARS, BRL)
    const bankUnderReview = model.mine.some((row) => row.word === 'under_review')
    const reviewLine = bankUnderReview ? t('bankReviewing') : t('reviewing')
    const buttons = accountsDrawerButtons(model, !!workingRoute)
    const showsRoute = buttons.primary === 'route' || buttons.secondary === 'route'
    // the step on the button is not repeated on its bank rows; a transfer's step is its own and keeps its link
    const stepOnButton = (row: AccountRow) =>
        buttons.primary === 'step' && row.link === 'step' && (!model.otherSteps || row === model.sharedStep)

    const linkLabel = (row: AccountRow) => {
        switch (row.link) {
            case 'set-up':
            case 'hub':
                if (row.swap) return t('switchCta')
                if (row.switchOn) return tRoot('depositAccounts.paused.cta')
                return tRoot('depositAccounts.list.badgeSetUp')
            case 'step':
                if (row.addressStep) return tRoot('kyc.supplement.proofOfAddressCta')
                if (row.postalStep) return tRoot('depositAccounts.postalCorrection.title')
                if (row.actionSummary) return tAction(row.actionSummary)
                return t('stepCta')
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
    const pillAndLink = (row: AccountRow, hidesStep = false) => {
        const { link } = row
        const showsLink = link === 'set-up' || link === 'hub' || (link === 'step' && !hidesStep)
        return (
            <span className="flex flex-wrap items-center justify-end gap-2">
                <StatusPill word={rowPill(row)} />
                {showsLink && (
                    <LinkButton
                        data-testid={`verification-account-link-${row.currency}`}
                        onClick={() => onLink(link, row)}
                    >
                        {linkLabel(row)}
                    </LinkButton>
                )}
            </span>
        )
    }
    // a held account that takes money: the whole row opens its bank details, as a held account does on the
    // limit drawer (ui#4358). A paused row opens the paused drawer the same way, and a row at the limit the "?".
    // on every row a pill never shrinks, so on a narrow phone the link goes under it, then the name wraps
    const accountRow = (row: AccountRow) => {
        const { link } = row
        const day = formatEffectiveDate(row.closesAt, locale)
        const onRowTap =
            link === 'details' || link === 'paused'
                ? () => onLink(link, row)
                : link === 'ask-support'
                  ? () => setNested('limit')
                  : undefined
        return (
            <DataRow
                key={row.corridor}
                label={name(
                    row.corridor,
                    t('accountName', { currency: row.currency }),
                    day
                        ? tRoot(`depositAccounts.${row.endKey ?? 'list.closesOn'}`, { day })
                        : row.price &&
                              tRoot('depositAccounts.list.priceFor', {
                                  price: formatBankAmount(row.price.priceUsd, 'USD'),
                                  months: row.price.months,
                              })
                )}
                value={pillAndLink(row, stepOnButton(row))}
                wrapLabel
                wrapValue
                onClick={onRowTap}
                trailing={onRowTap ? <Icon name="chevron-right" size={20} /> : undefined}
            />
        )
    }
    const group = (title: ReactNode, rows: ReactNode, trailing?: ReactNode, intro?: ReactNode) => (
        <Section title={title} trailing={trailing}>
            {intro}
            <Card position="solo" className="divide-y divide-dashed divide-border-default px-4 py-0">
                {rows}
            </Card>
        </Section>
    )

    // with the working route or support as the button, "Nothing to do for now." would contradict it
    const wait = (sentence: string) =>
        buttons.primary === 'route' || model.supportCase ? sentence : `${sentence} ${t('nothingToDo')}`
    // A review can take days, and people deleted their account to retry it (Dec 19 China wave)
    const reviewDeleteNote = tRoot('depositAccounts.gate.reviewDeleteNote')
    const waitMessage = model.lateWait
        ? null
        : isUnderReview
          ? bankUnderReview
              ? `${wait(reviewLine)} ${reviewDeleteNote}`
              : wait(reviewLine)
          : allRows.some((row) => row.word === 'getting_ready')
            ? wait(t('settingUp'))
            : null

    const supportLines = model.supportCase?.lines ?? []
    // "this account" is unclear under a list of several accounts, next to another reason, or next to a
    // line about an account that waits
    const namesAccounts =
        supportLines.length > 1 ||
        (supportLines.length > 0 && (model.mine.length > 1 || !!waitMessage || model.lateWait))
    const supportLine = ({ kind, reasonKey, currencies }: SupportLine) => {
        const count = currencies.length
        const line = reasonKey
            ? tRoot(reasonKey as never)
            : kind === 'closed'
              ? t('closedBody', { count })
              : t(count > 1 ? 'refusedManyBody' : 'refusedBody')
        return namesAccounts ? `${currencies.join(', ')}: ${line}` : line
    }

    const button = (action: AccountsDrawerButton, variant: 'primary' | 'secondary') => {
        const content = {
            support: { label: tCommon('contactSupport'), onClick: onSupportCase, testId: 'verification-support-cta' },
            step: {
                label: model.sharedStep && linkLabel(model.sharedStep),
                onClick: () => onLink('step', model.sharedStep!),
                testId: 'verification-shared-step-cta',
            },
            route: {
                label: workingRoute && tRoot('addMoney.workingRoute.primary', { kind: workingRoute.kind }),
                onClick: workingRoute?.onOpen,
                testId: 'verification-working-route-cta',
            },
            'got-it': { label: tCommon('gotIt'), onClick: onClose, testId: undefined },
        }[action]
        return (
            <Button variant={variant} className="w-full" onClick={content.onClick} data-testid={content.testId}>
                {content.label}
            </Button>
        )
    }

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            {/* The list scrolls and the buttons under it stay in view. The drawer's own area does not scroll here; it
                keeps the height limit, the safe area and the room for the button's shadow. pb-2 under "Not now" adds the
                rest of that link's 44px tap area. */}
            <DrawerContent
                className="py-4"
                scrollAreaClassName="flex flex-col overflow-hidden after:shrink-0"
                accessibleTitle={tRoot('depositAccounts.list.heldTitle')}
            >
                <div className="flex min-h-0 flex-col" data-testid="verification-accounts-drawer">
                    {/* -mx-4 px-4 keeps the drawer's gutter in the scroll box: the "?" tap area would scroll it sideways */}
                    <div
                        className="-mx-4 scrollbar-none flex min-h-0 flex-col gap-4 overflow-auto px-4"
                        data-testid="verification-accounts-list"
                    >
                        {model.mine.length > 0 &&
                            group(
                                t('myAccountsTitle'),
                                model.mine.map(accountRow),
                                <button
                                    type="button"
                                    aria-label={t('limitHelpLabel')}
                                    data-testid="verification-limit-help"
                                    onClick={() => setNested('limit')}
                                    className="relative inline-flex items-center after:absolute after:-inset-3.5"
                                >
                                    <Icon name="question-mark" size={16} />
                                </button>,
                                // read before Set up: an opened account cannot change currency (Dec 19 China wave)
                                model.slotsLeft !== undefined && (
                                    <p
                                        className="text-body-s text-foreground-secondary"
                                        data-testid="verification-accounts-limit"
                                    >
                                        {tRoot('depositAccounts.list.accountLimitNotice', { left: model.slotsLeft })}
                                    </p>
                                )
                            )}
                        {/* right under the accounts it is about: the transfers below can work */}
                        {supportLines.length > 0 && (
                            <div
                                className="flex flex-col gap-1 text-body-m text-foreground-primary"
                                data-testid="verification-accounts-reason"
                            >
                                {supportLines.map((line) => (
                                    <p key={line.currencies[0]}>{supportLine(line)}</p>
                                ))}
                            </div>
                        )}
                        {(model.transfers.length > 0 || model.arsPay || model.pixSend) &&
                            group(t('transfersTitle'), [
                                ...model.transfers.map((row) => (
                                    <DataRow
                                        key={row.corridor}
                                        label={name(row.corridor, row.currency, t('depositAndWithdraw'))}
                                        value={pillAndLink(row)}
                                        wrapLabel
                                        wrapValue
                                    />
                                )),
                                model.arsPay && (
                                    <DataRow
                                        key="ars-pay"
                                        label={name('BANK_TRANSFER_AR', 'ARS', t('arsPayNote'))}
                                        value={<StatusPill word={model.arsPay} />}
                                        wrapLabel
                                        wrapValue
                                    />
                                ),
                                model.pixSend && (
                                    <DataRow
                                        key="pix-send"
                                        label={name('PIX_BR', t('pix'), tRoot('profile.unlockPayments.pixSendNote'))}
                                        value={<StatusPill word={model.pixSend} />}
                                        wrapLabel
                                        wrapValue
                                    />
                                ),
                            ])}

                        {model.lateWait && (
                            <p className="text-body-m text-foreground-primary">
                                {isUnderReview
                                    ? [reviewLine, tRoot('verification.late.body'), bankUnderReview && reviewDeleteNote]
                                          .filter(Boolean)
                                          .join(' ')
                                    : tRoot('verification.late.body')}
                            </p>
                        )}
                        {waitMessage && (
                            <p
                                className={
                                    isUnderReview
                                        ? 'text-body-m text-foreground-primary'
                                        : 'text-body-m text-foreground-secondary'
                                }
                                data-testid="verification-accounts-wait"
                            >
                                {waitMessage}
                            </p>
                        )}
                        {buttons.primary === 'step' &&
                            !model.supportCase &&
                            !waitMessage &&
                            !model.lateWait &&
                            model.sharedStepMultiple && (
                                <p
                                    className="text-body-m text-foreground-secondary"
                                    data-testid="verification-accounts-shared-step"
                                >
                                    {t('sharedStepBody')}
                                </p>
                            )}
                        <div className="flex flex-col items-start gap-1">
                            {model.lateWait && !model.supportCase && (
                                <LinkButton onClick={onLateWait}>{tRoot('verification.late.messageUs')}</LinkButton>
                            )}
                            {model.otherWays && !showsRoute && (
                                <LinkButton onClick={onOtherWays}>{t('otherWays')}</LinkButton>
                            )}
                            <LinkButton
                                data-testid="verification-providers-link"
                                onClick={() => setNested('providers')}
                            >
                                {t('providersAndLimits')}
                            </LinkButton>
                        </div>
                    </div>
                    <div className="flex shrink-0 flex-col gap-4 pt-4">
                        <div className="flex flex-col gap-3">
                            {button(buttons.primary, 'primary')}
                            {buttons.secondary && button(buttons.secondary, 'secondary')}
                        </div>
                        {buttons.primary === 'step' && !buttons.secondary && (
                            <div className="mt-2 flex justify-center pb-2">
                                <LinkButton onClick={onClose} data-testid="verification-accounts-not-now">
                                    {t('notNow')}
                                </LinkButton>
                            </div>
                        )}
                    </div>
                </div>
                <AccountLimitDrawer
                    open={nested === 'limit'}
                    onClose={() => setNested(null)}
                    onContactSupport={onContactSupport}
                    holders={model.holders}
                    limit={model.limit}
                    offer={model.offer}
                    canSwitch={model.mine.some((row) => row.swap)}
                />
                <ProvidersLimitsDrawer
                    open={nested === 'providers'}
                    onClose={() => setNested(null)}
                    accountsProvider={providers.accounts}
                    transferProviders={providers.transfers}
                    mantecaHelp={mantecaHelp}
                    onRequestHigherLimit={
                        onRequestHigherLimit
                            ? (geo) => {
                                  setNested(null)
                                  onRequestHigherLimit(geo)
                              }
                            : undefined
                    }
                />
                {nestedDrawer}
            </DrawerContent>
        </Drawer>
    )
}
