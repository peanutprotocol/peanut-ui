'use client'

import { useTranslations } from 'next-intl'
import type { ProviderLimit } from '../providerLimits'
import { formatAmountWithCurrency, payoutOperations } from '../utils'
import LimitsBox from './LimitsBox'
import MonthlyRoomCard from './MonthlyRoomCard'

/**
 * One limit of a provider in the Limits box: Avenia's room by operation, or Manteca's one amount for the
 * operations it serves for the user, named in one label.
 */
export default function ProviderLimitCard({ limit }: { limit: ProviderLimit }) {
    const t = useTranslations('limits.provider')
    if (limit.kind === 'room') {
        return <MonthlyRoomCard currency={limit.currency} room={limit.room} operations={limit.operations} />
    }
    const payout = payoutOperations(limit.operations)
    const label = !limit.operations.includes('deposit')
        ? t('roomPayout', { operations: payout ?? 'both' })
        : payout
          ? t('roomAll', { operations: payout })
          : t('roomDeposit')
    return (
        <LimitsBox
            currency={limit.currency}
            rows={[
                {
                    key: 'all',
                    label,
                    amount: formatAmountWithCurrency(parseFloat(limit.left), limit.currency),
                },
            ]}
        />
    )
}
