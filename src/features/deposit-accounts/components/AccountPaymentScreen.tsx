'use client'

import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Accordion } from '@/components/0_Bruddle/Accordion'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import { apiErrorStatus, wireErrorCode } from '@/services/api-error'
import { formatBankAmount } from '@/utils/currency'
import { formatEffectiveDate } from '@/utils/format.utils'
import {
    trackAccountPaymentEnded,
    trackAccountPaymentTapped,
    trackAccountPaymentViewed,
    type AccountPaymentKind,
} from '../analytics'
import { paymentFor } from '../accountOrder'
import type { AccountPrice, ClaimableCorridor, DepositAccountView, DepositRail, ExtraAccountPayment } from '../types'
import { sentences } from '../sentences'
import { useAccountOrder } from '../useAccountOrder'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { AccountPayButton } from './AccountPayButton'
import { AccountPayment } from './AccountPayment'
import { AccountTermsLine } from './AccountTermsLine'
import { AccountWait } from './AccountWait'
import { DepositRuleList } from './DepositRuleList'

const TITLE = { open: 'pay.openTitle', switch_on: 'pay.switchOnTitle', renew: 'pay.renewTitle' } as const

/**
 * Six months of an account for a price: a new account, a paused one that comes back, or more time on one the user
 * holds. What it costs, for how long, what happens then and when the money comes back stand with the one button.
 */
