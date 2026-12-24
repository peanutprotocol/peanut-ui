// Locks the "Split this bill" deep link — the merchant fallback + URL-encoding
// (the latter was a CodeRabbit finding: "Tigers & Lions" must not break the query) —
// and the share math the request screen runs on it (TASK-25900).
import {
    amountToCents,
    buildSplitBillRequestUrl,
    centsToAmountText,
    splitPayeeOutsideUrl,
    splitRequestCents,
    splitShareCents,
    splitStops,
} from '../splitBill.utils'

describe('buildSplitBillRequestUrl', () => {
    const card = (amount: number | bigint | string, payeeName?: string | null) =>
        buildSplitBillRequestUrl({ kind: 'CARD_SPEND_CLEAR', amount, payeeName })

    test.each(['CARD_SPEND_AUTH', 'CARD_SPEND_CLEAR'])('a %s names its merchant', (kind) => {
        expect(buildSplitBillRequestUrl({ kind, amount: 15, payeeName: 'Cafe Tortoni' })).toBe(
            '/request?bill=15&merchant=Cafe%20Tortoni'
        )
    })

    // the name of a QR payee can be a person's, and a url reaches analytics
    test.each(['QR_PAY', 'OFFRAMP', undefined])('a payment of kind %s names nobody', (kind) => {
        expect(buildSplitBillRequestUrl({ kind, amount: 15, payeeName: 'Jane Doe' })).toBe('/request?bill=15')
    })

    test('URL-encodes reserved characters in the merchant name', () => {
        expect(card(20, 'Tigers & Lions')).toBe('/request?bill=20&merchant=Tigers%20%26%20Lions')
    })

    test.each(['Card payment', '', ' ', null, undefined])('omits the merchant when its name is %p', (name) => {
        expect(card(12.5, name)).toBe('/request?bill=12.5')
    })

    test('strips a leading minus so the bill is never negative', () => {
        expect(card(-15)).toBe('/request?bill=15')
        expect(card('-12.5')).toBe('/request?bill=12.5')
        expect(card(-20n)).toBe('/request?bill=20')
    })
})

describe('splitPayeeOutsideUrl', () => {
    const qr = (payeeName?: string | null) => splitPayeeOutsideUrl({ kind: 'QR_PAY', amount: 8, payeeName })

    test('names the payee of a QR payment, written as the receipt does', () => {
        expect(qr('Jane Doe')).toBe('Jane Doe')
        expect(qr(' PADARIA CENTRAL ')).toBe('Padaria Central')
    })

    test('a card spend needs none: its link names the merchant', () => {
        expect(splitPayeeOutsideUrl({ kind: 'CARD_SPEND_CLEAR', amount: 8, payeeName: 'Corner Cafe' })).toBeNull()
    })

    test.each(['Merchant', '', ' ', null, undefined])('has no name for %p', (name) => {
        expect(qr(name)).toBeNull()
    })

    // a cut form is the first 25 characters
    test.each([
        '11144477735',
        '111.444.777-35',
        '***.444.777-**',
        '12345678000195',
        '12.345.678/0001-95',
        '+5511999999999',
        '11 99999-9999',
        '(11) 99999-9999',
        'someone@example.com',
        'SOMEONE@EXAMPLE.COM',
        'a.very.long.address.of.someone@example.com'.slice(0, 25),
        '123e4567-e89b-42d3-a456-426614174000',
        '123e4567-e89b-42d3-a456-426614174000'.slice(0, 25),
        // a tax id or a phone beside a name
        'MARIA DA SILVA 11144477735',
        'JOAO SOUZA 111.444.777-35',
        'ANA LIMA - 11144477735',
        '12.345.678 ANA LIMA',
        'JOAO SOUZA ***.444.777-**',
        'XXX.444.777-XX',
        'Pix +5511999999999',
        'tel:+5511999999999',
        'cvu 0000003100012345678901',
        'juan.perez.mp',
    ])('never uses a payment key as the name: %s', (key) => {
        expect(qr(key)).toBeNull()
    })

    test.each(['7-Eleven', 'Store 24', '1882', 'Bar @ Home', 'Dr. Ahorro', 'Mercado 1º de Mayo 1234', 'Max Xavier'])(
        'keeps a name that only resembles a key: %s',
        (name) => {
            expect(qr(name)).toBe(name)
        }
    )
})

describe('amountToCents', () => {
    test.each([
        ['30', 3000],
        ['12.5', 1250],
        ['12.34', 1234],
        ['0.01', 1],
        ['.5', 50],
        ['7.', 700],
    ])('reads %s as %i cents', (bill, cents) => {
        expect(amountToCents(bill)).toBe(cents)
    })

    test('rounds a finer amount half-up to the cent', () => {
        expect(amountToCents('12.345')).toBe(1235)
        expect(amountToCents('12.344999')).toBe(1234)
        expect(amountToCents('0.005')).toBe(1)
    })

    test.each([null, '', '.', '0', '0.00', '0.004', '-5', 'abc', '1e3', '1,5', '9'.repeat(30)])(
        'refuses %p',
        (bill) => {
            expect(amountToCents(bill)).toBeNull()
        }
    )
})

describe('the split', () => {
    test('two people: the request is exactly half the bill', () => {
        expect(splitShareCents(3000, 2)).toBe(1500)
        expect(splitRequestCents(3000, 2)).toBe(1500)
        expect(splitRequestCents(1251, 2)).toBe(625)
    })

    test.each([
        // [bill cents, people, share cents, request cents]
        [3000, 3, 1000, 2000],
        [3000, 4, 750, 2250],
        [1000, 3, 333, 666],
        [1000, 6, 166, 830],
        [3000, 5, 600, 2400],
    ])('%i cents between %i people: share %i, request %i', (bill, people, share, request) => {
        expect(splitShareCents(bill, people)).toBe(share)
        expect(splitRequestCents(bill, people)).toBe(request)
    })

    // rounding down means the friends never pay more than the bill between them
    test('the request never covers more than the friends’ part of the bill', () => {
        for (let bill = 1; bill <= 500; bill++) {
            for (let people = 2; people <= 5; people++) {
                const request = splitRequestCents(bill, people)
                expect(request).toBeLessThanOrEqual((bill * (people - 1)) / people)
                expect(bill - request).toBeGreaterThanOrEqual(splitShareCents(bill, people))
            }
        }
    })

    test('has a stop for 2 to 5 people', () => {
        expect(splitStops(3000)).toEqual([
            { people: 2, requestCents: 1500 },
            { people: 3, requestCents: 2000 },
            { people: 4, requestCents: 2250 },
            { people: 5, requestCents: 2400 },
        ])
    })

    // a share of 0, or a larger group asking for no more, has no position of its own
    test.each([
        [1, []],
        [2, [[2, 1]]],
        [
            3,
            [
                [2, 1],
                [3, 2],
            ],
        ],
        [
            5,
            [
                [2, 2],
                [4, 3],
                [5, 4],
            ],
        ],
        [
            14,
            [
                [2, 7],
                [3, 8],
                [4, 9],
            ],
        ],
    ])('a bill of %i cents keeps only stops that ask for more', (bill, stops) => {
        expect(splitStops(bill).map((stop) => [stop.people, stop.requestCents])).toEqual(stops)
    })
})

describe('centsToAmountText', () => {
    test.each([
        [1500, '15'],
        [1550, '15.50'],
        [1505, '15.05'],
        [5, '0.05'],
        [0, '0'],
    ])('writes %i cents as %s', (cents, text) => {
        expect(centsToAmountText(cents)).toBe(text)
    })
})
