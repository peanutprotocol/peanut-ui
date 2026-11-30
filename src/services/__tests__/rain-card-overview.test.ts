import { parseRainCardOverview } from '../rain-card-overview'

const CARD = {
    id: 'card-1',
    rainCardId: 'rain-1',
    last4: '4242',
    expiryMonth: 12,
    expiryYear: 2029,
    status: 'ACTIVE',
    network: 'VISA',
    issuedAt: '2026-11-01T00:00:00.000Z',
    hasWithdrawApproval: true,
    hasStoredWithdrawApproval: true,
}

const OVERVIEW = {
    status: { hasApplication: true, railStatus: 'ENABLED', applicationStatus: 'approved' },
    balance: { creditLimit: 100, spendingPower: 80, pendingCharges: 5, postedCharges: 15, balanceDue: 0 },
    balanceUnavailable: false,
    cardState: 'active',
    cards: [CARD],
}

describe('parseRainCardOverview (Release 171 chaos test)', () => {
    it('accepts a card holder', () => {
        expect(parseRainCardOverview(OVERVIEW)).toEqual({ ok: true, value: OVERVIEW })
    })

    it('accepts a user with no application, no balance and an API before the optional fields', () => {
        const body = { status: { hasApplication: false }, balance: null, cards: [] }
        expect(parseRainCardOverview(body)).toEqual({ ok: true, value: body })
    })

    it('accepts a null rail status and a balance with only the spending power', () => {
        const body = {
            status: { hasApplication: true, railStatus: null, applicationStatus: null },
            balance: { spendingPower: 2500 },
            cards: [],
        }
        expect(parseRainCardOverview(body)).toEqual({ ok: true, value: body })
    })

    it.each([
        ['an empty object', {}, '/status'],
        ['null', null, ''],
        ['an array', [OVERVIEW], ''],
        ['a body without cards', { ...OVERVIEW, cards: undefined }, '/cards'],
        ['cards that are not an array', { ...OVERVIEW, cards: {} }, '/cards'],
        ['a card with a numeric id', { ...OVERVIEW, cards: [{ ...CARD, id: 12345 }] }, '/cards/0/id'],
        ['a card with a text expiry', { ...OVERVIEW, cards: [{ ...CARD, expiryYear: 'abc' }] }, '/cards/0/expiryYear'],
        ['a card that is not an object', { ...OVERVIEW, cards: ['card-1'] }, '/cards/0'],
        ['a body without status', { ...OVERVIEW, status: undefined }, '/status'],
        ['a text hasApplication', { ...OVERVIEW, status: { hasApplication: 'yes' } }, '/status/hasApplication'],
        [
            'a numeric rail status',
            { ...OVERVIEW, status: { hasApplication: true, railStatus: 12345 } },
            '/status/railStatus',
        ],
        [
            'a balance with a text figure',
            { ...OVERVIEW, balance: { ...OVERVIEW.balance, spendingPower: 'abc' } },
            '/balance/spendingPower',
        ],
        ['a body without balance', { ...OVERVIEW, balance: undefined }, '/balance'],
        ['a numeric card state', { ...OVERVIEW, cardState: 12345 }, '/cardState'],
        ['a text balanceUnavailable', { ...OVERVIEW, balanceUnavailable: 'yes' }, '/balanceUnavailable'],
    ])('rejects %s at %j', (_, body, pointer) => {
        expect(parseRainCardOverview(body)).toEqual({ ok: false, pointer })
    })
})