export function AccountPaymentScreen({
    rail,
    account,
    terms,
    price,
    payments,
    userName,
    isOrdering = false,
    orderError,
    onOrder,
    onBack,
    onDone,
    onGated,
    onContactSupport,
}: {
    rail: DepositRail
    /** the account the user holds, when they pay for more months of it */
    account?: DepositAccountView
    /** the terms a new, or a paused, account carries */
    terms?: ClaimableCorridor
    /** what the offer, or the renewal, costs; absent when a payment goes on and nothing is on offer any more */
    price?: AccountPrice
    payments: readonly ExtraAccountPayment[]
    userName: string
    /** the claim that asks for a new account runs, or failed: it carries every check opening has */
    isOrdering?: boolean
    orderError?: string
    onOrder?: () => void
    onBack: () => void
    /** the account is open, or paid until a later day */
    onDone: () => void
    /** another check comes first; the accounts list names it */
    onGated: () => void
    onContactSupport: () => void
}) {
    const { t, ruleLines, claimErrorBody } = useDepositAccountCopy()
    const locale = useLocale()
    const tCommon = useTranslations('common')
    const tCheckout = useTranslations('setupRedesign.kycGate.checkout')
    const { currency, corridor } = rail
    const kind: AccountPaymentKind = account ? 'renew' : terms?.paused ? 'switch_on' : 'open'
    const order = useAccountOrder({ corridor, account, payments })
    const { step, payment } = order

    const callbacks = useRef({ onDone, onGated })
    callbacks.current = { onDone, onGated }
    useEffect(() => trackAccountPaymentViewed(corridor, kind), [corridor, kind])
    useEffect(() => {
        if (step === 'done' || step === 'refund_owed' || step === 'refunded' || step === 'review')
            trackAccountPaymentEnded(corridor, step)
        if (step === 'done') callbacks.current.onDone()
        if (step === 'gated') callbacks.current.onGated()
    }, [step, corridor])

    const [tapped, setTapped] = useState(false)
    const askToPay = () => {
        setTapped(true)
        trackAccountPaymentTapped(corridor, kind)
        if (account) order.ask()
        else onOrder?.()
    }

    const cost = payment ? { priceUsd: payment.amountUsd, months: payment.months } : price
    // the tap agreed to the price on the screen, so a charge for anything else needs its own tap
    const payNow = tapped && !!price && payment?.amountUsd === price.priceUsd && payment.months === price.months
    const amount = formatBankAmount(
        order.refundUsd ?? cost?.priceUsd ?? paymentFor(payments, corridor, account)?.amountUsd ?? 0,
        'USD'
    )

    const shell = (children: ReactNode) => (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onBack} />
            {children}
        </PageStack>
    )
    const wait = (title: string, body: string) => shell(<AccountWait icon="clock" title={title} body={body} />)
    const checking = wait(t('pay.checkingTitle', { amount }), t('pay.checkingBody'))

    switch (step) {
        case 'checking':
            return checking
        case 'opening':
        case 'done':
            return wait(
                t('pay.openingTitle', { amount }),
                kind === 'open' ? t('pay.openingBody') : t('paused.switchingTitle', { currency })
            )
        case 'review':
            return shell(
                <AccountWait
                    icon="alert"
                    title={t('pay.reviewTitle', { amount })}
                    body={t('pay.reviewBody')}
                    cta={{ label: tCommon('contactSupport'), onClick: onContactSupport }}
                />
            )
        case 'refund_owed':
        case 'refunded':
            return shell(
                <AccountWait
                    icon="info"
                    title={t(kind === 'renew' ? 'pay.renewRefundTitle' : 'pay.refundTitle')}
                    body={t(step === 'refunded' ? 'pay.refundedBody' : 'pay.refundOwedBody', { amount })}
                    cta={{ label: t('pay.seeAccounts'), onClick: onBack }}
                />
            )
    }
    if (!cost) return checking

    const rules = terms && kind === 'open' ? ruleLines(terms.matching, terms.rules, userName) : undefined
    const offer = (button: ReactNode) =>
        shell(
            <>
                <div className="flex flex-col gap-6" data-testid="account-payment">
                    <TitleBlock
                        size="s"
                        title={t(TITLE[kind], { currency })}
                        description={t(kind === 'renew' ? 'pay.priceMore' : 'pay.price', {
                            price: amount,
                            months: cost.months,
                        })}
                    />
                    {/* who may pay in decides if the account is worth its price, so it is one tap away */}
                    {rules && (
                        <Accordion type="single" collapsible>
                            <Accordion.Item value="who-can-pay">
                                <Accordion.Trigger>{t('claim.whoCanPay')}</Accordion.Trigger>
                                <Accordion.Content>
                                    <DepositRuleList lines={rules} />
                                </Accordion.Content>
                            </Accordion.Item>
                        </Accordion>
                    )}
                </div>
                <PageStack.Footer>
                    {button}
                    <p className="text-center text-body-xs text-foreground-secondary">
                        {kind === 'renew'
                            ? t('pay.smallRenew', { day: formatEffectiveDate(account?.paid?.until, locale) ?? '' })
                            : sentences(
                                  t('pay.small', { price: amount, months: cost.months }),
                                  kind === 'switch_on' && t('paused.small')
                              )}
                    </p>
                    {kind !== 'renew' && (
                        <AccountTermsLine rail={rail} action={kind === 'switch_on' ? 'switchOn' : 'open'} />
                    )}
                </PageStack.Footer>
            </>
        )

    if (step === 'pay' && payment)
        return (
            <AccountPayment
                key={payment.chargeId}
                corridor={corridor}
                payment={payment}
                payNow={payNow}
                onPaid={order.readAccounts}
                onAskAgain={() => {
                    // the charge that answers may be another one: it waits for its own tap
                    setTapped(false)
                    order.ask()
                }}
                checking={checking}
            >
                {offer}
            </AccountPayment>
        )

    const isAsking = isOrdering || order.isAsking
    const status = apiErrorStatus(order.error)
    const renewError = !order.error
        ? undefined
        : status !== undefined && status < 500
          ? claimErrorBody(wireErrorCode(order.error), status)
          : tCheckout('loadFailed')
    return offer(
        <AccountPayButton
            corridor={corridor}
            amountUsd={cost.priceUsd}
            busy={isAsking}
            error={isAsking ? null : (orderError ?? renewError)}
            onPay={askToPay}
        />
    )
}
