import { extractPaymentValue } from './clipboard-extract.utils'

describe('extractPaymentValue', () => {
    it('extracts an EVM address from surrounding text', () => {
        expect(extractPaymentValue('send to 0xaf88d065e77c8cC2239327C5EDb3A432268e5831 pls', 'evmAddress')).toBe(
            '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
        )
        expect(extractPaymentValue('send to 0xaf88d065e77c8cC2239327C5EDb3A432268e5831 pls', 'recipient')).toBe(
            '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
        )
    })

    it('returns null for recipient when no address is present (ENS/username fall through)', () => {
        expect(extractPaymentValue('vitalik.eth', 'recipient')).toBeNull()
        expect(extractPaymentValue('@someuser', 'recipient')).toBeNull()
    })

    it('extracts and cleans an IBAN, dropping spaces and trailing words', () => {
        expect(extractPaymentValue('IBAN: DE89 3704 0044 0532 0130 00', 'iban')).toBe('DE89370400440532013000')
        expect(extractPaymentValue('My IBAN is DE89 3704 0044 0532 0130 00, thanks!', 'iban')).toBe(
            'DE89370400440532013000'
        )
        expect(extractPaymentValue('DE89 3704 0044 0532 0130 00 thanks', 'iban')).toBe('DE89370400440532013000')
    })

    it('extracts a routing number by exact 9-digit group', () => {
        expect(extractPaymentValue('routing 021000021 acct 123456789012', 'routingNumber')).toBe('021000021')
    })

    it('extracts a US account number', () => {
        expect(extractPaymentValue('account no 123456789012', 'usAccount')).toBe('123456789012')
    })

    it('extracts a UK sort code with or without separators', () => {
        expect(extractPaymentValue('sort code 20-90-90', 'ukSortCode')).toBe('209090')
        expect(extractPaymentValue('sort 20 90 90', 'ukSortCode')).toBe('209090')
        expect(extractPaymentValue('12-34-56 12345678', 'ukSortCode')).toBe('123456')
        expect(extractPaymentValue('Account 12345678\nSort code 123456', 'ukSortCode')).toBe('123456')
        expect(extractPaymentValue('Sort code 12 34-56', 'ukSortCode')).toBe('123456')
    })

    it.each([
        'Sort code 12 34-56 Reference 654321',
        'Reference 654321 Sort code 12-34-56',
        'Sort code 12 34 56 78 Reference 654321',
        'Sort code 12.34.56 Reference 654321',
        'Sort code 12/34/56 Reference 654321',
        'Sort code 12\u201334\u201356 Reference 654321',
        'Sort code 12\u201134\u201156 Reference 654321',
        'Sort code 12\u00a034\u00a056 Reference 654321',
    ])('leaves the text alone when another number could be the sort code: %s', (text) => {
        expect(extractPaymentValue(text, 'ukSortCode')).toBeNull()
    })

    it.each([
        '12345678',
        '12 34 56 78',
        '12-34-56-78',
        '123456 78',
        '12 345678',
        '07 12 34 56 78',
        'GB29NWBK60161331926819',
        'GB29 NWBK 6016 1331 9268 19',
    ])('cuts no sort code out of the longer number in %s', (text) => {
        expect(extractPaymentValue(text, 'ukSortCode')).toBeNull()
    })

    it('extracts the UK account number, not the sort code beside it', () => {
        expect(extractPaymentValue('Sort code 123456 Account 12345678', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('account 1234567', 'ukAccount')).toBe('1234567')
        expect(extractPaymentValue('Sort code 123456 Account 1234567', 'ukAccount')).toBe('1234567')
        expect(extractPaymentValue('12-34-56\n1234567', 'ukAccount')).toBe('1234567')
        expect(extractPaymentValue('account 123456', 'ukAccount')).toBe('123456')
        expect(extractPaymentValue('Account 123456 Sort code 20-90-90', 'ukAccount')).toBe('123456')
        expect(extractPaymentValue('Sort code: 209090\nAccount: 123456', 'ukAccount')).toBe('123456')
        expect(extractPaymentValue('Sort code\n209090\nAccount number\n12345678', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('Sort code 209090 12345678', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('Account 12345678 IBAN GB29NWBK60161331926819', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('Jane Doe\n40-12-34 12345678', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('Jane Doe\n040004\n12345678', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('401234 12345678', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('Account no. 123456\nSort code 20-90-90', 'ukAccount')).toBe('123456')
        expect(extractPaymentValue('Acc. No. 1234567', 'ukAccount')).toBe('1234567')
        expect(extractPaymentValue('Account number: 12345678\nAmount £1,250.00', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('Due 22/12/2026\nAccount number: 12345678', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('Account number: 12345678\nReference: 654321', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue('Número de cuenta: 1234567', 'ukAccount')).toBe('1234567')
        expect(extractPaymentValue('My account number is 12345678', 'ukAccount')).toBe('12345678')
        expect(extractPaymentValue(' 12345678 ', 'ukAccount')).toBe('12345678')
    })

    it.each([
        'Account 1234567 Ref 20261222',
        'Account 123456 Ref 20261222',
        'Account 123456 Sort code 20-90-90 Ref 20261222',
        'Sort code 209090 Account 123456 Ref 20261222',
        'Sort code 12 34 56 78 Reference 654321',
        'Sort code 12-34-56 Account 1234567 Ref 98765432',
        'Account 1234 5678 Ref 654321',
        'Account 123456 Ref 654321',
        'Sort code 12 34 56',
        'Sort code: 12-34-56\nAccount: ****5678\nReference: 654321',
        'Sort code 08-00-00 Account 1234567890 Ref 654321',
        'Account number\nSort code\n123456\n401234',
        'Sort code 12-34-56\nReference 20261222',
        'GB29NWBK60161331926819\nReference number: 20261222',
        'GB29NWBK60161331926819\nRef. No. 20261222',
        'GB29NWBK60161331926819\nReference: INV-20261222',
        'GB29NWBK60161331926819\nCustomer number 20261222',
        '22/12/26 20261222 CARD PAYMENT',
        '10:30:45\n654321',
        'Tel 07700 900123\n20261222',
        'Order 401234\n20261222',
        'Amount 100000 20261222',
        'IBAN GB29 NWBK 6016 1331 9268 19\n20261222',
        'Account number 12345678\nCustomer account number 87654321',
        'Sort code\nAccount number\n401234\n****5678',
        '401234\n****5678',
        '080000\n1234567890',
        'Jane Doe 654321',
    ])('leaves the text alone when no single unbroken number can be the account: %s', (text) => {
        expect(extractPaymentValue(text, 'ukAccount')).toBeNull()
    })

    it('extracts a CLABE by exact 18-digit group', () => {
        expect(extractPaymentValue('CLABE 032180000118359719 BBVA', 'clabe')).toBe('032180000118359719')
    })

    it('extracts a PIX email/uuid/phone from text', () => {
        expect(extractPaymentValue('pix: pagamento@exemplo.com.br', 'pixKey')).toBe('pagamento@exemplo.com.br')
        expect(extractPaymentValue('key 123e4567-e89b-12d3-a456-426614174000 here', 'pixKey')).toBe(
            '123e4567-e89b-12d3-a456-426614174000'
        )
        expect(extractPaymentValue('phone +55 11 99999 9999', 'pixKey')).toBe('+5511999999999')
    })

    it('returns null when nothing valid is present', () => {
        expect(extractPaymentValue('just some random words', 'iban')).toBeNull()
        expect(extractPaymentValue('no digits here', 'routingNumber')).toBeNull()
    })
})

/**
 * A pasted EMV payload must survive intact or not at all. The substring search
 * finds the key/txid/amount digits INSIDE the payload, so an uppercase payload —
 * which isPixEmvcoQr used to reject — came back as a bare UUID, silently
 * dropping the amount and merchant the copia-e-cola code encodes.
 */
describe('pix copia-e-cola payloads are all-or-nothing', () => {
    const UPPER =
        '00020126580014BR.GOV.BCB.PIX0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D'

    it('returns an uppercase payload whole, not the UUID inside it', () => {
        expect(extractPaymentValue(UPPER, 'pixKey')).toBe(UPPER)
    })

    it('returns null for an unusable payload rather than a fragment of it', () => {
        // recurring (PIX Automático) is a real payload we must refuse outright
        const recurring = UPPER.replace('0136123e4567-e12b-12d1-a456-426655440000', '0136BR.GOV.BCB.PIX/rec/abc123')
        expect(extractPaymentValue(recurring, 'pixKey')).toBeNull()
    })
})
