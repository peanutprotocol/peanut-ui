/**
 * TASK-23189: a refund takes the icon of what it gave back, and a card refund
 * offers no bill split. Each case runs the history entry the API sends through
 * the transformer and draws the Activity row's leading icon.
 */
import { render } from '@testing-library/react'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { EHistoryUserRole, EHistoryStatus, type HistoryEntry } from '@/utils/history.utils'
import TransactionAvatarBadge from '../TransactionAvatarBadge'
import { isSplittable } from '../transaction-predicates'
import { mapTransactionDataForDrawer } from '../transactionTransformer'

jest.mock('@/assets', () => ({}))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '', PIX: '' }))

const BUBBLES = {
    card: <IconBubble {...CONCEPT_ICONS.card} size="s" />,
    qr: <IconBubble {...CONCEPT_ICONS.qrPay} size="s" />,
    moneyIn: <IconBubble icon="arrow-down-left" size="s" color="green" />,
}

const entry = (over: Partial<HistoryEntry>): HistoryEntry =>
    ({
        uuid: 'entry-1',
        type: 'TRANSACTION_INTENT',
        timestamp: new Date('2026-12-01T12:00:00Z'),
        amount: '10.00',
        status: EHistoryStatus.COMPLETED,
        userRole: EHistoryUserRole.RECIPIENT,
        recipientAccount: { identifier: '0x0000000000000000000000000000000000000001', type: 'peanut-wallet' },
        ...over,
    }) as unknown as HistoryEntry

// the payer as the API sends it on a QR or Manteca refund
const bankRefund = (provider: 'MANTECA' | 'AVENIA', identifier: string, fullName?: string) =>
    entry({
        senderAccount: { identifier, fullName, type: 'BANK_CBU', isUser: false },
        extraData: { kind: 'REFUND', provider, isRefund: true },
    } as unknown as Partial<HistoryEntry>)

const extra = (extraData: Record<string, unknown>, over: Partial<HistoryEntry> = {}) =>
    entry({ extraData, ...over } as unknown as Partial<HistoryEntry>)

describe('a refund row', () => {
    it.each<[string, HistoryEntry, keyof typeof BUBBLES]>([
        ['a card refund', extra({ kind: 'REFUND', provider: 'RAIN', parentRainTxId: 'rain-1' }), 'card'],
        ['a card refund with no parent spend', extra({ kind: 'REFUND', provider: 'RAIN' }), 'card'],
        [
            'a card refund booked as a negative spend',
            extra({ kind: 'CARD_SPEND_AUTH', provider: 'RAIN', isRefund: true }, { amount: '-10.00' }),
            'card',
        ],
        ['a refunded Manteca QR payment', bankRefund('MANTECA', 'ACME COFFEE'), 'qr'],
        ['a refunded Avenia QR payment', bankRefund('AVENIA', 'ACME COFFEE'), 'qr'],
        ['money sent to a PIX key and refunded', bankRefund('MANTECA', 'ana@example.com', 'Ana Example'), 'moneyIn'],
        ['a returned Manteca bank withdrawal', bankRefund('MANTECA', 'Refund'), 'moneyIn'],
        [
            'a returned Avenia bank withdrawal',
            extra(
                { kind: 'REFUND', provider: 'AVENIA' },
                { senderAccount: { identifier: '', type: 'address', isUser: false } }
            ),
            'moneyIn',
        ],
        ['a refund of unknown origin', extra({ kind: 'REFUND' }), 'moneyIn'],
    ])('%s draws its icon and offers no split', (_case, historyEntry, bubble) => {
        const { transactionDetails, transactionCardType } = mapTransactionDataForDrawer(historyEntry)
        const row = render(
            <TransactionAvatarBadge
                transactionType={transactionCardType}
                refundOf={transactionDetails.extraDataForDrawer?.refundOf}
                userName={transactionDetails.userName}
                size="s"
            />
        )
        const expected = render(BUBBLES[bubble])

        expect(transactionCardType).toBe('refund')
        expect(row.container.innerHTML).toBe(expected.container.innerHTML)
        expect(isSplittable(transactionDetails)).toBe(false)
    })

    // green means done; Manteca holds a refund PENDING until the payout is proven
    it.each(['pending', 'processing'] as const)('a %s money-in refund draws yellow, not green', (status) => {
        const row = render(<TransactionAvatarBadge transactionType="refund" status={status} size="s" />)
        const expected = render(<IconBubble icon="arrow-down-left" size="s" color="yellow" />)

        expect(row.container.innerHTML).toBe(expected.container.innerHTML)
    })

    it('a pending refunded Manteca bank withdrawal reaches the row as pending', () => {
        const { transactionDetails } = mapTransactionDataForDrawer(
            entry({ ...bankRefund('MANTECA', 'Refund'), status: EHistoryStatus.PENDING })
        )

        expect(transactionDetails.status).toBe('pending')
    })

    it('leaves a card spend with its card icon and its split', () => {
        const { transactionDetails, transactionCardType } = mapTransactionDataForDrawer(
            extra({ kind: 'CARD_SPEND_CLEAR', provider: 'RAIN' }, { userRole: EHistoryUserRole.SENDER })
        )

        expect(transactionCardType).toBe('card_pay')
        expect(isSplittable(transactionDetails)).toBe(true)
    })
})
