import { sameDayExtraText, usdFeePartsText } from '../fee-text'
import type { UsdPayoutSpeedOption } from '../usd-payout-speed'

describe('what a USD fee is made of', () => {
    it.each([
        [{ percent: 0.3, fixedUsd: 0 }, '0.3%'],
        [{ percent: 0.3, fixedUsd: 5 }, '0.3% + $5'],
        // never "0%" next to a flat fee
        [{ percent: 0, fixedUsd: 1 }, '$1'],
        [{ percent: 0, fixedUsd: 0 }, ''],
    ])('%j reads "%s"', (parts, text) => {
        expect(usdFeePartsText(parts)).toBe(text)
    })
})

describe('what same day adds', () => {
    const option = (feeUsd: string, railFeeUsd: string): UsdPayoutSpeedOption => ({
        speed: 'ach',
        quote: { feeUsd, bankReceivesUsd: '100.00', totalUsd: '0' },
        railFeeUsd,
        minimumUsd: '1.00',
        hasPayoutFee: true,
        block: null,
    })

    it('is what the rail itself costs more, to the cent', () => {
        expect(sameDayExtraText(option('0.30', '0.00'), option('5.30', '5.00'))).toBe('+$5')
        expect(sameDayExtraText(option('5.30', '5.00'), option('0.30', '0.00'))).toBeNull()
        expect(sameDayExtraText(option('0.30', '0.00'), undefined)).toBeNull()
    })

    it('is nothing when only one of the two prices is new: the fee started and the table is not read again', () => {
        expect(sameDayExtraText(option('0.00', '0.00'), option('0.30', '0.00'))).toBeNull()
    })
})
