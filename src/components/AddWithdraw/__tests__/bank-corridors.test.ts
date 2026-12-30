import {
    addressCountryAlpha2,
    addressCountryAlpha3,
    addressStatesFor,
    asksAddressCountry,
    bankCorridorFor,
    corridorAcceptsAddressCountry,
    findSavedBankAccount,
    fixedAddressCountry,
    hasBridgeBankCorridor,
    isOwnerAddressCountryAccepted,
    isSavedUnderName,
    usStreetLacksLeadingNumber,
    usStreetProblem,
} from '../bank-corridors'
import { buildResidenceCountryOptions } from '@/utils/residence-options'
import { BridgeAccountType } from '@/app/actions/types/users.types'
import { COUNTRY_SPECIFIC_METHODS, countryData } from '@/components/AddMoney/consts'
import { liveRailsForCountry, soleLiveRailForCountry } from '@/features/destinations/country-rails'
import { liveWithdrawCurrencies, withdrawPayoutCurrency } from '@/features/withdraw/components/withdraw-currencies'
import { isMantecaCountry } from '@/constants/manteca.consts'
import { getCountryCodeForWithdraw } from '@/utils/withdraw.utils'
import { AccountType, type Account } from '@/interfaces/interfaces'

const fieldNames = (country: string) => bankCorridorFor(country)?.fields.map((field) => field.name)
const fieldFor = (country: string, name: string) =>
    bankCorridorFor(country)?.fields.find((field) => field.name === name)

describe('withdrawing to a Colombian bank account', () => {
    it('is offered as a live rail, not a coming-soon one', () => {
        const bank = COUNTRY_SPECIFIC_METHODS['CO'].withdraw.find((method) =>
            method.id.endsWith('-default-bank-withdraw')
        )
        expect(bank?.isSoon).toBe(false)
        expect(bank?.path).toBe('/withdraw/co/bank')
        expect(liveRailsForCountry('CO', 'withdraw')).toContainEqual(expect.objectContaining({ id: bank?.id }))
    })

    it('collects the document, the bank code, the account type and the phone', () => {
        expect(fieldNames('CO')).toEqual([
            'documentType',
            'documentNumber',
            'bankCode',
            'accountCategory',
            'phoneNumber',
        ])
        expect(bankCorridorFor('CO')?.accountType).toBe(BridgeAccountType.CO_BANK_TRANSFER)
    })

    it('asks for no beneficiary address', () => {
        expect(bankCorridorFor('CO')?.needsAddress).toBe(false)
    })

    it('offers the Colombian identity documents', () => {
        expect(fieldFor('CO', 'documentType')?.options?.map((option) => option.value)).toEqual([
            'cc',
            'ce',
            'nit',
            'pp',
        ])
        expect(fieldFor('CO', 'accountCategory')?.options?.map((option) => option.value)).toEqual([
            'savings',
            'checking',
        ])
    })

    it.each([
        ['accountNumber-ish', '12345678910', true],
        ['too short', '1234', false],
    ])('checks the account number (%s)', (_case, value, expected) => {
        expect(bankCorridorFor('CO')?.accountTest(value)).toBe(expected)
    })

    it.each([
        ['bankCode', '1007', true],
        ['bankCode', '100700', false],
        ['documentNumber', '1234567890', true],
        ['documentNumber', '12', false],
        ['phoneNumber', '+573001234567', true],
        ['phoneNumber', '+5215512345678', false],
    ])('checks %s "%s"', (name, value, expected) => {
        expect(fieldFor('CO', name)?.test?.(value)).toBe(expected)
    })

    it('strips punctuation from what reaches the provider', () => {
        expect(fieldFor('CO', 'bankCode')?.normalize?.('1-0 0 7')).toBe('1007')
    })
})

