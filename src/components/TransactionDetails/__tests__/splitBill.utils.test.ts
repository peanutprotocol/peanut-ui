// Locks the "Split this bill" deep link — the merchant fallback + URL-encoding
// (the latter was a CodeRabbit finding: "Tigers & Lions" must not break the query) —
// and the share math the request screen runs on it (TASK-25900).
import {
    billToCents,
    buildSplitBillRequestUrl,
    centsToAmountText,
    MAX_SPLIT_PEOPLE,
    splitPeopleOptions,
    splitRequestCents,
    splitShareCents,
} from '../splitBill.utils'

describe('buildSplitBillRequestUrl', () => {
    test('carries the bill, two people and the merchant', () => {
        expect(buildSplitBillRequestUrl(15, 'Cafe Tortoni')).toBe('/request?bill=15&people=2&merchant=Cafe%20Tortoni')
    })

    test('URL-encodes reserved characters in the merchant name', () => {
        expect(buildSplitBillRequestUrl(20, 'Tigers & Lions')).toBe(
            '/request?bill=20&people=2&merchant=Tigers%20%26%20Lions'
        )
    })

    test('omits the merchant param for the "Card payment" fallback', () => {
        expect(buildSplitBillRequestUrl(12.5, 'Card payment')).toBe('/request?bill=12.5&people=2')
    })

    test('omits the merchant param when there is no merchant name', () => {
        expect(buildSplitBillRequestUrl(8)).toBe('/request?bill=8&people=2')
        expect(buildSplitBillRequestUrl(8, null)).toBe('/request?bill=8&people=2')
        expect(buildSplitBillRequestUrl(8, '')).toBe('/request?bill=8&people=2')
    })

    test('omits the "Merchant" fallback', () => {
        expect(buildSplitBillRequestUrl(8, 'Merchant')).toBe('/request?bill=8&people=2')
    })

    // a url reaches analytics and request logs; a cut form is the first 25 characters
    test.each([
        '11144477735',
        '111.444.777-35',
        '***.444.777-**',
        '12345678000195',
        '12.345.678/0001-95',
        '+5511999999999',
        '5511999999999',
        '11 99999-9999',
        '(11) 99999-9999',
        'someone@example.com',
        'SOMEONE@EXAMPLE.COM',
        'a.long.address@example.com'.slice(0, 25),
        'a.very.long.address.of.someone@example.com'.slice(0, 25),
        '123e4567-e89b-42d3-a456-426614174000',
        '123e4567-e89b-42d3-a456-426614174000'.slice(0, 25),
    ])('omits a merchant that is a payment key: %s', (key) => {
        expect(buildSplitBillRequestUrl(8, key)).toBe('/request?bill=8&people=2')
    })

    test.each(['7-Eleven', 'Store 24', '1882', 'Bar @ Home', 'Corner Cafe And Restaurant Ltd'])(
        'keeps a merchant that only resembles one: %s',
        (name) => {
            expect(buildSplitBillRequestUrl(8, name)).toBe(
                `/request?bill=8&people=2&merchant=${encodeURIComponent(name)}`
            )
        }
    )

    test('writes an all-caps merchant as the receipt does', () => {
        expect(buildSplitBillRequestUrl(8, 'CORNER CAFE')).toBe('/request?bill=8&people=2&merchant=Corner%20Cafe')
    })

    test('strips a leading minus so the bill is never negative', () => {
        expect(buildSplitBillRequestUrl(-15, 'Cafe Tortoni')).toBe('/request?bill=15&people=2&merchant=Cafe%20Tortoni')
        expect(buildSplitBillRequestUrl('-12.5')).toBe('/request?bill=12.5&people=2')
        expect(buildSplitBillRequestUrl(-20n)).toBe('/request?bill=20&people=2')
    })
})

describe('billToCents', () => {
    test.each([
        ['30', 3000],
        ['12.5', 1250],
        ['12.34', 1234],
        ['0.01', 1],
        ['.5', 50],
        ['7.', 700],
    ])('reads %s as %i cents', (bill, cents) => {
        expect(billToCents(bill)).toBe(cents)
    })

    test('rounds a finer amount half-up to the cent', () => {
        expect(billToCents('12.345')).toBe(1235)
        expect(billToCents('12.344999')).toBe(1234)
        expect(billToCents('0.005')).toBe(1)
    })

    test.each([null, '', '.', '0', '0.00', '0.004', '-5', 'abc', '1e3', '1,5', '9'.repeat(30)])(
        'refuses %p',
        (bill) => {
            expect(billToCents(bill)).toBeNull()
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
        [3000, MAX_SPLIT_PEOPLE, 300, 2700],
    ])('%i cents between %i people: share %i, request %i', (bill, people, share, request) => {
        expect(splitShareCents(bill, people)).toBe(share)
        expect(splitRequestCents(bill, people)).toBe(request)
    })

    // rounding down means the friends never pay more than the bill between them
    test('the request never covers more than the friends’ part of the bill', () => {
        for (let bill = 1; bill <= 500; bill++) {
            for (let people = 2; people <= MAX_SPLIT_PEOPLE; people++) {
                const request = splitRequestCents(bill, people)
                expect(request).toBeLessThanOrEqual((bill * (people - 1)) / people)
                expect(bill - request).toBeGreaterThanOrEqual(splitShareCents(bill, people))
            }
        }
    })

    test('offers 2 up to the most people', () => {
        expect(splitPeopleOptions(3000)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10])
    })

    // a tiny bill: a share would round to 0, so those counts are not offered
    test('never offers a count whose share rounds to 0', () => {
        expect(splitPeopleOptions(5)).toEqual([2, 3, 4, 5])
        expect(splitPeopleOptions(2)).toEqual([2])
        expect(splitPeopleOptions(1)).toEqual([])
        for (const people of splitPeopleOptions(5)) expect(splitShareCents(5, people)).toBeGreaterThan(0)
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
