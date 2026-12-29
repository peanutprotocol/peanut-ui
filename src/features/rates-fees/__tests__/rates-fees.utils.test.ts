import {
    convertCurrencyAmount,
    defaultCurrencyForCountry,
    FALLBACK_FEE_SCHEDULE,
    getPctFee,
    getMonthlyFreeUsd,
    usdPayoutFees,
    getActiveFlatFeeForCurrency,
    getOrderedCurrencies,
    parseLocaleAmount,
} from '../rates-fees.utils'

describe('rates-fees.utils', () => {
    it('picks adaptable default currency and list ordering by user residence while keeping USD 1:1', () => {
        expect(defaultCurrencyForCountry('AR')).toBe('ARS')
        expect(defaultCurrencyForCountry('br')).toBe('BRL')
        expect(defaultCurrencyForCountry('MX')).toBe('MXN')
        expect(defaultCurrencyForCountry('CO')).toBe('COP')
        expect(defaultCurrencyForCountry('GB')).toBe('GBP')
        expect(defaultCurrencyForCountry('US')).toBe('USD')
        expect(defaultCurrencyForCountry('DE')).toBe('EUR')
        expect(defaultCurrencyForCountry(null)).toBe('EUR')

        const arOrder = getOrderedCurrencies('AR')
        expect(arOrder[0]).toBe('ARS')
        expect(arOrder).toContain('USD')
        expect(arOrder).toHaveLength(7)

        const brOrder = getOrderedCurrencies('BR')
        expect(brOrder[0]).toBe('BRL')
        expect(brOrder).toContain('USD')

        const defaultOrder = getOrderedCurrencies(undefined)
        expect(defaultOrder[0]).toBe('EUR')
        expect(defaultOrder).toContain('USD')
    })

    it('converts amounts bilaterally and deducts flat local fees on add and withdraw', () => {
        expect(convertCurrencyAmount({ amount: 178259, rate: 1782.59, direction: 'add' })).toBeCloseTo(100, 4)
        expect(convertCurrencyAmount({ amount: 100, rate: 1716.55, direction: 'withdraw' })).toBeCloseTo(171655, 2)
        expect(convertCurrencyAmount({ amount: 500, rate: 0.928, direction: 'add', flatFeeLocal: 0.5 })).toBeCloseTo(
            499.5 / 0.928,
            4
        )
        // Brazil Pix withdrawal net proceeds: 100 USD * 5.70 BRL/USD - R$ 0.75 = R$ 569.25
        expect(
            convertCurrencyAmount({ amount: 100, rate: 5.7, direction: 'withdraw', flatFeeLocal: 0.75 })
        ).toBeCloseTo(569.25, 2)
        expect(convertCurrencyAmount({ amount: 0, rate: 100, direction: 'add' })).toBe(0)
    })

    it('parses locale-formatted numbers and dot decimals in es/pt cleanly', () => {
        expect(parseLocaleAmount('100.000,50', 'es-AR')).toBe(100000.5)
        expect(parseLocaleAmount('100.000', 'es-AR')).toBe(100000)
        expect(parseLocaleAmount('1.500', 'pt-BR')).toBe(1500)
        expect(parseLocaleAmount('0.5', 'es-AR')).toBe(0.5)
        expect(parseLocaleAmount('0.5', 'pt-BR')).toBe(0.5)
        expect(parseLocaleAmount('0.500', 'es-AR')).toBe(0.5)
        expect(parseLocaleAmount('12.34', 'pt-BR')).toBe(12.34)
        expect(parseLocaleAmount('12,34', 'pt-BR')).toBe(12.34)
        expect(parseLocaleAmount('100,000.50', 'en-US')).toBe(100000.5)
        expect(parseLocaleAmount('500', 'pt-BR')).toBe(500)
        expect(parseLocaleAmount('', 'en-US')).toBe(0)
    })

    it('surfaces only non-zero flat/provider fees and respects Brazil residency for Avenia Pix', () => {
        expect(getActiveFlatFeeForCurrency(FALLBACK_FEE_SCHEDULE, 'ARS', 'add', 'AR')).toBeNull()
        expect(getActiveFlatFeeForCurrency(FALLBACK_FEE_SCHEDULE, 'EUR', 'add', 'DE')).toBeNull()
        expect(getActiveFlatFeeForCurrency(FALLBACK_FEE_SCHEDULE, 'USD', 'add', 'US')).toBeNull()
        expect(getActiveFlatFeeForCurrency(FALLBACK_FEE_SCHEDULE, 'USD', 'withdraw', 'US')).toEqual({
            amount: 20,
            currency: 'USD',
            payer: 'provider',
            railHint: 'wire',
        })
        expect(getActiveFlatFeeForCurrency(FALLBACK_FEE_SCHEDULE, 'BRL', 'add', 'AR')).toBeNull()
        expect(getActiveFlatFeeForCurrency(FALLBACK_FEE_SCHEDULE, 'BRL', 'add', 'BR')).toEqual({
            amount: 0.75,
            currency: 'BRL',
            payer: 'provider',
            railHint: undefined,
        })
    })

    it("reads the schedule's 'deposit' rows for adding money, and never for withdrawing", () => {
        const schedule = {
            ...FALLBACK_FEE_SCHEDULE,
            bankTransfers: FALLBACK_FEE_SCHEDULE.bankTransfers.map((row) =>
                row.id === 'usd-deposit' ? { ...row, flatFee: '1.50', payer: 'provider' as const } : row
            ),
        }
        expect(getActiveFlatFeeForCurrency(schedule, 'USD', 'add', 'US')).toEqual({
            amount: 1.5,
            currency: 'USD',
            payer: 'provider',
            railHint: undefined,
        })
        expect(getActiveFlatFeeForCurrency(schedule, 'USD', 'withdraw', 'US')?.railHint).toBe('wire')
    })

    it('states the percentage alone when there is no fixed part, and the free month on withdrawals only', () => {
        const schedule = {
            ...FALLBACK_FEE_SCHEDULE,
            bankTransfers: FALLBACK_FEE_SCHEDULE.bankTransfers.map((row) =>
                row.currency === 'USD' && row.direction === 'withdraw'
                    ? { ...row, withdrawPctFee: '0.005', withdrawFreeMonthlyUsd: '1000.00' }
                    : row
            ),
        }
        expect(usdPayoutFees(schedule, 'en-US')).toEqual({
            ach: '0.5%',
            sameDay: null,
            wire: '$20 + 0.5%',
            wireRail: '$20',
        })
        expect(getMonthlyFreeUsd(schedule, 'USD', 'withdraw')).toBe(1000)
        expect(getMonthlyFreeUsd(schedule, 'USD', 'add')).toBe(0)
        expect(getMonthlyFreeUsd(schedule, 'EUR', 'withdraw')).toBe(0)
        expect(getMonthlyFreeUsd(FALLBACK_FEE_SCHEDULE, 'USD', 'withdraw')).toBe(0)
    })

    it('states the USD payout fee on withdrawals only, and nothing while it is off', () => {
        const schedule = {
            ...FALLBACK_FEE_SCHEDULE,
            bankTransfers: FALLBACK_FEE_SCHEDULE.bankTransfers.map((row) =>
                row.id === 'usd-ach-out'
                    ? { ...row, flatFee: '1', withdrawPctFee: '0.005' }
                    : row.id === 'usd-wire-out'
                      ? { ...row, flatFee: '21', withdrawPctFee: '0.005' }
                      : row
            ),
        }
        expect(usdPayoutFees(schedule, 'en-US')).toEqual({
            ach: '$1 + 0.5%',
            sameDay: null,
            wire: '$21 + 0.5%',
            wireRail: '$20',
        })
        expect(getPctFee(schedule, 'USD', 'withdraw')).toBe(0.005)
        expect(getPctFee(schedule, 'USD', 'add')).toBeNull()
        expect(getPctFee(schedule, 'EUR', 'withdraw')).toBeNull()

        expect(usdPayoutFees(FALLBACK_FEE_SCHEDULE, 'en-US')).toEqual({
            ach: '$0',
            sameDay: null,
            wire: '$20',
            wireRail: '$20',
        })
        expect(getPctFee(FALLBACK_FEE_SCHEDULE, 'USD', 'withdraw')).toBeNull()
    })
})
