'use client'

import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { useMantecaLimitIncrease } from '@/hooks/useMantecaLimitIncrease'
import type { MantecaLimitIncreaseGeo } from '@/services/manteca-limit-increase'
import { useTranslations } from 'next-intl'
import type { ProviderLimit } from '../providerLimits'
import {
    floorLimitToTwoDecimals,
    formatAmountWithCurrency,
    MANTECA_UNLIMITED_THRESHOLD,
    payoutOperations,
} from '../utils'
import LimitsBox, { type LimitsBoxRow } from './LimitsBox'
import MonthlyRoomCard from './MonthlyRoomCard'

function formatRemaining(raw: string, currency: string): string | null {
    const parsed = parseFloat(raw)
    if (!Number.isFinite(parsed) || parsed >= MANTECA_UNLIMITED_THRESHOLD) return null
    return formatAmountWithCurrency(floorLimitToTwoDecimals(raw, parsed), currency)
}

/**
 * One limit of a provider in the Limits box: Avenia's room by operation, or Manteca's monthly + yearly
 * remaining allowance with live limit-increase status. `onRequestHigherLimit` adds an "Increase {currency} limit"
 * link, for a drawer with several cards that can request; with one, the drawer's primary button is the action.
 */
export default function ProviderLimitCard({
    limit,
    onRequestHigherLimit,
}: {
    limit: ProviderLimit
    onRequestHigherLimit?: (geo: MantecaLimitIncreaseGeo) => void
}) {
    const t = useTranslations('limits.provider')
    const mantecaGeo = limit.kind === 'manteca' ? limit.geo : null
    const limitIncrease = useMantecaLimitIncrease({ geo: mantecaGeo, enabled: mantecaGeo !== null })

    if (limit.kind === 'room') {
        return <MonthlyRoomCard currency={limit.currency} room={limit.room} operations={limit.operations} />
    }

    const payout = payoutOperations(limit.operations)
    const scopeLabel = !limit.operations.includes('deposit')
        ? t('roomPayout', { operations: payout ?? 'both' })
        : payout
          ? t('roomAll', { operations: payout })
          : t('roomDeposit')

    const monthlyFormatted = formatRemaining(limit.monthlyLeft, limit.currency)
    const yearlyFormatted = formatRemaining(limit.yearlyLeft, limit.currency)

    const rows: LimitsBoxRow[] = []
    if (monthlyFormatted !== null) {
        rows.push({ key: 'monthly', label: t('leftThisMonthRow'), amount: monthlyFormatted })
    }
    if (yearlyFormatted !== null) {
        rows.push({ key: 'yearly', label: t('leftThisYearRow'), amount: yearlyFormatted })
    }
    if (rows.length === 0) {
        rows.push({
            key: 'monthly',
            label: t('leftThisMonthRow'),
            amount: formatAmountWithCurrency(parseFloat(limit.monthlyLeft), limit.currency),
        })
    }

    const status = limitIncrease.request?.status
    const isRejected = status === 'REJECTED'
    const showRequestButton = limitIncrease.canRequest && !!onRequestHigherLimit

    const footer =
        limitIncrease.featureEnabled && (limitIncrease.inProgress || isRejected || showRequestButton) ? (
            <div className="flex flex-col gap-2 pt-1">
                {limitIncrease.inProgress && (
                    <Callout priority="info" data-testid={`limit-increase-status-${limit.geo}`}>
                        {t('increaseUnderReview')}
                    </Callout>
                )}
                {isRejected && (
                    <Callout priority="attention" data-testid={`limit-increase-status-${limit.geo}`}>
                        {t('increaseAdditionalDocNeeded')}
                    </Callout>
                )}
                {showRequestButton && (
                    <LinkButton
                        className="self-start"
                        data-testid={`request-higher-limit-${limit.geo}`}
                        onClick={() => onRequestHigherLimit(limit.geo)}
                    >
                        {isRejected ? t('uploadNewDocument') : t('increaseFor', { currency: limit.currency })}
                    </LinkButton>
                )}
            </div>
        ) : undefined

    return (
        <LimitsBox
            currency={limit.currency}
            header={t('limitsHeader', { asset: limit.currency, operations: scopeLabel })}
            rows={rows}
            footer={footer}
        />
    )
}
