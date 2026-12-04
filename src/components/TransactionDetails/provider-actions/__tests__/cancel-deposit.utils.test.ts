import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { getCancelDepositKind, isMantecaPesoDeposit } from '../cancel-deposit.utils'

const tx = (fields: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ({ status: 'pending', ...fields, extraDataForDrawer: extra }) as unknown as TransactionDetails

describe('getCancelDepositKind', () => {
    it('pending bridge onramp with deposit instructions → bridge-onramp', () => {
        const t = tx({ direction: 'bank_deposit' }, { kind: 'ONRAMP', depositInstructions: {} })
        expect(getCancelDepositKind(t, false)).toBe('bridge-onramp')
    })

    it('bridge onramp without deposit instructions is not cancellable', () => {
        expect(getCancelDepositKind(tx({ direction: 'bank_deposit' }, { kind: 'ONRAMP' }), false)).toBeNull()
    })

    it('a completed deposit is not cancellable', () => {
        const t = tx({ direction: 'bank_deposit', status: 'completed' }, { kind: 'ONRAMP', depositInstructions: {} })
        expect(getCancelDepositKind(t, false)).toBeNull()
    })

    it('pending manteca onramp → manteca-onramp', () => {
        const t = tx({ direction: 'bank_deposit' }, { kind: 'ONRAMP', provider: 'MANTECA' })
        expect(getCancelDepositKind(t, false)).toBe('manteca-onramp')
    })

    it('request rows skip the bridge branch; sender of a pending bank request → bank-request', () => {
        const t = tx(
            { direction: 'bank_deposit' },
            { kind: 'P2P_REQUEST_FULFILL', depositInstructions: {}, originalUserRole: EHistoryUserRole.SENDER }
        )
        expect(getCancelDepositKind(t, false)).toBeNull()
        expect(getCancelDepositKind(t, true)).toBe('bank-request')
    })

    it('the recipient of a pending bank request cannot cancel it', () => {
        const t = tx({}, { kind: 'P2P_REQUEST_FULFILL', originalUserRole: EHistoryUserRole.RECIPIENT })
        expect(getCancelDepositKind(t, true)).toBeNull()
    })
})

describe('isMantecaPesoDeposit', () => {
    const ars = { amount: '10000', code: 'ARS' }

    it('a Manteca ARS deposit converts late pesos', () => {
        expect(isMantecaPesoDeposit('manteca-onramp', tx({ currency: ars }))).toBe(true)
    })

    it('a Manteca BRL deposit keeps the bank text', () => {
        expect(isMantecaPesoDeposit('manteca-onramp', tx({ currency: { amount: '50', code: 'BRL' } }))).toBe(false)
    })

    it('a Bridge deposit keeps the bank text, whatever its currency', () => {
        expect(isMantecaPesoDeposit('bridge-onramp', tx({ currency: ars }))).toBe(false)
    })

    it('a Manteca deposit with no currency keeps the bank text', () => {
        expect(isMantecaPesoDeposit('manteca-onramp', tx({}))).toBe(false)
    })
})
