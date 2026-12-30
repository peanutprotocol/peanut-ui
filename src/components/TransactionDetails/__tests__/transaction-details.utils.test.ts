/**
 * Receipt account-row helpers — pinned after the 2026-07-23 Tron QA finding:
 * the account-details row runs the destination through `formatIban`, which
 * treats any string starting with two letters as an IBAN (uppercase + chunk
 * by 4). Every Tron address starts with 'T…' and base58 is case-SENSITIVE,
 * so both the copied value AND (for addresses whose 3rd char is a digit) the
 * displayed value came out corrupted.
 *
 * CRITICAL: these tests feed the REAL wire `type` values the BE serializes
 * for a CRYPTO_WITHDRAW — `'address'` (history `mapGenericIntent`, sender
 * viewer), `'evm-address'`, `'peanut-wallet'` — NOT the Prisma `AccountType`
 * enum (`WALLET_EXTERNAL`), which never reaches the FE. Each case below fails
 * on the pre-fix code (where `'address'` fell through to `formatIban`).
 */
import {
    getAccountCopyValue,
    bankAccountLabelKey,
    receiptAccountIdentifier,
    receiptHeadlineAmount,
    isSameReceiptMinute,
    receiptStatusDate,
    senderNoteText,
    requestedInCurrency,
} from '../transaction-details.utils'
import { isCryptoAddressType, maskAccountIdentifier } from '@/utils/account-mask.utils'

// 3rd char is a LETTER (G) — dodges the /^[a-zA-Z]{2}\d/ display heuristic.
const TRON_ADDR = 'THGYiMEYtM5nedRKyC3PyowedCMemBh4GJ'
// 3rd char is a DIGIT (9) — MATCHES the display heuristic; corrupted on
// display too by the pre-fix plain-branch formatIban.
const TRON_ADDR_DIGIT = 'TN9RRaXkCFtTXRso2GdTZxSxxwufzxLQPP'
const SOLANA_ADDR = '6PqX5bvjQqoGYLre1MExbw8H3Y6WEr7rjhKDCQU9iM6b'

describe('isCryptoAddressType — keyed to the real wire vocabulary', () => {
    test.each(['address', 'evm-address', 'peanut-wallet', 'Address', 'EVM-ADDRESS'])('%s → true', (t) => {
        expect(isCryptoAddressType(t)).toBe(true)
    })
    test.each(['iban', 'BANK_IBAN', 'us', 'clabe', 'pix', 'merchant', '', null, undefined])('%s → false', (t) => {
        expect(isCryptoAddressType(t)).toBe(false)
    })
})

describe('getAccountCopyValue — copy path', () => {
    test("Tron destination (wire type 'address') copies VERBATIM", () => {
        expect(getAccountCopyValue(TRON_ADDR, 'address')).toBe(TRON_ADDR)
    })

    test("Solana destination (wire type 'address') copies VERBATIM", () => {
        expect(getAccountCopyValue(SOLANA_ADDR, 'address')).toBe(SOLANA_ADDR)
    })

    test("EVM destination (wire type 'evm-address') copies VERBATIM", () => {
        const evm = '0xCfB0eA7Ba06EffC1534f232736c31F69aD03F91b'
        expect(getAccountCopyValue(evm, 'evm-address')).toBe(evm)
    })

    test('a Pix key copies VERBATIM: an email key read as an IBAN would come out upper case', () => {
        expect(getAccountCopyValue('ana.souza@example.com', 'pix')).toBe('ana.souza@example.com')
        expect(getAccountCopyValue('+5511987654321', 'BANK_PIX')).toBe('+5511987654321')
    })

    test('IBAN rail keeps the formatted copy shape (uppercased, chunked by 4)', () => {
        expect(getAccountCopyValue('de89370400440532013000', 'iban')).toBe('DE89 3704 0044 0532 0130 00')
    })

    test('US account number (digits) passes through untouched', () => {
        expect(getAccountCopyValue('123456789', 'us')).toBe('123456789')
    })
})

