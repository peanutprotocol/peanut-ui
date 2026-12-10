import { isUsableSavedAccount, lacksIbanCountry, withPolishIbanCountry } from '@/utils/bridge-accounts.utils'

// The ECBS example Polish IBAN, a public sample, not a real customer account.
const PL_NRB = '61109010140000071219812874'

describe('withPolishIbanCountry', () => {
    it('completes a Polish account number typed without "PL"', () => {
        expect(withPolishIbanCountry(PL_NRB)).toBe(`PL${PL_NRB}`)
    })

    it('keeps the spacing the user typed', () => {
        expect(withPolishIbanCountry(' 61 1090 1014 0000 0712 1981 2874 ')).toBe('PL61 1090 1014 0000 0712 1981 2874')
    })

    it.each([
        ['a full IBAN', `PL${PL_NRB}`],
        ['a German IBAN', 'DE89370400440532013000'],
        ['26 digits that are no Polish IBAN', '61109010140000071219812875'],
        ['a half-typed number', PL_NRB.slice(0, 20)],
        ['an empty field', ''],
    ])('leaves %s unchanged', (_case, value) => {
        expect(withPolishIbanCountry(value)).toBe(value)
    })
})

describe('lacksIbanCountry', () => {
    it.each([PL_NRB, '61 1090 1014'])('is true for digits only (%s)', (value) => {
        expect(lacksIbanCountry(value)).toBe(true)
    })

    it.each([`PL${PL_NRB}`, 'DE89 3704', ''])('is false otherwise (%p)', (value) => {
        expect(lacksIbanCountry(value)).toBe(false)
    })
})

describe('isUsableSavedAccount', () => {
    it.each(['not_owned_by_current_bridge_customer', 'bridge_account_replacement_pending', 'removed_by_support'])(
        'hides an account the API switched off until it is added again (%s)',
        (deactivationReason) => {
            expect(isUsableSavedAccount({ deactivationReason })).toBe(false)
        }
    )

    it.each([undefined, null, '', 'RETURNED', 'deactivated'])(
        'keeps an account without a re-add reason (%p)',
        (deactivationReason) => {
            expect(isUsableSavedAccount({ deactivationReason })).toBe(true)
        }
    )
})
