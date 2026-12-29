'use client'

import { useLocale } from 'next-intl'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { formatBankAmount } from '@/utils/currency'
import { DEPOSIT_CORRIDORS } from '../params'
import { DEPOSIT_RAILS } from '../rails'
import { sentences } from '../sentences'
import type { DepositCorridor, ExtraAccountPayment } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { CorridorFlag } from './CorridorFlag'

const GOES_ON = {
    confirming: 'pay.rowChecking',
    opening: 'pay.rowOpening',
    review: 'pay.rowReview',
} as const
const CAME_BACK = { refund_owed: 'pay.refundOwedBody', refunded: 'pay.refundedBody' } as const

/** The accounts whose payment still goes on, or came back lately: one row each, over the accounts the user holds. */
export function PaymentRows({
    payments,
    onOpen,
}: {
    payments: readonly ExtraAccountPayment[]
    onOpen: (corridor: DepositCorridor) => void
}) {
    const { t } = useDepositAccountCopy()
    const locale = useLocale()
    const line = ({ status, amountUsd, depositAccountId }: ExtraAccountPayment) => {
        if (status !== 'refund_owed' && status !== 'refunded') return t(GOES_ON[status])
        const amount = formatBankAmount(amountUsd, 'USD')
        const stop = locale === 'zh-Hans' ? '。' : '.'
        return sentences(
            t(depositAccountId ? 'pay.renewRefundTitle' : 'pay.refundTitle') + stop,
            t(CAME_BACK[status], { amount })
        )
    }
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
                        body={line(payment)}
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