describe('maskAccountIdentifier — display path', () => {
    // Shortened (start...end), never IBAN-chunked — the full 34/44-char
    // address is one unbreakable token that overflows the receipt card on
    // mobile (Crisp session_779df6b2, TASK-20889). Copy stays verbatim —
    // see the getAccountCopyValue suite above.
    test("Tron address with a digit 3rd char (wire type 'address') displays shortened, not IBAN-chunked", () => {
        expect(maskAccountIdentifier(TRON_ADDR_DIGIT, 'address')).toBe('TN9RRa...zxLQPP')
    })

    test("Solana address (wire type 'address') displays shortened", () => {
        expect(maskAccountIdentifier(SOLANA_ADDR, 'address')).toBe('6PqX5b...U9iM6b')
    })

    test("EVM address (wire type 'evm-address') displays shortened", () => {
        expect(maskAccountIdentifier('0xCfB0eA7Ba06EffC1534f232736c31F69aD03F91b', 'evm-address')).toBe(
            '0xCfB0...03F91b'
        )
    })

    test('IBAN rail still masks to last-4 groups (no regression)', () => {
        expect(maskAccountIdentifier('DE89370400440532013000', 'IBAN')).toBe('**** 3000')
    })
})

describe('bankAccountLabelKey', () => {
    test("crypto destinations (wire type 'address') map to the 'address' key, not 'accountNumber'", () => {
        expect(bankAccountLabelKey('address')).toBe('address')
        expect(bankAccountLabelKey('evm-address')).toBe('address')
    })
    test('bank rails map to their scheme key', () => {
        expect(bankAccountLabelKey('BANK_IBAN')).toBe('iban')
        expect(bankAccountLabelKey('BANK_CLABE')).toBe('clabe')
        expect(bankAccountLabelKey('us')).toBe('accountNumber')
    })
    test("a Pix payout's account is the Pix key it paid", () => {
        expect(bankAccountLabelKey('pix')).toBe('pixKey')
        expect(bankAccountLabelKey('BANK_PIX')).toBe('pixKey')
    })
    // TASK-23266: a Mercado Pago alias read "Account number". The Argentine
    // types carry a CBU, a CVU or an alias and do not say which.
    test('an Argentine destination is an account, not an account number', () => {
        expect(bankAccountLabelKey('BANK_CBU')).toBe('account')
        expect(bankAccountLabelKey('BANK_CVU')).toBe('account')
        expect(bankAccountLabelKey('BANK_ACH')).toBe('accountNumber')
    })
})

describe('receiptStatusDate', () => {
    const base = {
        date: '2026-08-01T10:00:00.000Z',
        createdAt: '2026-08-01T10:00:00.000Z',
        completedAt: '2026-08-02T12:00:00.000Z',
        claimedAt: '2026-08-03T09:00:00.000Z',
        cancelledDate: '2026-08-04T15:00:00.000Z',
    }
    const at = (tx: Parameters<typeof receiptStatusDate>[0]) => {
        const result = receiptStatusDate(tx)
        return result && { kind: result.kind, date: result.date.toISOString() }
    }

    it('a claimed receipt names the claim once, not the claim and the completion', () => {
        expect(at({ ...base, status: 'completed' })).toEqual({ kind: 'claimed', date: base.claimedAt })
        expect(at({ ...base, status: 'completed', claimedAt: undefined })).toEqual({
            kind: 'completed',
            date: base.completedAt,
        })
    })

    it('a returned deposit dates from the return the bank stated, else from the entry', () => {
        const returnedAt = '2026-08-05T08:00:00.000Z'
        expect(at({ ...base, status: 'refunded', extraDataForDrawer: { returnedAt } })?.date).toBe(returnedAt)
        expect(at({ ...base, status: 'refunded' })?.date).toBe(base.date)
    })

    it('cancelled and closed receipts date from the cancellation', () => {
        expect(at({ ...base, status: 'cancelled' })).toEqual({ kind: 'cancelled', date: base.cancelledDate })
        expect(at({ ...base, status: 'closed' })).toEqual({ kind: 'closed', date: base.cancelledDate })
    })

    it('refunded receipts date from the refund (the display date)', () => {
        expect(at({ ...base, status: 'refunded' })).toEqual({ kind: 'refunded', date: base.date })
    })

    it('pending receipts date from creation', () => {
        expect(at({ ...base, status: 'pending' })).toEqual({ kind: 'created', date: base.createdAt })
    })

    it('yields nothing for an unreadable date rather than an Invalid Date', () => {
        expect(receiptStatusDate({ status: 'pending', date: 'not-a-date', createdAt: 'not-a-date' })).toBeUndefined()
    })
})

