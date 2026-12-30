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
    withArrival = false,
    children,
}: {
    rail: DepositRail
    rules: ResolvedRuleLine[]
    /** the details screen says here when a transfer arrives; the opening step has a row of its own for it */
    withArrival?: boolean
    children?: ReactNode
}) {
    const { t, arrivalRow, arrivalDetail } = useDepositAccountCopy()
    const closedLine = closedLimitsKey(rules)
    const min = rules.find(({ key }) => key === 'minimum')?.value ?? ''
    const converts = rail.currency !== 'USD'
    const arrivalWhy = [arrivalDetail(rail.corridor), !converts && t('details.achPushOnly')].filter(Boolean).join(' ')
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
                                    className="rounded-sm underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-action-focus"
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
                    {withArrival && (
                        <DataRow
                            label={t('details.arrives')}
                            value={arrivalRow(rail.corridor)}
                            moreInfoText={arrivalWhy}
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
