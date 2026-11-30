import type { UserLimitsResponse } from '@/interfaces/interfaces'
import type { CapabilityRoute } from '@/types/capabilities'
import { providerLimits } from '../providerLimits'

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
            { kind: 'monthly', currency: 'ARS', left: '1840000' },
        ])
        expect(providerLimits('manteca-br', limits, pix('manteca', ['withdraw']))).toEqual([
            { kind: 'monthly', currency: 'BRL', left: '800' },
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