describe('isSameReceiptMinute', () => {
    it('reads two events inside one printed minute as the same value', () => {
        expect(isSameReceiptMinute(new Date('2026-08-01T10:00:05.000Z'), new Date('2026-08-01T10:00:55.000Z'))).toBe(
            true
        )
    })

    it('tells apart events a minute apart', () => {
        expect(isSameReceiptMinute(new Date('2026-08-01T10:00:55.000Z'), new Date('2026-08-01T10:01:05.000Z'))).toBe(
            false
        )
    })
})

/**
 * SEPA remittance fields carry a "/ROC/" tag, and a payer who typed nothing
 * arrives as "/ROC/NOT PROVIDED". The Sender's note row printed that as if a
 * person had written it.
 */
describe('senderNoteText', () => {
    it.each([
        ['/ROC/NOT PROVIDED'],
        ['/roc/not provided'],
        ['/ROC/'],
        ['NOTPROVIDED'],
        ['NOT PROVIDED'],
        [''],
        ['   '],
        [null],
        [undefined],
    ])('treats %p as no note', (raw) => {
        expect(senderNoteText(raw)).toBeUndefined()
    })

    it('keeps what the payer wrote, without the SEPA tag', () => {
        expect(senderNoteText('/ROC/INVOICE 4471')).toBe('INVOICE 4471')
        expect(senderNoteText('  Rent March ')).toBe('Rent March')
    })

    it('reads the remittance text after "//" in a structured SEPA reference', () => {
        expect(senderNoteText('/ROC/NOT PROVIDED//testtttt')).toBe('testtttt')
        expect(senderNoteText('/ROC/INV 4471//March rent')).toBe('INV 4471 · March rent')
        expect(senderNoteText('/ROC/NOT PROVIDED//')).toBeUndefined()
        expect(senderNoteText('/ROC/NOT PROVIDED//https://example.com/invoice')).toBe('https://example.com/invoice')
    })
})

/**
 * The receipt screen and the PDF used to answer "how much" differently: a
 * $100 pot that collected $40 printed $100.00 on one and $40.00 on the other,
 * and the PDF dropped the sign so a refund read like a spend.
 */