describe('the corridors the table absorbed', () => {
    it('keeps Mexico on an 18-digit CLABE with an address', () => {
        const mx = bankCorridorFor('MX')
        expect(mx?.accountType).toBe(BridgeAccountType.CLABE)
        expect(mx?.accountField).toBe('clabe')
        expect(mx?.needsAddress).toBe(true)
        expect(mx?.accountTest('002180015678912349')).toBe(true)
        expect(mx?.accountTest('123')).toBe(false)
    })

    it('keeps the UK on a sort code and now carries a beneficiary address', () => {
        const gb = bankCorridorFor('GBR')
        expect(gb?.accountType).toBe(BridgeAccountType.GB)
        // Bridge requires the beneficiary address on the UK body; the UK has no state.
        expect(gb?.needsAddress).toBe(true)
        expect(addressStatesFor(fixedAddressCountry(gb!))).toEqual([])
        expect(asksAddressCountry(gb!)).toBe(false)
        expect(gb?.fields.map((field) => field.name)).toEqual(['sortCode'])
        expect(gb?.fields[0].test?.('12-34-56')).toBe(true)
    })

    it('keeps the US on a routing number with an address', () => {
        const us = bankCorridorFor('USA')
        expect(us?.accountType).toBe(BridgeAccountType.US)
        expect(us?.needsAddress).toBe(true)
        expect(us?.fields.map((field) => field.name)).toEqual(['routingNumber'])
    })

    it('sends a SEPA country to the IBAN corridor and an unknown one nowhere', () => {
        expect(bankCorridorFor('DEU')?.accountType).toBe(BridgeAccountType.IBAN)
        expect(bankCorridorFor('ZZ')).toBeNull()
    })

    it('carries a beneficiary address on the SEPA corridor, with no state', () => {
        const sepa = bankCorridorFor('DEU')
        // Bridge requires the beneficiary address on the SEPA body; SEPA has no state.
        expect(sepa?.needsAddress).toBe(true)
        expect(fixedAddressCountry(sepa!)).toBeNull()
        expect(asksAddressCountry(sepa!)).toBe(false)
    })
})

/**
 * The corridor table is the one source for "is a bank withdrawal wired here".
 * `hasBridgeBankCorridor` reads it, and so does the money-out picker's own list
 * (`enabledBankWithdrawCountries` → the "To Bank" rail). These are two encodings
 * of the same fact, so they must agree on every country or a Colombia-shaped
 * gap opens again — the picker offers a waitlist for a country whose form works,
 * or the reverse.
 */
describe('hasBridgeBankCorridor — the single bank-withdraw predicate', () => {
    it('is true for Colombia now that co_bank_transfer is wired', () => {
        expect(hasBridgeBankCorridor('CO')).toBe(true)
    })

    it('is true for a Bridge country by 2- or 3-letter id', () => {
        expect(hasBridgeBankCorridor('DEU')).toBe(true)
        expect(hasBridgeBankCorridor('SE')).toBe(true) // non-euro SEPA still reaches the IBAN corridor
        expect(hasBridgeBankCorridor('US')).toBe(true)
        expect(hasBridgeBankCorridor('MX')).toBe(true)
    })

    it('is false for Manteca-only countries — their own rails gate them', () => {
        expect(hasBridgeBankCorridor('AR')).toBe(false)
        expect(hasBridgeBankCorridor('BR')).toBe(false)
    })

    it('is false for a country with no rail', () => {
        expect(hasBridgeBankCorridor('IN')).toBe(false)
    })
})

/**
 * Four non-euro SEPA members were reported as "local currency" withdrawals
 * (TASK-22153). They are not: each keeps its own currency at home, but its
 * only withdraw rail is the IBAN corridor, which pays euros over SEPA. The
 * picker lists them under EUR, never under a row that would promise lek,
 * koruna, forint or leu.
 */
describe('the non-euro SEPA members reported on the withdraw list', () => {
    it.each([
        ['Albania', 'AL', 'ALL'],
        ['Czechia', 'CZE', 'CZK'],
        ['Hungary', 'HUN', 'HUF'],
        ['Moldova', 'MD', 'MDL'],
    ])('%s (%s, home currency %s) withdraws over the IBAN corridor, paid in euros', (_name, id, currency) => {
        const country = countryData.find((entry) => entry.type === 'country' && entry.id === id)
        expect(country?.currency).toBe(currency)
        expect(bankCorridorFor(getCountryCodeForWithdraw(id))?.accountType).toBe(BridgeAccountType.IBAN)
        expect(hasBridgeBankCorridor(id)).toBe(true)
        expect(soleLiveRailForCountry(id, 'withdraw')?.path).toBe(`/withdraw/${id.toLowerCase()}/bank`)
        expect(withdrawPayoutCurrency(country!)).toBe('EUR')
    })

    it('the picker files them under the EUR row and offers no row in their home currency', () => {
        const currencies = liveWithdrawCurrencies()
        const eur = currencies.find((row) => row.code === 'EUR')
        expect(eur?.countries.map((country) => country.id)).toEqual(expect.arrayContaining(['AL', 'CZE', 'HUN', 'MD']))
        expect(currencies.map((row) => row.code)).not.toEqual(expect.arrayContaining(['ALL']))
        expect(currencies.map((row) => row.code)).not.toEqual(expect.arrayContaining(['CZK']))
        expect(currencies.map((row) => row.code)).not.toEqual(expect.arrayContaining(['HUF']))
        expect(currencies.map((row) => row.code)).not.toEqual(expect.arrayContaining(['MDL']))
    })
})

