'use client'

import { useTranslations } from 'next-intl'
import type { ProviderLimit } from '../providerLimits'
import { formatAmountWithCurrency } from '../utils'
import LimitsBox from './LimitsBox'
import MonthlyRoomCard from './MonthlyRoomCard'

/** One limit of a provider in the Limits box: Avenia's room by operation, or Manteca's one amount for all. */
export default function ProviderLimitCard({ limit }: { limit: ProviderLimit }) {
    const t = useTranslations('limits.provider')
    if (limit.kind === 'room') {
        return <MonthlyRoomCard currency={limit.currency} room={limit.room} operations={limit.operations} />
    }
    return (
        <LimitsBox
            currency={limit.currency}
            rows={[
                {
                    key: 'all',
                    label: t('roomAll'),
                    amount: formatAmountWithCurrency(parseFloat(limit.left), limit.currency),
                },
            ]}
        />
    )
}
