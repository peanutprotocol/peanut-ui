// The EUR deposit fee (0.3% on euros coming in) as each screen states it: the
// account terms, the Rates & fees converter, the one-off top-up and the receipt.
import { depositRuleLines } from '@/features/deposit-accounts/ruleLines'
import { FALLBACK_FEE_SCHEDULE, getDepositPctFee } from '@/features/rates-fees/rates-fees.utils'
import { receiptDepositFee } from '@/components/TransactionDetails/receipt-conversion.utils'
import type { TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import type { DepositRules } from '@/features/deposit-accounts/types'
import type { FxFeeSchedule } from '@/utils/fx.utils'
import { formatDepositFee, formatFeePercent } from '../fee-percent'

jest.mock('@/assets', () => ({}))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '', PIX: '' }))

const money = (amount: string, currency: string) => `${currency} ${amount}`
const eurRules = (over: Partial<DepositRules> = {}): DepositRules => ({
    ownAccount: { allowed: true },
    thirdPartyBusiness: 'unlimited',
    thirdPartyIndividual: { policy: 'unavailable' },
    min: { amount: '1', currency: 'EUR' },
    ...over,
})

describe('formatFeePercent / formatDepositFee', () => {
    it('writes a percent without trailing zeros, like the network fees', () => {
        expect(formatFeePercent('0.3')).toBe('0.3%')
        expect(formatFeePercent(0.07)).toBe('0.07%')
        expect(formatFeePercent('x')).toBe('0%')
    })

    it('adds the amount once there is one', () => {
        expect(formatDepositFee(1000, 'EUR', 0.003)).toBe('0.3% (€3)')
        expect(formatDepositFee(250.5, 'EUR', 0.003)).toBe('0.3% (€0.75)')
        expect(formatDepositFee(null, 'EUR', 0.003)).toBe('0.3%')
        expect(formatDepositFee(0, 'EUR', 0.003)).toBe('0.3%')
    })
})

describe('EUR account terms', () => {
    it('state the fee last, as its own line, only when the API sends one', () => {
        const withFee = depositRuleLines(
            { nameOnAccount: 'user', sender: 'business-only' },
            eurRules({ feePercent: '0.3' }),
            money
        )
        expect(withFee.at(-1)).toEqual({ key: 'depositFee', values: { percent: '0.3%' } })

        const without = depositRuleLines({ nameOnAccount: 'user', sender: 'business-only' }, eurRules(), money)
        expect(without.some((line) => line.key === 'depositFee')).toBe(false)
    })
})

describe('getDepositPctFee — the Rates & fees converter', () => {
    const withEurFee: FxFeeSchedule = {
        ...FALLBACK_FEE_SCHEDULE,
        bankTransfers: FALLBACK_FEE_SCHEDULE.bankTransfers.map((row) =>
            row.id === 'eur-sepa' ? { ...row, depositPctFee: '0.003' } : row
        ),
    }

    it('applies to adding euros only', () => {
        expect(getDepositPctFee(withEurFee, 'EUR', 'add')).toBe(0.003)
        expect(getDepositPctFee(withEurFee, 'EUR', 'withdraw')).toBeNull()
        expect(getDepositPctFee(withEurFee, 'GBP', 'add')).toBeNull()
    })

    it('is absent while the API does not state it', () => {
        expect(getDepositPctFee(FALLBACK_FEE_SCHEDULE, 'EUR', 'add')).toBeNull()
    })
})

describe('receiptDepositFee — the receipt row', () => {
    const deposit = (status: string, depositFeeEur?: string) =>
        ({
            id: 'dep-1',
            direction: 'bank_deposit',
            status,
            extraDataForDrawer: { depositFeeEur },
        }) as unknown as TransactionDetails

    it('shows what Bridge withheld, in euros', () => {
        expect(receiptDepositFee(deposit('completed', '3.00'))).toBe('€3')
        expect(receiptDepositFee(deposit('pending', '0.75'))).toBe('€0.75')
    })

    it('shows nothing without a fee, or on a deposit that went back', () => {
        expect(receiptDepositFee(deposit('completed'))).toBeUndefined()
        expect(receiptDepositFee(deposit('refunded', '3.00'))).toBeUndefined()
        expect(receiptDepositFee(deposit('cancelled', '3.00'))).toBeUndefined()
    })
})
