import { parseDepositAccounts } from '../deposit-accounts-response'

const ACCOUNT = {
    id: 'acc-1',
    railId: 'bridge.sepa_eu',
    country: 'PT',
    currency: 'EUR',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: 'anyone' },
    instructions: { accountHolderName: 'Alice', iban: 'PT50000201231234567890154', paymentRails: ['sepa'] },
}
const CLAIMABLE = {
    railId: 'bridge.ach_us',
    country: 'US',
    currency: 'USD',
    method: 'ach',
    matching: { sender: 'own-name-only' },
}
const UNAVAILABLE = { railId: 'manteca.ar', country: 'AR', currency: 'ARS', method: 'cvu', reason: 'not-offered' }
const BODY = {
    depositAccounts: [ACCOUNT],
    claimable: [CLAIMABLE],
    unavailable: [UNAVAILABLE],
    accountLimit: 3,
    accountsHeld: 1,
}

describe('parseDepositAccounts (Release 171 chaos test)', () => {
    it('accepts a deposit account list', () => {
        expect(parseDepositAccounts(BODY)).toEqual({ ok: true, value: BODY })
    })

    it('accepts an API before claimable, unavailable and the account cap, and a provisioning account', () => {
        const body = { depositAccounts: [{ ...ACCOUNT, status: 'provisioning', instructions: undefined }] }
        expect(parseDepositAccounts(body)).toEqual({ ok: true, value: body })
    })

    it.each([
        ['an empty object', {}, '/depositAccounts'],
        ['null', null, ''],
        ['an array', [ACCOUNT], ''],
        ['accounts that are not a list', { ...BODY, depositAccounts: {} }, '/depositAccounts'],
        [
            'an account with a numeric rail',
            { ...BODY, depositAccounts: [{ ...ACCOUNT, railId: 12345 }] },
            '/depositAccounts/0/railId',
        ],
        [
            'an account without matching',
            { ...BODY, depositAccounts: [{ ...ACCOUNT, matching: undefined }] },
            '/depositAccounts/0/matching',
        ],
        [
            'instructions without payment rails',
            { ...BODY, depositAccounts: [{ ...ACCOUNT, instructions: { accountHolderName: 'Alice' } }] },
            '/depositAccounts/0/instructions/paymentRails',
        ],
        ['claimable that is not a list', { ...BODY, claimable: {} }, '/claimable'],
        [
            'a claimable corridor with a numeric currency',
            { ...BODY, claimable: [{ ...CLAIMABLE, currency: 1 }] },
            '/claimable/0/currency',
        ],
        ['unavailable that is not a list', { ...BODY, unavailable: {} }, '/unavailable'],
        [
            'an unavailable corridor without a reason',
            { ...BODY, unavailable: [{ railId: 'manteca.ar' }] },
            '/unavailable/0/reason',
        ],
    ])('rejects %s at %j', (_, body, pointer) => {
        expect(parseDepositAccounts(body)).toEqual({ ok: false, pointer })
    })
})