describe('the withdraw picker and the withdraw form agree on every country', () => {
    it('picker "supported" set equals the form/offramp "allowed" set', () => {
        const disagreements: string[] = []
        for (const country of countryData) {
            if (country.type !== 'country') continue
            // picker: a country is shown when it has a live withdraw rail
            const pickerSupported = liveRailsForCountry(country.id, 'withdraw').length > 0
            // form/offramp: a Bridge corridor exists, or the Manteca flow serves it
            const formAllowed = hasBridgeBankCorridor(country.id) || isMantecaCountry(country.path)
            if (pickerSupported !== formAllowed) {
                disagreements.push(`${country.id} (${country.currency}): picker=${pickerSupported} form=${formAllowed}`)
            }
        }
        expect(disagreements).toEqual([])
    })
})

/**
 * A prefilled address has to belong to the corridor it lands in, where the
 * corridor fixes the country. A US account takes its owner's address in any
 * country (Bridge beneficiary address validation), so any address fits there.
 */
describe('which country an address may come from', () => {
    it.each([
        ['a Spanish address, euro corridor', 'SEPA', 'ES', true],
        ['an alpha-3 Spanish address, euro corridor', 'SEPA', 'ESP', true],
        ['a US address, euro corridor', 'SEPA', 'US', false],
        ['a UK address, euro corridor', 'SEPA', 'GB', false],
        ['a US address, US corridor', 'USA', 'US', true],
        ['a French address, US corridor', 'USA', 'FR', true],
        ['a UK address, UK corridor', 'GB', 'GBR', true],
        ['a Mexican address, Mexican corridor', 'MX', 'MEX', true],
        ['a Mexican address, US corridor', 'USA', 'MX', true],
    ])('%s', (_, country, addressCountry, expected) => {
        const corridor = bankCorridorFor(country)!
        expect(corridorAcceptsAddressCountry(corridor, addressCountry)).toBe(expected)
    })

    it.each([[null], [undefined], ['']])('an unnamed country is allowed through (%s)', (value) => {
        // the form asked for the address before any of this existed; refusing to
        // fill one in because we cannot name its country is the worse answer
        expect(corridorAcceptsAddressCountry(bankCorridorFor('SEPA')!, value)).toBe(true)
    })

    it('Colombia asks for no address, so the question never arises', () => {
        expect(bankCorridorFor('CO')!.needsAddress).toBe(false)
    })
})

describe("the owner's address on a US account", () => {
    it('asks which country the address is in, only on the US corridor', () => {
        expect(asksAddressCountry(bankCorridorFor('USA'))).toBe(true)
        expect(asksAddressCountry(bankCorridorFor('MX'))).toBe(false)
        expect(asksAddressCountry(bankCorridorFor('GB'))).toBe(false)
        expect(asksAddressCountry(bankCorridorFor('SEPA'))).toBe(false)
        // Colombia asks for no address at all
        expect(asksAddressCountry(bankCorridorFor('CO'))).toBe(false)
        expect(asksAddressCountry(null)).toBe(false)
    })

    it('fixes the country where the corridor has one', () => {
        expect(fixedAddressCountry(bankCorridorFor('MX')!)).toBe('MX')
        expect(fixedAddressCountry(bankCorridorFor('GB')!)).toBe('GB')
        expect(fixedAddressCountry(bankCorridorFor('USA')!)).toBeNull()
    })

    it('offers states for a US or Mexican address and none elsewhere', () => {
        expect(addressStatesFor('US').map((state) => state.code)).toContain('CA')
        expect(addressStatesFor('us').map((state) => state.code)).toContain('NY')
        expect(addressStatesFor('MX').map((state) => state.code)).toContain('CMX')
        for (const country of ['PT', 'AR', 'GB', 'DE', '', null, undefined]) {
            expect(addressStatesFor(country)).toEqual([])
        }
    })

    it('turns an alpha-2 country into the alpha-3 Bridge takes, for countries outside the corridors too', () => {
        expect(addressCountryAlpha3('US')).toBe('USA')
        expect(addressCountryAlpha3('pt')).toBe('PRT')
        expect(addressCountryAlpha3('AR')).toBe('ARG')
        expect(addressCountryAlpha3('NG')).toBe('NGA')
        expect(addressCountryAlpha3('ZZ')).toBeNull()
        expect(addressCountryAlpha3(null)).toBeNull()
    })

    it('reads an alpha-3 country from a saved account back as alpha-2, for any catalog country', () => {
        expect(addressCountryAlpha2('USA')).toBe('US')
        expect(addressCountryAlpha2('ARG')).toBe('AR')
        expect(addressCountryAlpha2('NGA')).toBe('NG')
        expect(addressCountryAlpha2('pt')).toBe('PT')
        expect(addressCountryAlpha2('ZZZ')).toBeNull()
    })
})

