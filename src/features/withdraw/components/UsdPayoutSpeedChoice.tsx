'use client'

import { useEffect, useState } from 'react'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Section } from '@/components/0_Bruddle/Section'
import { Tabs } from '@/components/0_Bruddle/Tabs'
import { Toggle } from '@/components/0_Bruddle/Toggle'
import { formatBankAmount } from '@/utils/currency'
import { twMerge } from '@/utils/tw'
import { useTranslations } from 'next-intl'
import { sameDayExtraText } from '../fee-text'
import { type UsdPayoutSpeed, type UsdPayoutSpeedOption } from '../usd-payout-speed'

interface UsdPayoutSpeedChoiceProps {
    options: UsdPayoutSpeedOption[]
    selected: UsdPayoutSpeed
    onSelect: (speed: UsdPayoutSpeed) => void
    /** the transfer is created with the speed; it cannot change after */
    disabled?: boolean
}

/**
 * How a USD withdrawal goes out (TASK-23054): ACH or wire, as contentless
 * value tabs. The tabs carry no price: the Fee row below the choice has the
 * total of the picked speed. ACH is the default. Under the ACH tab, one toggle
 * row asks for same-day ACH and says what it adds to standard ACH; a wire has
 * no sub-option. A speed that cannot be picked is disabled, with one line that
 * says why.
 */
export function UsdPayoutSpeedChoice({ options, selected, onSelect, disabled = false }: UsdPayoutSpeedChoiceProps) {
    const t = useTranslations('withdraw.bank')
    const isWire = selected === 'wire'
    // The same-day choice outlives a detour to wire: going back to ACH brings
    // back what the toggle said. Ephemeral UI state; the URL holds the rail.
    const [sameDay, setSameDay] = useState(selected === 'ach_same_day')
    useEffect(() => {
        if (selected !== 'wire') setSameDay(selected === 'ach_same_day')
    }, [selected])

    const ach = options.find((option) => option.speed === 'ach')
    const achSameDay = options.find((option) => option.speed === 'ach_same_day')
    const wire = options.find((option) => option.speed === 'wire')

    const wireHelper =
        wire?.block === 'belowMinimum'
            ? t('speedWireBelowMinimum', { amount: formatBankAmount(Number(wire.minimumUsd), 'USD') })
            : wire?.block === 'accountCannotTake'
              ? t('speedAccountCannotTake')
              : null

    const canSameDay = !!achSameDay && !achSameDay.block
    const sameDayExtra = sameDayExtraText(ach, achSameDay)
    const tabs = [
        (ach || achSameDay) && { value: 'ach', label: t('speedAchTab'), disabled },
        wire && { value: 'wire', label: t('speedWireTab'), disabled: disabled || !!wire.block },
    ].filter((tab) => !!tab)

    // standard ACH alone, after a failed fee read, is not a choice
    if (tabs.length < 2 && !achSameDay) return null

    return (
        <Section title={t('sendByLabel')}>
            {tabs.length > 1 && (
                <div data-testid="usd-speed-tabs">
                    <Tabs
                        tabs={tabs}
                        aria-label={t('sendByLabel')}
                        fullWidth="stretch"
                        value={isWire ? 'wire' : 'ach'}
                        onValueChange={(value) =>
                            onSelect(value === 'wire' ? 'wire' : sameDay && canSameDay ? 'ach_same_day' : 'ach')
                        }
                    />
                </div>
            )}
            {wireHelper && <p className="text-body-xs text-foreground-secondary">{wireHelper}</p>}
            {/* same day is an option on ACH, so it shows only under it */}
            {!isWire && achSameDay && (
                <ListItem
                    position="solo"
                    className="w-full"
                    title={t('speedSameDayTitle')}
                    body={
                        achSameDay.block
                            ? t('speedSameDayBelowMinimum', {
                                  amount: formatBankAmount(Number(achSameDay.minimumUsd), 'USD'),
                              })
                            : t('speedSameDayHelper')
                    }
                    bodyWrap
                    disabled={!canSameDay}
                    trailing={
                        <>
                            {sameDayExtra && (
                                <span
                                    className={twMerge(
                                        'text-body-m-semibold',
                                        canSameDay ? 'text-foreground-primary' : 'text-foreground-secondary'
                                    )}
                                >
                                    {sameDayExtra}
                                </span>
                            )}
                            <Toggle
                                checked={sameDay && canSameDay}
                                disabled={disabled || !canSameDay}
                                onChange={(checked) => {
                                    setSameDay(checked)
                                    onSelect(checked ? 'ach_same_day' : 'ach')
                                }}
                                aria-label={[t('speedSameDayTitle'), sameDayExtra].filter(Boolean).join(' ')}
                                data-testid="usd-speed-same-day"
                            />
                        </>
                    }
                />
            )}
        </Section>
    )
}
