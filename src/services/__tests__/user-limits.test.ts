import { parseUserLimits } from '../user-limits'

const MANTECA_ARS = {
    exchangeCountry: 'ARG',
    type: 'EXCHANGE',
    asset: 'ARS',
    yearlyLimit: '12000000',
    availableYearlyLimit: '11800000',
    monthlyLimit: '1000000',
    availableMonthlyLimit: '950000',
}
const BRIDGE = { onRampPerTransaction: '10000', offRampPerTransaction: '10000', asset: 'USD' }
const AVENIA = {
    currency: 'BRL',
    deposit: { brlLeft: '120000.00', usdLeft: '18500.00', blocked: false },
    payout: { brlLeft: null, usdLeft: null, blocked: true },
}
const LIMITS = { manteca: [MANTECA_ARS], bridge: BRIDGE, avenia: AVENIA, unavailable: ['avenia'] }

describe('parseUserLimits (PEANUT-UI-V2W)', () => {
    it('accepts valid limits', () => {
        expect(parseUserLimits(LIMITS)).toEqual(LIMITS)
    })

    it('reads a user with no provider, and an API before M5, as no limits and nothing unavailable', () => {
        const none = { manteca: null, bridge: null, avenia: null, unavailable: [] }
        expect(parseUserLimits({ manteca: null, bridge: null })).toEqual(none)
        expect(parseUserLimits(none)).toEqual(none)
    })

    it('reads a numeric Manteca figure as its string', () => {
        const parsed = parseUserLimits({ ...LIMITS, manteca: [{ ...MANTECA_ARS, availableMonthlyLimit: 950000 }] })
        expect(parsed?.manteca).toEqual([MANTECA_ARS])
    })

    it('drops what this build does not know and keeps the rest', () => {
        const parsed = parseUserLimits({
            ...LIMITS,
            manteca: [MANTECA_ARS, { ...MANTECA_ARS, type: 'CARD' }],
            unavailable: ['manteca', 'bridge'],
        })
        expect(parsed?.manteca).toEqual([MANTECA_ARS])
        expect(parsed?.unavailable).toEqual(['manteca'])
    })

    it.each([
        ['an empty object', {}],
        ['null', null],
        ['limits without bridge', { manteca: null }],
        ['an array', [LIMITS]],
        ['an unavailable that is a string', { ...LIMITS, unavailable: 'manteca' }],
        ['an unavailable that is an object', { ...LIMITS, unavailable: { manteca: true } }],
        ['manteca limits that are an object', { ...LIMITS, manteca: MANTECA_ARS }],
        ['a manteca limit with a boolean amount', { ...LIMITS, manteca: [{ ...MANTECA_ARS, monthlyLimit: true }] }],
        ['a manteca limit with no asset', { ...LIMITS, manteca: [{ ...MANTECA_ARS, asset: undefined }] }],
        ['a manteca limit that is not an object', { ...LIMITS, manteca: ['ARS'] }],
        ['bridge limits that are a string', { ...LIMITS, bridge: '10000' }],
        ['bridge limits without an asset', { ...LIMITS, bridge: { ...BRIDGE, asset: undefined } }],
        ['avenia limits in another currency', { ...LIMITS, avenia: { ...AVENIA, currency: 'USD' } }],
        [
            'an avenia room without blocked',
            { ...LIMITS, avenia: { ...AVENIA, payout: { brlLeft: null, usdLeft: null } } },
        ],
    ])('rejects %s', (_, body) => {
        expect(parseUserLimits(body)).toBeNull()
    })
})
