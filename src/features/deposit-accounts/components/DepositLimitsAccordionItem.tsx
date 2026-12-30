'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { Accordion } from '@/components/0_Bruddle/Accordion'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { closedLimitsKey } from '../ruleLines'
import type { DepositRail } from '../types'
import { useDepositAccountCopy, type ResolvedRuleLine } from '../useDepositAccountCopy'

/**
 * "Limits and fees": every rule of one account as a row, its reason behind the
 * (i), and what the money costs on the way in. The opening step and the details
 * screen both show it, so a holder finds the same rows before and after they
 * open the account.
 *
 * Closed, it says who can pay in, where other people cannot, and the least that
 * arrives. Someone about to share the details has to know both first. Open, the
 * rows say it, so the line goes.
 */
export function DepositLimitsAccordionItem({
    rail,
    rules,
    paymentRails,
    children,
}: {
    rail: DepositRail
    rules: ResolvedRuleLine[]
    /** the rails an open account takes: then a row says when a transfer arrives. The opening step has its own row for it */
    paymentRails?: readonly string[]
    children?: ReactNode
}) {
    const { t, accountArrival } = useDepositAccountCopy()
    const closedLine = closedLimitsKey(rules)
    const min = rules.find(({ key }) => key === 'minimum')?.value ?? ''
    const converts = rail.currency !== 'USD'
    const arrival = paymentRails && accountArrival(rail.corridor, paymentRails)
    return (
        <Accordion.Item value="limits">
            <Accordion.Trigger
                title={t('details.termsToggle')}
                body={
                    closedLine && (
                        <span className="group-data-[state=open]:hidden">{t(`payers.${closedLine}`, { min })}</span>
                    )
                }
            />
            <Accordion.Content className="flex flex-col gap-3">
                <div className="-my-3">
                    {rules.map(({ key, label, value, why }) => (
                        <DataRow key={key} label={label} value={value} moreInfoText={why} wrapLabel wrapValue />
                    ))}
                    {converts ? (
                        <DataRow
                            label={t('fees.converted')}
                            // the page takes its pair from the URL: a payer sends the account's currency, dollars arrive
                            value={
                                <Link
                                    href={`/profile/exchange-rate?from=${rail.currency}&to=USD`}
                                    // the row is the tap area: 20px of text and 12px above and below
                                    className="relative rounded-sm underline underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3 focus-visible:outline-2 focus-visible:outline-action-focus"
                                    data-testid="deposit-fee-rates"
                                >
                                    {t('fees.seeRates')}
                                </Link>
                            }
                            wrapLabel
                            wrapValue
                        />
                    ) : (
                        !rules.some(({ key }) => key === 'depositFee') && (
                            <DataRow label={t('rules.depositFee.label')} value={t('fees.free')} />
                        )
                    )}
                    {arrival && (
                        <DataRow
                            label={t('details.arrives')}
                            value={arrival.value}
                            moreInfoText={arrival.why}
                            wrapLabel
                            wrapValue
                        />
                    )}
                </div>
                {children}
            </Accordion.Content>
        </Accordion.Item>
    )
}
