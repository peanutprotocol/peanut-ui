'use client'

import { DataRow } from '@/components/0_Bruddle/DataRow'
import { DrawerSelect } from '@/components/0_Bruddle/DrawerSelect'
import { formatCurrency } from '@/utils/general.utils'
import { useTranslations } from 'next-intl'
import { RequestRowTrigger } from './RequestRowTrigger'

/**
 * How many people share the bill, on a request opened from "Split this bill"
 * (TASK-25900). The requester already paid, so the amount is the shares of
 * everyone else (splitBill.utils). Same anatomy as the "Request in" row above
 * it: a label and value row whose value opens a drawer.
 *
 * `people` is null once the requester typed an amount of their own: the
 * trigger then asks for a choice instead of naming a count the amount is not.
 */
export function RequestSplitPicker({
    people,
    options,
    billCents,
    shareCents,
    onChange,
    disabled,
}: {
    people: number | null
    options: number[]
    billCents: number
    /** one person's share; null with no count selected */
    shareCents: number | null
    onChange: (people: number) => void
    disabled?: boolean
}) {
    const t = useTranslations('request')
    const chosen = people ? t('split.people', { count: people }) : t('split.choose')

    return (
        <div className="flex w-full flex-col gap-1">
            <DataRow
                label={t('split.label')}
                value={
                    <DrawerSelect
                        title={t('split.label')}
                        value={people ? String(people) : null}
                        options={options.map((count) => ({
                            value: String(count),
                            label: t('split.people', { count }),
                        }))}
                        onChange={(value) => onChange(Number(value))}
                        trigger={
                            <RequestRowTrigger
                                disabled={disabled}
                                aria-label={t('split.triggerLabel', { people: chosen })}
                                data-testid="request-split-people"
                            >
                                {chosen}
                            </RequestRowTrigger>
                        }
                    />
                }
            />
            {shareCents !== null && (
                <p className="text-body-s text-foreground-secondary">
                    {t('split.note', {
                        bill: formatCurrency(billCents / 100),
                        share: formatCurrency(shareCents / 100),
                    })}
                </p>
            )}
        </div>
    )
}
