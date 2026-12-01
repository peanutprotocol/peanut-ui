import { parseDepositAccounts } from '../deposit-accounts-response'

const ACCOUNT = {
    id: 'acc-1',
    railId: 'bridge.sepa_eu',
    country: 'PT',
    currency: 'EUR',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: 'anyone' },
    rules: {
        ownAccount: { allowed: true, max: { amount: '1000000', currency: 'MXN' } },
        thirdPartyBusiness: 'unlimited',
        thirdPartyIndividual: { policy: 'capped', volumeLimit: { amount: '15000', currency: 'MXN' } },
        min: { amount: '50', currency: 'MXN' },
    },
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
        const body = {
            depositAccounts: [{ ...ACCOUNT, status: 'provisioning', instructions: undefined, rules: undefined }],
        }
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
        // Chip on #4375: `rules: {}` crashed the account screens on `rules.ownAccount.allowed`
        [
            'an account with empty rules',
            { ...BODY, depositAccounts: [{ ...ACCOUNT, rules: {} }] },
            '/depositAccounts/0/rules/ownAccount',
        ],
        [
            'a claimable corridor with empty rules',
            { ...BODY, claimable: [{ ...CLAIMABLE, rules: {} }] },
            '/claimable/0/rules/ownAccount',
        ],
        [
            'a rule amount that is a number',
            {
                ...BODY,
                depositAccounts: [{ ...ACCOUNT, rules: { ...ACCOUNT.rules, min: { amount: 50, currency: 'MXN' } } }],
            },
            '/depositAccounts/0/rules/min/amount',
        ],
        [
            'a matching without a sender',
            { ...BODY, depositAccounts: [{ ...ACCOUNT, matching: {} }] },
            '/depositAccounts/0/matching/sender',
        ],
        ['claimable that is not a list', { ...BODY, claimable: {} }, '/claimable'],
        [
            'a claimable corridor with a numeric currency',
            { ...BODY, claimable: [{ ...CLAIMABLE, currency: 1 }] },
            '/claimable/0/currency',
        ],
        [
            'an account with a non-string instructions.accountHolderName',
            {
                ...BODY,
                depositAccounts: [{ ...ACCOUNT, instructions: { accountHolderName: 42, paymentRails: ['sepa'] } }],
            },
            '/depositAccounts/0/instructions/accountHolderName',
        ],
        [
            'a claimable corridor with non-array requirements.issues',
            { ...BODY, claimable: [{ ...CLAIMABLE, requirements: { issues: 'rejected' } }] },
            '/claimable/0/requirements/issues',
        ],
        [
            'a claimable corridor with a non-string requirements.issues entry',
            { ...BODY, claimable: [{ ...CLAIMABLE, requirements: { issues: [123] } }] },
            '/claimable/0/requirements/issues/0',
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
