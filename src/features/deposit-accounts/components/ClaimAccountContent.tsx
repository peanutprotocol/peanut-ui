'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { useState } from 'react'
import { Accordion } from '@/components/0_Bruddle/Accordion'
import { Button } from '@/components/0_Bruddle/Button'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Callout } from '@/components/0_Bruddle/Callout'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import ActionModal from '@/components/Global/ActionModal'
import NavHeader from '@/components/Global/NavHeader'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { ProviderHelp } from '@/components/Provider/ProviderHelp'
import { PROVIDERS } from '@/constants/providers.consts'
import { useBridgeProviderId } from '@/hooks/useBridgeProviderId'
import { maskedDigits } from '../accountDigits'
import { corridorNeedsReference } from '../instructionRows'
import { payersSubheadingKey } from '../payersSubheading'
import { formatBankAmount } from '@/utils/currency'
import type { ClaimableCorridor, DepositRail, ExtraAccountOffer, SwapFrom } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { AccountTermsLine } from './AccountTermsLine'
import { AccountWait } from './AccountWait'
import { DepositLimitsAccordionItem } from './DepositLimitsAccordionItem'
import { TermRows } from './TermRows'

/** the size of the payment screen, so both "switch it on" screens carry the same one-line title */
const PAUSED_TITLE_CLASSES = 'py-2 text-heading-xs md:py-1 md:text-heading-s'

/**
 * The claim step — the one screen where the user decides to hold an account.
 *
 * It sells the outcome (a real account, not a lookup) before it asks for the
 * tap: three one-line benefit rows for what the account actually buys them,
 * and the conditions — a bank's rules, not ours — held to one Callout above
 * the CTA rather than stacked into the page.
 *
 * Who may pay in is stated here, behind one closed toggle in the details
 * screen's card style, in the rows the details screen uses and through the
 * same resolver and `DepositLimitsAccordionItem`: the backend runs it before an account
 * exists and returns the terms as `claimable`. A user who reads
 * "anyone can pay you" only AFTER opening the account was deciding blind, and
 * on the corridors where a stranger's payment is sent back that is the one
 * fact they needed first.
 *
 * A paused account is switched on again here: rows then say what the pause did, in place of what an account is
 * good for.
 *
 * Without a `claimable` entry — an API that predates the preview — the step
 * keeps its old sentence and says the terms come with the account. It never
 * invents them.
 */
