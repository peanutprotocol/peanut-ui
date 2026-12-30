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
import { paymentFor, unfinishedPayment } from '../accountOrder'
import type { AccountPrice, ClaimableCorridor, DepositAccountView, DepositRail, ExtraAccountPayment } from '../types'
import { periodEnd } from '../periodEnd'
import { useAccountOrder } from '../useAccountOrder'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { useSpendableUsd } from '../useSpendableUsd'
import { AccountPayButton } from './AccountPayButton'
import { AccountPayment } from './AccountPayment'
import { AccountTermsLine } from './AccountTermsLine'
import { AccountWait } from './AccountWait'
import { DepositLimitsAccordionItem } from './DepositLimitsAccordionItem'
import { TermRows } from './TermRows'

const TITLE_BAR = { open: 'pay.titleBarOpen', switch_on: 'paused.titleBar', renew: 'pay.titleBarRenew' } as const

/**
 * Six months of an account for a price: a new account, a paused one that comes back, or more time on one the user
 * holds. What it costs, until when, what happens then and when the money comes back are rows over the one button.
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
    const tDrawers = useTranslations('verification.drawers')
    const spendableUsd = useSpendableUsd()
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

    const [tapped, setTapped] = useState<AccountPrice>()
    const askToPay = () => {
        setTapped(price && { priceUsd: price.priceUsd, months: price.months })
        trackAccountPaymentTapped(corridor, kind)
        if (account) order.ask()
        else onOrder?.()
    }

    const cost = payment ? { priceUsd: payment.amountUsd, months: payment.months } : price
    // the tap agreed to the price on the screen, so a charge for anything else needs its own tap
    const payNow =
        !!tapped &&
        price?.priceUsd === tapped.priceUsd &&
        price.months === tapped.months &&
        payment?.amountUsd === tapped.priceUsd &&
        payment.months === tapped.months
    // a payment that goes on keeps its own amount, whatever an account costs today
    const amount = formatBankAmount(
        order.refundUsd ??
            payment?.amountUsd ??
            unfinishedPayment(payments, corridor, account)?.amountUsd ??
            price?.priceUsd ??
            paymentFor(payments, corridor, account)?.amountUsd ??
            0,
        'USD'
    )

    const shell = (children: ReactNode) => (
        <PageStack>
            <NavHeader
                title={t(TITLE_BAR[kind])}
                onPrev={onBack}
                titleClassName="py-2 text-heading-xs md:py-1 md:text-heading-s"
            />
            {children}
        </PageStack>
    )
    const wait = (title: string, body: string) => shell(<AccountWait icon="clock" title={title} body={body} />)
    const checkingFor = (sent: string) => wait(t('pay.checkingTitle', { amount: sent }), t('pay.checkingBody'))
    const checking = checkingFor(amount)
    const reviewFor = (sent: string) =>
        shell(
            <AccountWait
                icon="alert"
                title={t('pay.reviewTitle', { amount: sent })}
                body={t('pay.reviewBody')}
                cta={{ label: tCommon('contactSupport'), onClick: onContactSupport }}
            />
        )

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
            return reviewFor(amount)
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
    const day = (iso: string) => formatEffectiveDate(iso, locale) ?? ''
    const paidUntil = account?.paid?.until
    const short = spendableUsd !== undefined && spendableUsd < cost.priceUsd
    const moneyBack = t('pay.moneyBack', { price: amount })
    const rows: (readonly [string, string])[] = [
        [t('pay.price'), amount],
        [t('pay.until'), day(periodEnd(paidUntil ? new Date(paidUntil) : new Date(), cost.months))],
        [t('pay.renewal'), t('pay.renewalValue')],
        ...(kind === 'open' ? [[t('pay.ifNotOpened'), moneyBack] as const] : []),
        ...(kind === 'switch_on'
            ? [[t('pay.ifNotSwitchedOn'), moneyBack] as const, [t('title'), t('paused.detailsMayChange')] as const]
            : []),
        ...(paidUntil ? [[t('pay.ifNotPaid'), t('list.pausesOn', { day: day(paidUntil) })] as const] : []),
        // why the button adds money instead of paying
        ...(short ? [[t('pay.balance'), formatBankAmount(Math.floor(spendableUsd * 100) / 100, 'USD')] as const] : []),
    ]
    const offer = (button: ReactNode) =>
        shell(
            <div className="flex flex-col gap-6" data-testid="account-payment">
                <TitleBlock size="s" title={tDrawers('accountName', { currency })} />
                <TermRows rows={rows} />
                {/* who may pay in decides if the account is worth its price, so it is one tap away */}
                {rules && (
                    <Accordion type="single" collapsible>
                        <DepositLimitsAccordionItem rail={rail} rules={rules} withArrival>
                            {/* the terms were read without the user's state, which can forbid other payers */}
                            {terms?.preview && currency === 'USD' && (
                                <p className="text-body-xs text-foreground-secondary">{t('claim.statePending')}</p>
                            )}
                        </DepositLimitsAccordionItem>
                    </Accordion>
                )}
                <div className="flex flex-col gap-3">
                    {button}
                    {kind !== 'renew' && (
                        <AccountTermsLine rail={rail} action={kind === 'switch_on' ? 'switchOn' : 'open'} />
                    )}
                </div>
            </div>
        )

    // Money may have left for one charge while the order answers with another: the first one is resolved before that.
    const chargeId = order.unresolvedChargeId ?? payment?.chargeId ?? order.resumeChargeId
    if (step === 'pay' && chargeId)
        return (
            <AccountPayment
                key={chargeId}
                chargeId={chargeId}
                target={account?.id ?? corridor}
                amountUsd={cost.priceUsd}
                corridor={corridor}
                status={payment?.chargeId === chargeId ? payment.status : undefined}
                payNow={payNow}
                onPaid={order.readAccounts}
                onAskAgain={() => {
                    // the charge that answers may be another one: it waits for its own tap
                    setTapped(undefined)
                    order.ask()
                }}
                checking={checkingFor}
                review={reviewFor}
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
