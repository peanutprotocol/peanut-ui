'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { formatBankAmount } from '@/utils/currency'
import { DEPOSIT_CORRIDORS } from '../params'
import { DEPOSIT_RAILS } from '../rails'
import type { DepositCorridor, ExtraAccountPayment } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { CorridorFlag } from './CorridorFlag'

const BODY = {
    confirming: 'pay.rowChecking',
    opening: 'pay.rowOpening',
    review: 'pay.rowReview',
    refund_owed: 'pay.rowRefundOwed',
    refunded: 'pay.rowRefunded',
} as const satisfies Record<ExtraAccountPayment['status'], string>

/** The accounts whose payment still goes on, or came back lately: one row each, over the accounts the user holds. */
export function PaymentRows({
    payments,
    onOpen,
}: {
    payments: readonly ExtraAccountPayment[]
    onOpen: (corridor: DepositCorridor) => void
}) {
    const { t } = useDepositAccountCopy()
    const rows = payments.flatMap((payment) => {
        const corridor = DEPOSIT_CORRIDORS.find((known) => known === payment.method)
        return corridor ? [{ payment, corridor }] : []
    })
    if (rows.length === 0) return null
    return (
        <ListGroup>
            {rows.map(({ payment, corridor }) => {
                const back = payment.status === 'refund_owed' || payment.status === 'refunded'
                return (
                    <ListItem
                        key={payment.chargeId}
                        leading={<CorridorFlag iso2={DEPOSIT_RAILS[corridor].flagIso2} />}
                        title={payment.currency}
                        body={t(BODY[payment.status], { amount: formatBankAmount(payment.amountUsd, 'USD') })}
                        bodyWrap
                        // money that came back is a result: there is nothing behind it
                        chevron={!back}
                        onClick={back ? undefined : () => onOpen(corridor)}
                        data-testid={`account-payment-${payment.status}`}
                    />
                )
            })}
        </ListGroup>
    )
}