export function ClaimAccountContent({
    rail,
    terms,
    userName,
    isClaiming,
    error,
    onContactSupport,
    onRefresh,
    isWaiting = false,
    isRefused = false,
    isUnavailable = false,
    isPaused = false,
    freeAccounts,
    offer,
    onKeepBoth,
    onTopUp,
    onClaim,
    onBack,
}: {
    rail: DepositRail
    /** the terms this corridor would carry, as the backend resolved them */
    terms?: ClaimableCorridor
    /** the name a payer reads where the account is NOT in the user's own name */
    userName: string
    isClaiming: boolean
    error?: string
    /** set where a retry alone may never clear the error, so the error also offers a person */
    onContactSupport?: () => void
    onRefresh?: () => void
    /** the provider has not answered yet, so nothing failed */
    isWaiting?: boolean
    /** the provider refuses every retry: support is the only way on */
    isRefused?: boolean
    /** the backend refused to open an account for this user at all */
    isUnavailable?: boolean
    /** the rail is paused for everyone (`RAIL_PAUSED`): no claim passes until it reopens */
    isPaused?: boolean
    /** how many accounts are free for this user; undefined where the API does not say */
    freeAccounts?: number
    /** what one more account costs; without it nothing here speaks of a price */
    offer?: ExtraAccountOffer
    /** a swap only: pay for this account and keep the other */
    onKeepBoth?: () => void
    /** a swap only: one transfer in this currency, which needs no swap */
    onTopUp?: () => void
    /** with the account the user confirmed to close, when this is a swap */
    onClaim: (confirmedSwap?: SwapFrom) => void
    onBack: () => void
}) {
    const { t, arrivalShort, ruleLines } = useDepositAccountCopy()
    // "Good to know" already exists as a title for a bank's-rules-not-ours
    // aside (BalanceWarningDrawer) — reused rather than re-authored so the
    // catalog does not carry two English strings with two translations.
    const tCommon = useTranslations('common')
    const tGlobal = useTranslations('global')
    const tProvider = useTranslations('provider')
    const format = useFormatter()
    // the user's one account, never used, which this one replaces
    const swapFrom = terms?.swapFrom
    // we closed their last account here, and the API asks our provider for that one before it opens a new one
    const reopens = !swapFrom && !!terms?.reopens
    const closedLast4 = reopens ? terms?.closedAccountLast4 : undefined
    const [confirmsSwap, setConfirmsSwap] = useState(false)
    const bridgeProviderId = useBridgeProviderId()
    // only bridge corridors are claimable, but the rail says so rather than this screen assuming it
    const providerId = rail.provider === 'bridge' ? bridgeProviderId : null

    // The floor is one of these lines, and the screen states each rule once.
    const rules = terms ? ruleLines(terms.matching, terms.rules, userName) : []
    // The terms were resolved without one input, and only the dollar rail
    // reads it: the state on the user's residence can forbid a third-party
    // payment outright. The lines below are the rail's published terms without
    // it, so the screen names the rule still to be confirmed rather than
    // implying there is none.
    const statePending = terms?.preview === true && rail.currency === 'USD'

    const goodToKnow = [
        // A euro account is a shared SEPA one, so the IBAN can
        // be issued in another EU country — said plainly here so
        // a user who reached it by picking, say, France is not
        // surprised by a non-French IBAN.
        ...(rail.corridor === 'SEPA_EU' ? [t('claim.faqSepaShared')] : []),
        // Colombian details can carry a reference, and then
        // every transfer needs it. Nobody knows before the
        // account is open, so that sentence is conditional.
        corridorNeedsReference(rail.corridor) ? t('claim.conditionReference') : t('claim.conditionNoReference'),
    ]

    const { currency } = rail
    const { paused } = terms ?? {}
    if (paused?.switchingOn) {
        return (
            <PageStack>
                <NavHeader title={t('paused.titleBar')} titleClassName={PAUSED_TITLE_CLASSES} onPrev={onBack} />
                <AccountWait
                    icon="clock"
                    title={t('paused.switchingTitle', { currency })}
                    body={t('paused.switchingBody')}
                    cta={
                        terms?.switchOnTimedOut && onRefresh
                            ? { label: tCommon('tryAgain'), onClick: onRefresh }
                            : undefined
                    }
                />
            </PageStack>
        )
    }
    // "free" is a choice only where more accounts cost money: the pick is then the one that does not
    const free = offer && !swapFrom && !paused && !reopens ? freeAccounts : undefined
    const price = offer && {
        price: formatBankAmount(offer.priceUsd, 'USD'),
        months: offer.months,
    }
    const heading = swapFrom
        ? t('claim.swapTitle', { currency })
        : closedLast4
          ? t(paused ? 'paused.titleWithDigits' : 'claim.reopenTitleWithDigits', {
                currency,
                digits: maskedDigits(closedLast4),
            })
          : t(paused ? 'paused.title' : reopens ? 'claim.reopenTitle' : 'claim.heading', { currency })
    const cta = swapFrom
        ? t('claim.swapTitle', { currency })
        : paused
          ? t('paused.cta')
          : t(reopens ? 'claim.reopenTitle' : free ? 'claim.ctaFree' : 'claim.cta', { currency })

    return (
        <PageStack>
            <NavHeader
                title={t(paused ? 'paused.titleBar' : 'title')}
                titleClassName={paused ? PAUSED_TITLE_CLASSES : undefined}
                onPrev={onBack}
            />
            <div className="flex flex-col gap-6">
                <TitleBlock
                    size="s"
                    title={heading}
                    description={
                        // we closed the last account here because it was not used: say so before offering a new one
                        swapFrom
                            ? t('claim.swapBody', { from: swapFrom.currency })
                            : paused
                              ? undefined
                              : terms?.closedUnusedAt
                                ? t(reopens ? 'claim.closedUnusedReopen' : 'claim.closedUnused', {
                                      currency: rail.currency,
                                      day: format.dateTime(new Date(terms.closedUnusedAt), {
                                          month: 'long',
                                          day: 'numeric',
                                          timeZone: 'UTC',
                                      }),
                                  })
                                : t(payersSubheadingKey(terms?.rules))
                    }
                />

                {paused && (
                    <TermRows
                        rows={[
                            [t('pay.balance'), t('paused.balanceSafe')],
                            [t('paused.paymentsTo'), t('paused.paymentsReturn')],
                            [t('title'), t('paused.detailsMayChange')],
                            [t('pay.price'), t('fees.free')],
                        ]}
                    />
                )}
                {!paused && (
                    <ListGroup>
                        {/* who holds the account, before what it does (TASK-23295) */}
                        {providerId && (
                            <ListItem
                                leading={<IconBubble {...CONCEPT_ICONS.bank} size="s" className="self-start" />}
                                title={tProvider('label.accountProvider')}
                                trailing={
                                    <span className="flex items-center gap-2 text-label-l text-foreground-primary">
                                        {PROVIDERS[providerId].brand}
                                        <ProviderHelp providerId={providerId} prospective />
                                    </span>
                                }
                            />
                        )}
                        <ListItem
                            leading={<IconBubble icon="wallet" size="s" color="blue" className="self-start" />}
                            title={t('claim.benefitBalance')}
                        />
                        <ListItem
                            leading={<IconBubble icon="clock" size="s" color="blue" className="self-start" />}
                            title={arrivalShort(rail.corridor)}
                        />
                        <ListItem
                            leading={<IconBubble icon="link" size="s" color="blue" className="self-start" />}
                            title={t('claim.benefitStable')}
                        />
                        {/* a condition, not a benefit: gray, and with the time it takes */}
                        {/* one rule per row: where both are on, the longer one names the shorter */}
                        {terms?.closesIfUnused && !terms.pausesIfIdle && (
                            <ListItem
                                leading={<IconBubble icon="info" size="s" color="gray" className="self-start" />}
                                title={t('claim.closesIfUnused')}
                                body={t('claim.closesIfUnusedBody')}
                                bodyWrap
                            />
                        )}
                        {terms?.pausesIfIdle && (
                            <ListItem
                                leading={<IconBubble icon="info" size="s" color="gray" className="self-start" />}
                                title={t('claim.pausesIfIdle')}
                                body={t(
                                    terms.closesIfUnused ? 'claim.pausesIfIdleOrUnusedBody' : 'claim.pausesIfIdleBody'
                                )}
                                bodyWrap
                            />
                        )}
                        {free !== undefined && price && (
                            <ListItem
                                leading={<IconBubble {...CONCEPT_ICONS.balance} size="s" className="self-start" />}
                                title={t('claim.freeAccounts', { limit: free })}
                                body={t('claim.moreCost', price)}
                                bodyWrap
                                data-testid="free-account"
                            />
                        )}
                    </ListGroup>
                )}

                {!paused && (
                    <Accordion type="single" collapsible>
                        <DepositLimitsAccordionItem rail={rail} rules={rules}>
                            {statePending && (
                                <p className="text-body-xs text-foreground-secondary">{t('claim.statePending')}</p>
                            )}
                        </DepositLimitsAccordionItem>
                        {/* a swap keeps the one Callout for what it closes */}
                        {swapFrom && (
                            <Accordion.Item value="good-to-know">
                                <Accordion.Trigger title={tGlobal('balanceWarningModal.goodToKnow')} />
                                <Accordion.Content className="flex flex-col gap-3">
                                    {goodToKnow.map((fact, index) => (
                                        <p key={index} className="text-body-xs text-foreground-secondary">
                                            {fact}
                                        </p>
                                    ))}
                                </Accordion.Content>
                            </Accordion.Item>
                        )}
                    </Accordion>
                )}
            </div>
            {/*
             * The CTA ends the page (only the terms line follows it), and that
             * is load-bearing rather than taste. The shell reserves 6rem below the scroller to clear the
             * fixed bottom nav, and the reservation clears whatever ends the
             * page. With the Callout after it the reservation cleared the
             * Callout instead, and at 375x667 the button first painted at
             * y 602 against a nav that owns 597-667 — visibly there, 49px of it
             * behind the nav, and a tap on it switched tabs.
             */}
            <PageStack.Footer className={paused ? 'mt-0' : undefined}>
                {/* one Callout, max: an error the user must act on replaces
                    the general conditions rather than stacking beside them */}
                {isPaused ? (
                    /*
                     * The rail is paused for everyone, held accounts included, so
                     * this is the hub drawer's paused copy, not a failure, and
                     * the claim button goes: a retry is refused the same way.
                     */
                    <Callout
                        priority="attention"
                        title={t('list.railPausedTitle', { currency: rail.currency })}
                        ctas={
                            onContactSupport ? [{ label: t('gate.supportCta'), onClick: onContactSupport }] : undefined
                        }
                    >
                        {t('list.railPausedBody', { currency: rail.currency })}
                    </Callout>
                ) : isUnavailable ? (
                    /*
                     * Not a failure the user can retry their way out of: the
                     * rollout gate on the claim route, or a rail that is not
                     * served for them yet. Same words the corridor gate uses
                     * when it is only a wait, and never the backend's own
                     * sentence.
                     */
                    <Callout priority="attention" title={t('gate.notYetTitle')}>
                        {t('gate.notYetBody')}
                    </Callout>
                ) : error ? (
                    <Callout
                        priority={isWaiting ? 'attention' : 'error'}
                        title={t(
                            !isWaiting ? 'claim.errorTitle' : reopens ? 'claim.notReopenedYet' : 'claim.notOpenedYet'
                        )}
                        ctas={
                            onContactSupport && !isRefused
                                ? [{ label: t('gate.supportCta'), onClick: onContactSupport }]
                                : undefined
                        }
                    >
                        {error}
                    </Callout>
                ) : swapFrom ? (
                    <Callout priority="attention" title={t('claim.swapNoticeTitle', { from: swapFrom.currency })}>
                        {t('claim.swapCloses', { from: swapFrom.currency })}
                    </Callout>
                ) : paused ? null : (
                    <Callout priority="helper" title={tGlobal('balanceWarningModal.goodToKnow')} items={goodToKnow} />
                )}
                {isRefused && (
                    <Button variant="primary" className="w-full" onClick={onContactSupport}>
                        {t('gate.supportCta')}
                    </Button>
                )}
                {!isUnavailable && !isPaused && !isRefused && (
                    <>
                        <Button
                            variant="primary"
                            className="w-full"
                            loading={isClaiming}
                            disabled={isClaiming}
                            data-testid="claim-account"
                            onClick={() => (swapFrom ? setConfirmsSwap(true) : onClaim())}
                        >
                            {cta}
                        </Button>
                        {swapFrom && price && onKeepBoth && (
                            <Button
                                variant="secondary"
                                className="w-full"
                                disabled={isClaiming}
                                onClick={onKeepBoth}
                                data-testid="claim-keep-both"
                            >
                                {t('claim.keepBoth', price)}
                            </Button>
                        )}
                        {swapFrom && !onKeepBoth && onTopUp && (
                            <div className="flex flex-col gap-2">
                                <Button variant="secondary" className="w-full" disabled={isClaiming} onClick={onTopUp}>
                                    {t('claim.swapTopUp', { currency: rail.currency })}
                                </Button>
                                <p className="text-center text-body-xs text-foreground-secondary">
                                    {t('claim.swapTopUpBody', { currency: rail.currency, from: swapFrom.currency })}
                                </p>
                            </div>
                        )}
                        <AccountTermsLine rail={rail} action={paused ? 'switchOn' : reopens ? 'reopen' : 'open'} />
                    </>
                )}
            </PageStack.Footer>
            {swapFrom && (
                <ActionModal
                    tone="error"
                    icon="alert"
                    visible={confirmsSwap}
                    onClose={() => setConfirmsSwap(false)}
                    title={t('claim.swapConfirmTitle', { currency: rail.currency })}
                    description={t('claim.swapConfirmBody', { from: swapFrom.currency })}
                    ctas={[
                        {
                            text: t('claim.swapTitle', { currency: rail.currency }),
                            variant: 'primary',
                            'data-testid': 'claim-swap-confirm',
                            onClick: () => {
                                setConfirmsSwap(false)
                                onClaim(swapFrom)
                            },
                        },
                    ]}
                    tertiaryCta={{
                        text: t('claim.swapKeep', { from: swapFrom.currency }),
                        onClick: () => setConfirmsSwap(false),
                    }}
                />
            )}
        </PageStack>
    )
}