/**
 * The provider refused `address.country=CHN` on an external account in a live
 * production test (2026-10-11) and took HKG, TWN, SGP, CAN and GBR. Only the
 * bank form's list drops it: the shared residence list must keep it, so a
 * resident of China can answer truthfully at signup.
 */
describe('countries refused as a payout owner address', () => {
    it.each(['CN', 'CHN', 'cn'])('refuses China (%s)', (code) => {
        expect(isOwnerAddressCountryAccepted(code)).toBe(false)
    })

    it.each(['HK', 'TW', 'SG', 'CA', 'GB', 'US', 'PT', 'HKG', null, ''])('accepts %s', (code) => {
        expect(isOwnerAddressCountryAccepted(code)).toBe(true)
    })

    it('leaves China in the shared residence list', () => {
        expect(buildResidenceCountryOptions('en').map((option) => option.value)).toContain('CN')
    })
})

/**
 * The provider wants a street number on a US address and no PO box or PMB. It
 * does not say the number comes first, so only a line with no digit is
 * refused; a line that does not start with one only gets a hint.
 */
describe('US street lines', () => {
    it.each([
        ['No Yuyao Road', 'noNumber'],
        ['Main Street', 'noNumber'],
        ['PO Box 123', 'poBox'],
        ['P.O. Box 77', 'poBox'],
        ['p o box 9', 'poBox'],
        ['POBox 12', 'poBox'],
        ['Post Office Box 5', 'poBox'],
        ['123 Main St PMB 456', 'poBox'],
        ['Private Mailbox 3', 'poBox'],
    ])('refuses "%s" (%s)', (street, problem) => {
        expect(usStreetProblem(street)).toBe(problem)
    })

    it.each([
        ['123 Main St', false],
        ['No 566 Yuyao Road', true],
        // a unit first, a Wisconsin/Utah grid address, a Puerto Rico urbanization
        ['Apt 4B, 123 Main St', true],
        ['N123W456 Main Rd', true],
        ['W1234 County Rd', true],
        ['Urb Las Gladiolas 150 Calle A', true],
        // "Box" alone is not a PO box: nobody has shown the provider refuses a rural route
        ['RR 2 Box 152', true],
        ['10 Boxwood Ln', false],
        ['5 Pomba St', false],
    ])('takes "%s"; hint shown: %s', (street, hint) => {
        expect(usStreetProblem(street)).toBeNull()
        expect(usStreetLacksLeadingNumber(street)).toBe(hint)
    })

    it('says nothing about an empty line: the required rule owns that', () => {
        expect(usStreetProblem('  ')).toBeNull()
        expect(usStreetLacksLeadingNumber('')).toBe(false)
    })
})

