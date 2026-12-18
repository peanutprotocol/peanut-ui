import type { UserLimitsResponse } from '@/interfaces/interfaces'
import type { CapabilityRoute } from '@/types/capabilities'
import { isPeriodLimitConstraint, providerLimits, qrLimits } from '../providerLimits'
import { isBrUserEligibleForLimitIncrease } from '../utils'

const ars = {
    exchangeCountry: 'ARG',
    type: 'EXCHANGE' as const,
    asset: 'ARS',
    yearlyLimit: '30000000',
    availableYearlyLimit: '27500000',
    monthlyLimit: '2500000',
    availableMonthlyLimit: '1840000',
}
const brl = {
    ...ars,
    exchangeCountry: 'BRA',
    asset: 'BRL',
    monthlyLimit: '1000',
    availableMonthlyLimit: '800',
    yearlyLimit: '12000',
    availableYearlyLimit: '10000',
}
const braUsdt = {
    exchangeCountry: 'BRAZIL',
    type: 'EXCHANGE' as const,
    asset: 'USDT',
    monthlyLimit: '1000',
    availableMonthlyLimit: '800',
    yearlyLimit: '12000',
    availableYearlyLimit: '10000',
}
const room = {
    currency: 'BRL' as const,
    deposit: { brlLeft: '98500.00', usdLeft: '18100.00', blocked: false },
    payout: { brlLeft: '104200.00', usdLeft: '19150.00', blocked: false },
}
const limits: UserLimitsResponse = {
    bridge: { onRampPerTransaction: '100000', offRampPerTransaction: '100000', asset: 'USD' },
    manteca: [ars, brl],
    avenia: room,
    unavailable: [],
}
const pix = (provider: string, operations: string[]) =>
    operations.map((operation) => ({ operation, method: 'PIX_BR', provider, state: 'ready' })) as CapabilityRoute[]

describe('providerLimits', () => {
    it('gives Avenia its room for the Pix operations it serves', () => {
        expect(providerLimits('avenia-br', limits, pix('avenia', ['deposit', 'withdraw']))).toEqual([
            { kind: 'room', currency: 'BRL', room, operations: ['deposit', 'withdraw'] },
        ])
    })

    it('gives Avenia nothing when its room was not read or no Pix route names it', () => {
        expect(providerLimits('avenia-br', { ...limits, avenia: null }, pix('avenia', ['withdraw']))).toEqual([])
        expect(providerLimits('avenia-br', limits, pix('manteca', ['withdraw']))).toEqual([])
    })

    it('gives each Manteca entity both monthly and yearly remaining limits', () => {
        expect(providerLimits('manteca-ar', limits, [])).toEqual([
            {
                kind: 'manteca',
                currency: 'ARS',
                geo: 'AR',
                monthlyLeft: '1840000',
                monthlyLimit: '2500000',
                yearlyLeft: '27500000',
                yearlyLimit: '30000000',
                operations: ['deposit', 'withdraw', 'pay'],
            },
        ])
        expect(providerLimits('manteca-br', limits, pix('manteca', ['withdraw']))).toEqual([
            {
                kind: 'manteca',
                currency: 'BRL',
                geo: 'BR',
                monthlyLeft: '800',
                monthlyLimit: '1000',
                yearlyLeft: '10000',
                yearlyLimit: '12000',
                operations: ['withdraw'],
            },
        ])
    })

    it('matches Brazil Manteca limits returned in USDT and displays them as USD (F21)', () => {
        const usdtLimits: UserLimitsResponse = { ...limits, manteca: [ars, braUsdt] }
        expect(providerLimits('manteca-br', usdtLimits, pix('manteca', ['withdraw']))).toEqual([
            {
                kind: 'manteca',
                currency: 'USD',
                geo: 'BR',
                monthlyLeft: '800',
                monthlyLimit: '1000',
                yearlyLeft: '10000',
                yearlyLimit: '12000',
                operations: ['withdraw'],
            },
        ])
        expect(isBrUserEligibleForLimitIncrease([braUsdt])).toBe(true)
        expect(isBrUserEligibleForLimitIncrease([{ ...braUsdt, exchangeCountry: 'BR', monthlyLimit: '5000' }])).toBe(
            false
        )
    })

    it("drops Manteca's BRL limit when every Pix route names Avenia", () => {
        expect(providerLimits('manteca-br', limits, pix('avenia', ['deposit', 'withdraw', 'pay']))).toEqual([])
    })

    it('gives Manteca nothing without an account there', () => {
        expect(providerLimits('manteca-ar', { ...limits, manteca: null }, [])).toEqual([])
    })

    it('gives Bridge nothing: the API sends no total for it, only a per-transfer cap', () => {
        expect(providerLimits('bridge-eea', limits, [])).toEqual([])
        expect(providerLimits('bridge-us', limits, [])).toEqual([])
    })

    it('gives nothing before the limits are read', () => {
        expect(providerLimits('avenia-br', null, pix('avenia', ['withdraw']))).toEqual([])
        expect(providerLimits('manteca-ar', null, [])).toEqual([])
    })
})