describe('receiptHeadlineAmount', () => {
    it('leads a request pot with what it collected, not with its goal', () => {
        const headline = receiptHeadlineAmount({ isRequestPotLink: true, totalAmountCollected: 40 }, 100, '+')

        expect(headline).toEqual({ amount: 40, currency: 'USD', sign: '', isCollectedTotal: true })
    })

    it('leads a goal-less pot with its collected total', () => {
        const headline = receiptHeadlineAmount({ isRequestPotLink: true, totalAmountCollected: 47.25 }, 0, '')

        expect(headline.amount).toBe(47.25)
    })

    it('keeps the direction sign on everything that is not a pot', () => {
        expect(receiptHeadlineAmount({}, 12.5, '-')).toEqual({
            amount: 12.5,
            currency: 'USD',
            sign: '-',
            isCollectedTotal: false,
        })
        expect(receiptHeadlineAmount({}, 12.5, '+').sign).toBe('+')
    })

    it('reads an unusable amount as zero rather than printing NaN', () => {
        expect(receiptHeadlineAmount({ isRequestPotLink: true, totalAmountCollected: null }, 0, '').amount).toBe(0)
        expect(receiptHeadlineAmount({}, Number.NaN, '-').amount).toBe(0)
    })

    // TASK-25651: a Pix payout leads with the reais, as a Brazilian bank's receipt does
    const pix = (kind: 'OFFRAMP' | 'QR_PAY' | 'ONRAMP', amount = '503.00', code = 'BRL') =>
        ({
            currency: { amount, code },
            extraDataForDrawer: { isPix: true, kind },
        }) as Parameters<typeof receiptHeadlineAmount>[0]

    it.each(['OFFRAMP', 'QR_PAY'] as const)('leads a Pix %s with its reais, signed', (kind) => {
        expect(receiptHeadlineAmount(pix(kind), 92.5, '-')).toEqual({
            amount: 503,
            currency: 'BRL',
            sign: '-',
            isCollectedTotal: false,
        })
    })

    it('keeps dollars on a Pix deposit, a payout with no reais yet, and any other currency', () => {
        expect(receiptHeadlineAmount(pix('ONRAMP'), 92.5, '+').currency).toBe('USD')
        expect(receiptHeadlineAmount(pix('OFFRAMP', ''), 92.5, '-')).toEqual(
            expect.objectContaining({ amount: 92.5, currency: 'USD' })
        )
        expect(receiptHeadlineAmount(pix('QR_PAY', '15000', 'ARS'), 12.4, '-').currency).toBe('USD')
        expect(
            receiptHeadlineAmount(
                { currency: { amount: '503', code: 'BRL' }, extraDataForDrawer: undefined },
                92.5,
                '-'
            ).currency
        ).toBe('USD')
    })
})

describe('receiptAccountIdentifier', () => {
    it.each([
        ['11144477735', 'BANK_PIX', '***.444.777-**'],
        ['***.444.777-**', 'BANK_PIX', '***.444.777-**'],
        ['+5511987654321', 'pix', '11 98765-4321'],
        // a random key prints whole: a receipt used to cut it at 32 characters; list rows keep their cut
        ['123e4567-e89b-12d3-a456-426614174000', 'BANK_PIX', '123e4567-e89b-12d3-a456-426614174000'],
        ['maria@silva.com.br', 'BANK_PIX', 'maria@silva.com.br'],
        ['DE89370400440532013000', 'IBAN', '**** 3000'],
        ['12345678901234', 'BANK_GB', '**** 1234'],
        ['987654321098', 'BANK_CO', '**** 1098'],
    ])('prints %s (%s) as %s', (identifier, type, shown) => {
        expect(receiptAccountIdentifier(identifier, type)).toBe(shown)
    })
})

// TASK-23856: the requester saw only dollars on a request asked in euros
describe('requestedInCurrency', () => {
    const pot = (requestedAmount?: string, requestCurrency?: string) => ({
        isRequestPotLink: true,
        extraDataForDrawer: { requestedAmount, requestCurrency },
    })

    it('formats the asked amount in its own currency', () => {
        expect(requestedInCurrency(pot('88', 'EUR'))).toBe('€88')
        expect(requestedInCurrency(pot('800', 'brl'))).toBe('R$800')
    })

    it('says nothing for a dollar request, a missing amount, or a row that is not a request', () => {
        expect(requestedInCurrency(pot('99.16', 'USD'))).toBeUndefined()
        expect(requestedInCurrency(pot(undefined, 'EUR'))).toBeUndefined()
        expect(requestedInCurrency(pot())).toBeUndefined()
        expect(requestedInCurrency({ ...pot('88', 'EUR'), isRequestPotLink: false })).toBeUndefined()
    })
})
