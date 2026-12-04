import type { UserLimitsResponse } from '@/interfaces/interfaces'
import type { CapabilityRoute } from '@/types/capabilities'
import { providerLimits, qrLimits } from '../providerLimits'

const ars = {
    exchangeCountry: 'ARG',
    type: 'EXCHANGE' as const,
    asset: 'ARS',
    yearlyLimit: '30000000',
    availableYearlyLimit: '27500000',
    monthlyLimit: '2500000',
    availableMonthlyLimit: '1840000',
}
const brl = { ...ars, exchangeCountry: 'BRA', asset: 'BRL', availableMonthlyLimit: '800' }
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

    it("gives each Manteca entity what is left of its own currency's monthly limit", () => {
        expect(providerLimits('manteca-ar', limits, [])).toEqual([
            { kind: 'monthly', currency: 'ARS', left: '1840000', operations: ['deposit', 'withdraw', 'pay'] },
        ])
        expect(providerLimits('manteca-br', limits, pix('manteca', ['withdraw']))).toEqual([
            { kind: 'monthly', currency: 'BRL', left: '800', operations: ['withdraw'] },
        ])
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
            { kind: 'monthly', currency: 'ARS', left: '1840000', operations: ['deposit', 'withdraw', 'pay'] },
        ])
    })

    it("keeps Manteca's BRL limit while a QR payment still runs through Manteca", () => {
        const routes = [...pix('avenia', ['deposit', 'withdraw']), ...pix('manteca', ['pay'])]
        expect(qrLimits(limits, routes, false)).toEqual([
            { kind: 'room', currency: 'BRL', room, operations: ['deposit', 'withdraw'] },
            { kind: 'monthly', currency: 'BRL', left: '800', operations: ['pay'] },
            { kind: 'monthly', currency: 'ARS', left: '1840000', operations: ['deposit', 'withdraw', 'pay'] },
        ])
    })

    it('keeps ARS alone when the residence blocks Pix payments', () => {
        expect(qrLimits(limits, pix('avenia', ['deposit', 'withdraw', 'pay']), true)).toEqual([
            { kind: 'monthly', currency: 'ARS', left: '1840000', operations: ['deposit', 'withdraw', 'pay'] },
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
            { kind: 'monthly', currency: 'BRL', left: '800', operations: ['pay'] },
        ])
    })

    it('no Pix route at all: Manteca serves every BRL operation', () => {
        expect(providerLimits('manteca-br', limits, [])).toEqual([
            { kind: 'monthly', currency: 'BRL', left: '800', operations: ['deposit', 'withdraw', 'pay'] },
        ])
    })
})