// the QR payments drawer shows what production's shows there: BRL, then ARS
describe('qrLimits', () => {
    it("shows Avenia's room for every Pix operation it serves, then Manteca's ARS limit", () => {
        expect(qrLimits(limits, pix('avenia', ['deposit', 'withdraw', 'pay']), false)).toEqual([
            { kind: 'room', currency: 'BRL', room, operations: ['deposit', 'withdraw', 'pay'] },
            {
                kind: 'manteca',
                currency: 'ARS',
                geo: 'AR',
                monthlyLeft: '1840000',
                monthlyLimit: '2500000',
                yearlyLeft: '27500000',
                yearlyLimit: '30000000',
                operations: ['deposit', 'withdraw', 'pay'],
            },
        ])
    })

    it("keeps Manteca's BRL limit while a QR payment still runs through Manteca", () => {
        const routes = [...pix('avenia', ['deposit', 'withdraw']), ...pix('manteca', ['pay'])]
        expect(qrLimits(limits, routes, false)).toEqual([
            { kind: 'room', currency: 'BRL', room, operations: ['deposit', 'withdraw'] },
            {
                kind: 'manteca',
                currency: 'BRL',
                geo: 'BR',
                monthlyLeft: '800',
                monthlyLimit: '1000',
                yearlyLeft: '10000',
                yearlyLimit: '12000',
                operations: ['pay'],
            },
            {
                kind: 'manteca',
                currency: 'ARS',
                geo: 'AR',
                monthlyLeft: '1840000',
                monthlyLimit: '2500000',
                yearlyLeft: '27500000',
                yearlyLimit: '30000000',
                operations: ['deposit', 'withdraw', 'pay'],
            },
        ])
    })

    it('keeps ARS alone when the residence blocks Pix payments', () => {
        expect(qrLimits(limits, pix('avenia', ['deposit', 'withdraw', 'pay']), true)).toEqual([
            {
                kind: 'manteca',
                currency: 'ARS',
                geo: 'AR',
                monthlyLeft: '1840000',
                monthlyLimit: '2500000',
                yearlyLeft: '27500000',
                yearlyLimit: '30000000',
                operations: ['deposit', 'withdraw', 'pay'],
            },
        ])
    })

    it('shows nothing without a QR limit, and nothing before the limits are read', () => {
        expect(qrLimits({ ...limits, manteca: null, avenia: null }, [], false)).toEqual([])
        expect(qrLimits(null, pix('avenia', ['pay']), false)).toEqual([])
    })
})

// review L4: Manteca's box names the operations Manteca serves for the user, not all three
describe('the operations of a Manteca limit', () => {
    it('Manteca serving only QR payments in Brazil: its BRL limit covers paying alone', () => {
        const routes = [...pix('avenia', ['deposit', 'withdraw']), ...pix('manteca', ['pay'])]
        expect(providerLimits('manteca-br', limits, routes)).toEqual([
            {
                kind: 'manteca',
                currency: 'BRL',
                geo: 'BR',
                monthlyLeft: '800',
                monthlyLimit: '1000',
                yearlyLeft: '10000',
                yearlyLimit: '12000',
                operations: ['pay'],
            },
        ])
    })

    it('no Pix route at all: Manteca serves every BRL operation', () => {
        expect(providerLimits('manteca-br', limits, [])).toEqual([
            {
                kind: 'manteca',
                currency: 'BRL',
                geo: 'BR',
                monthlyLeft: '800',
                monthlyLimit: '1000',
                yearlyLeft: '10000',
                yearlyLimit: '12000',
                operations: ['deposit', 'withdraw', 'pay'],
            },
        ])
    })
})

describe('R2-F34: dual-geo BR eligibility scoping & period limit constraint guard', () => {
    it('does not route a dual-geo AR+BR user into legacy Brazil Sumsub when active currency is ARS', () => {
        const dualGeo = [ars, braUsdt]
        expect(isBrUserEligibleForLimitIncrease(dualGeo, 'ARS')).toBe(false)
        expect(isBrUserEligibleForLimitIncrease(dualGeo, 'BRL')).toBe(true)
        expect(isBrUserEligibleForLimitIncrease(dualGeo, 'USDT')).toBe(true)
    })

    it('returns false for per-transaction caps and true for monthly/yearly caps', () => {
        expect(isPeriodLimitConstraint({ limitWindow: 'per-transaction', daysUntilReset: null })).toBe(false)
        expect(isPeriodLimitConstraint({ limitWindow: 'monthly', daysUntilReset: 12 })).toBe(true)
        expect(isPeriodLimitConstraint({ limitWindow: 'yearly', daysUntilReset: null })).toBe(true)
        expect(isPeriodLimitConstraint({ daysUntilReset: null })).toBe(false)
        expect(isPeriodLimitConstraint({ daysUntilReset: 5 })).toBe(true)
    })
})
