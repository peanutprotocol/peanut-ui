'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Accordion } from '@/components/0_Bruddle/Accordion'
import { Button } from '@/components/0_Bruddle/Button'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Callout } from '@/components/0_Bruddle/Callout'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import DocsLink from '@/components/Global/DocsLink'
import NavHeader from '@/components/Global/NavHeader'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { ProviderHelp } from '@/components/Provider/ProviderHelp'
import { PROVIDERS } from '@/constants/providers.consts'
import { useBridgeProviderId } from '@/hooks/useBridgeProviderId'
import { corridorNeedsReference } from '../instructionRows'
import { formatEffectiveDate } from '@/utils/format.utils'
import type { ClaimableCorridor, DepositRail } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { DepositFeeLine } from './DepositFeeLine'
import { DepositRuleList } from './DepositRuleList'

/** Section 8A of the terms; DocsLink retargets it at the reader's locale. */
const VIRTUAL_ACCOUNT_TERMS_HREF = '/en/terms#virtual-accounts'

/**
 * The claim step — the one screen where the user decides to hold an account.
 *
 * It sells the outcome (a real account, not a lookup) before it asks for the
 * tap: three one-line benefit rows for what the account actually buys them,
 * and the conditions — a bank's rules, not ours — held to one Callout above
 * the CTA rather than stacked into the page.
 *
 * Who may pay in is stated here, behind one closed toggle in the details
 * screen's card style, in the lines the details screen uses and through the
 * same resolver and `DepositRuleList`: the backend runs it before an account
 * exists and returns the terms as `claimable`. A user who reads
 * "anyone can pay you" only AFTER opening the account was deciding blind, and
 * on the corridors where a stranger's payment is sent back that is the one
 * fact they needed first.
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
    isUnavailable = false,
    isPaused = false,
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
    /** the backend refused to open an account for this user at all */
    isUnavailable?: boolean
    /** the rail is paused for everyone (`RAIL_PAUSED`): no claim passes until it reopens */
    isPaused?: boolean
    /** a swap only: one transfer in this currency, which needs no swap */
    onTopUp?: () => void
    onClaim: () => void
    onBack: () => void
}) {
    const { t, arrivalShort, ruleLines } = useDepositAccountCopy()
    // "Good to know" already exists as a title for a bank's-rules-not-ours
    // aside (BalanceWarningDrawer) — reused rather than re-authored so the
    // catalog does not carry two English strings with two translations.
    const tGlobal = useTranslations('global')
    const tProvider = useTranslations('provider')
    const locale = useLocale()
    // the user's one account, never used, which this one replaces
    const swapFrom = terms?.swapFrom
    const bridgeProviderId = useBridgeProviderId()
    // only bridge corridors are claimable, but the rail says so rather than this screen assuming it
    const providerId = rail.provider === 'bridge' ? bridgeProviderId : null

    // The floor is one of these lines, and the screen states each rule once.
    const rules = terms ? ruleLines(terms.matching, terms.rules, userName) : undefined
    // The terms were resolved without one input, and only the dollar rail
    // reads it: the state on the user's residence can forbid a third-party
    // payment outright. The lines below are the rail's published terms without
    // it, so the screen names the rule still to be confirmed rather than
    // implying there is none.
    const statePending = terms?.preview === true && rail.currency === 'USD'

    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onBack} />
            <div className="flex flex-col gap-6">
                <TitleBlock
                    size="s"
                    title={t(swapFrom ? 'claim.swapTitle' : 'claim.heading', { currency: rail.currency })}
                    description={
                        // we closed the last account here because no money arrived: say so before offering a new one
                        swapFrom
                            ? t('claim.swapBody', { from: swapFrom.currency })
                            : terms?.closedUnusedAt
                              ? t('claim.closedUnused', {
                                    day: formatEffectiveDate(terms.closedUnusedAt, locale) ?? '',
                                })
                              : t(
                                    // who may pay, as the claim terms say (TASK-24913): only the holder (a Texas
                                    // resident's USD), businesses but not individuals (EUR, GBP, COP), or anyone
                                    terms?.rules?.thirdPartyIndividual?.policy === 'unavailable'
                                        ? terms.rules.thirdPartyBusiness === 'unavailable'
                                            ? 'claim.subheadingOwnAccounts'
                                            : 'claim.subheadingBusinessPayers'
                                        : 'claim.subheading'
                                )
                    }
                />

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
                </ListGroup>

                {rules && (
                    <Accordion type="single" collapsible>
                        <Accordion.Item value="who-can-pay">
                            <Accordion.Trigger>{t('claim.whoCanPay')}</Accordion.Trigger>
                            <Accordion.Content className="flex flex-col gap-3">
                                <DepositRuleList lines={rules} />
                                {statePending && (
                                    <p className="text-body-xs text-foreground-secondary">{t('claim.statePending')}</p>
                                )}
                            </Accordion.Content>
                        </Accordion.Item>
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
            <PageStack.Footer>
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
                        priority="error"
                        title={t('claim.errorTitle')}
                        ctas={
                            onContactSupport ? [{ label: t('gate.supportCta'), onClick: onContactSupport }] : undefined
                        }
                    >
                        {error}
                    </Callout>
                ) : (
                    <Callout
                        priority="helper"
                        title={tGlobal('balanceWarningModal.goodToKnow')}
                        items={[
                            // what it costs, before the account is opened
                            <DepositFeeLine key="fee" rail={rail} />,
                            ...(swapFrom ? [t('claim.swapCloses', { from: swapFrom.currency })] : []),
                            ...(terms?.closesIfUnused ? [t('claim.closesIfUnused')] : []),
                            // A euro account is a shared SEPA one, so the IBAN can
                            // be issued in another EU country — said plainly here so
                            // a user who reached it by picking, say, France is not
                            // surprised by a non-French IBAN.
                            ...(rail.corridor === 'SEPA_EU' ? [t('claim.faqSepaShared')] : []),
                            // Colombian details can carry a reference, and then
                            // every transfer needs it. Nobody knows before the
                            // account is open, so that sentence is conditional.
                            corridorNeedsReference(rail.corridor)
                                ? t('claim.conditionReference')
                                : t('claim.conditionNoReference'),
                        ]}
                    />
                )}
                {!isUnavailable && !isPaused && (
                    <>
                        <Button
                            variant="primary"
                            className="w-full"
                            loading={isClaiming}
                            disabled={isClaiming}
                            data-testid="claim-account"
                            onClick={onClaim}
                        >
                            {t(swapFrom ? 'claim.swapTitle' : 'claim.cta', { currency: rail.currency })}
                        </Button>
                        {onTopUp && (
                            <Button variant="secondary" className="w-full" disabled={isClaiming} onClick={onTopUp}>
                                {t('gate.topUpCta')}
                            </Button>
                        )}
                        {/* The terms the tap agrees to: the provider's own, named by
                            their title. It sits under the button, so the shell
                            reservation still clears the button. */}
                        {providerId && PROVIDERS[providerId].termsUrl && PROVIDERS[providerId].termsName ? (
                            <p className="text-center text-body-xs text-foreground-secondary">
                                {t.rich('claim.providerTerms', {
                                    termsName: tProvider(`termsName.${PROVIDERS[providerId].termsName}`),
                                    terms: (chunks) => (
                                        <a
                                            href={PROVIDERS[providerId].termsUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="underline underline-offset-2"
                                        >
                                            {chunks}
                                        </a>
                                    ),
                                })}
                            </p>
                        ) : (
                            <p className="text-center text-body-xs text-foreground-secondary">
                                {t.rich('claim.termsAgreement', {
                                    currency: rail.currency,
                                    terms: (chunks) => (
                                        <DocsLink
                                            href={VIRTUAL_ACCOUNT_TERMS_HREF}
                                            className="underline underline-offset-2"
                                        >
                                            {chunks}
                                        </DocsLink>
                                    ),
                                })}
                            </p>
                        )}
                    </>
                )}
            </PageStack.Footer>
        </PageStack>
    )
}