describe('which saved account typed bank details name (TASK-23891)', () => {
    const saved = (account: Partial<Account>) => account as Account
    const US = bankCorridorFor('USA')!
    const GB = bankCorridorFor('GB')!
    const savedUs = saved({ id: 'us', type: AccountType.US, identifier: '123456789', routingNumber: '021000021' })
    const savedGb = saved({ id: 'gb', type: AccountType.GB, identifier: '01234567', sortCode: '200000' })
    const savedIban = saved({ id: 'iban', type: AccountType.IBAN, identifier: 'de89370400440532013000' })

    it('reuses a saved US account only when the routing number matches as well', () => {
        expect(findSavedBankAccount([savedUs], US, '123456789', { routingNumber: '021000021' })).toBe(savedUs)
        // the same number at another bank is a correction for the API
        expect(findSavedBankAccount([savedUs], US, '123456789', { routingNumber: '026009593' })).toBeUndefined()
    })

    it('never reuses a saved account it cannot compare: one saved without its routing number', () => {
        const noRouting = saved({ ...savedUs, routingNumber: undefined })
        expect(findSavedBankAccount([noRouting], US, '123456789', { routingNumber: '021000021' })).toBeUndefined()
    })

    it('compares a UK sort code however it was typed, and falls back to the routing number a UK row keeps', () => {
        expect(findSavedBankAccount([savedGb], GB, '01234567', { sortCode: '20-00-00' })).toBe(savedGb)
        expect(findSavedBankAccount([savedGb], GB, '01234567', { sortCode: '40-00-75' })).toBeUndefined()
        const rowOnly = saved({ ...savedGb, sortCode: undefined, routingNumber: '200000' })
        expect(findSavedBankAccount([rowOnly], GB, '01234567', { sortCode: '20 00 00' })).toBe(rowOnly)
    })

    it('names an IBAN by its number alone, in any case and spacing', () => {
        const IBAN = bankCorridorFor('SEPA')!
        expect(findSavedBankAccount([savedIban], IBAN, 'DE89 3704 0044 0532 0130 00', {})).toBe(savedIban)
    })

    it('keeps the letters of an IBAN: two banks with the same digits are two accounts', () => {
        const IBAN = bankCorridorFor('SEPA')!
        const nwbk = saved({ id: 'nwbk', type: AccountType.IBAN, identifier: 'gb29nwbk60161331926819' })
        expect(findSavedBankAccount([nwbk], IBAN, 'GB29 ABCD 6016 1331 9268 19', {})).toBeUndefined()
        expect(findSavedBankAccount([nwbk], IBAN, 'GB29 NWBK 6016 1331 9268 19', {})).toBe(nwbk)
    })

    it('never takes a saved account of another kind with the same number', () => {
        const usNumberAsGb = saved({ ...savedGb, identifier: '123456789', sortCode: '021000021' })
        expect(findSavedBankAccount([usNumberAsGb], US, '123456789', { routingNumber: '021000021' })).toBeUndefined()
    })

    it('leaves a Colombian account to the API: no saved account keeps its document and bank code', () => {
        const CO = bankCorridorFor('CO')!
        const savedCo = saved({ id: 'co', type: AccountType.CO_BANK_TRANSFER, identifier: '12345678910' })
        expect(
            findSavedBankAccount([savedCo], CO, '12345678910', {
                documentType: 'cc',
                documentNumber: '1234567890',
                bankCode: '1007',
                accountCategory: 'savings',
                phoneNumber: '+573001234567',
            })
        ).toBeUndefined()
    })
})

describe('isSavedUnderName (TASK-24177)', () => {
    const savedAs = (accountOwnerName?: string | null) => ({ details: { accountOwnerName } })

    it.each([
        ['case and spacing', 'ACME  Trading LLC ', 'Acme Trading LLC'],
        ['a curly apostrophe', "Acme's Ltd", 'Acme\u2019s Ltd'],
        ['curly quotes', 'OOO "Acme"', 'OOO \u201cAcme\u201d'],
        ['an accent typed as a separate mark', 'M\u00fcller GmbH', 'Mu\u0308ller GmbH'],
        ['full-width brackets', 'Acme (HK) Ltd', 'Acme \uff08HK\uff09 Ltd'],
        ['full-width letters and spaces', 'Acme Ltd', '\uff21\uff43\uff4d\uff45\u3000\uff2c\uff54\uff44'],
    ])('takes two names that read the same as one: %s', (_, saved, typed) => {
        expect(isSavedUnderName(savedAs(saved), typed)).toBe(true)
        expect(isSavedUnderName(savedAs(typed), saved)).toBe(true)
    })

    it.each([
        ['a typo', 'Acme Tradng LLC', 'Acme Trading LLC'],
        ['a missing accent', 'Muller GmbH', 'M\u00fcller GmbH'],
        ['a superscript digit', 'Studio 10\u00b2', 'Studio 102'],
        ['no saved name', '', 'Acme'],
        ['an unknown saved name', undefined, 'Acme'],
    ])('never takes another name for the typed one: %s', (_, saved, typed) => {
        expect(isSavedUnderName(savedAs(saved), typed)).toBe(false)
    })
})
