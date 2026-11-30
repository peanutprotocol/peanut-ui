'use client'

import { useTranslations } from 'next-intl'
import type { MonthlyRoom } from '@/interfaces/interfaces'
import type { RailOperation } from '@/types/capabilities'
import { formatAmountWithCurrency } from '../utils'
import LimitsBox, { type LimitsBoxRow } from './LimitsBox'

interface MonthlyRoomCardProps {
    currency: string
    /** Pix in and Pix out (withdrawals, key sends and QR payments share the payout room). */
    room: { deposit: MonthlyRoom; payout: MonthlyRoom }
    /** The operations this provider serves for the user: a row shows only for an operation it serves. */
    operations: readonly RailOperation[]
}

/** The figure of one direction: reais left, else USD left; a blocked room has nothing left. */
function roomAmount(room: MonthlyRoom, currency: string): string | null {
    if (room.blocked) return formatAmountWithCurrency(0, currency)
    if (room.brlLeft !== null) return formatAmountWithCurrency(parseFloat(room.brlLeft), currency)
    if (room.usdLeft !== null) return formatAmountWithCurrency(parseFloat(room.usdLeft), 'USD')
    return null
}

/** Which of the payout room's operations the provider serves, for its row's label. */
function payoutOperations(operations: readonly RailOperation[]): 'both' | 'withdraw' | 'pay' | null {
    const withdraws = operations.includes('withdraw')
    const pays = operations.includes('pay')
    if (withdraws && pays) return 'both'
    return withdraws ? 'withdraw' : pays ? 'pay' : null
}

/**
 * A provider's monthly room, as the API reads it (API-CONTRACT-M5 §5): what may still move this
 * month in each direction. The provider answers no monthly total, so the card shows no progress bar.
 * Each row names only the operations this provider serves for the user; another provider's limit
 * covers the rest.
 */
export default function MonthlyRoomCard({ currency, room, operations }: MonthlyRoomCardProps) {
    const t = useTranslations('limits.provider')
    const payoutFor = payoutOperations(operations)
    const rows = [
        {
            key: 'deposit',
            label: t('roomDeposit'),
            amount: operations.includes('deposit') ? roomAmount(room.deposit, currency) : null,
        },
        {
            key: 'payout',
            label: t('roomPayout', { operations: payoutFor ?? 'both' }),
            amount: payoutFor ? roomAmount(room.payout, currency) : null,
        },
    ].filter((row): row is LimitsBoxRow => row.amount !== null)

    if (rows.length === 0) return null

    return <LimitsBox currency={currency} rows={rows} />
}
