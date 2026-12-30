import { DEPOSIT_RAILS } from '../rails'
import { canShare, resolveScreen } from '../resolveScreen'
import type { ClaimableCorridor, DepositAccount } from '../types'
import { CLAIMABLE_EUR } from '../__fixtures__/railPolicy'
import type { GateState } from '@/utils/capability-gate'

const READY: GateState = { kind: 'ready' }
const BLOCKED: GateState = { kind: 'needs-identity' }

const account = (over: Partial<DepositAccount> = {}): DepositAccount => ({
    id: 'acc_1',
    railId: 'bridge.sepa_eu',
    country: 'EU',
    currency: 'EUR',
    isPrimary: true,
    status: 'active',
    matching: { nameOnAccount: 'user', sender: 'anyone' },
    instructions: { accountHolderName: 'Ana Pérez', paymentRails: ['sepa'] },
    ...over,
})

const eur = DEPOSIT_RAILS.SEPA_EU
const ars = DEPOSIT_RAILS.BANK_TRANSFER_AR

/**
 * The URL is a user input. These are the ways a hand-edited or stale link
 * could otherwise put somebody on a screen that promises the wrong thing.
 */
describe('resolveScreen', () => {
    it('sends a share link for own-name-only details back to the details', () => {
        const own = account({
            railId: 'manteca.bank_transfer_ar',
            matching: { nameOnAccount: 'provider', sender: 'own-name-only' },
        })
        expect(canShare(own, READY)).toBe(false)
    })

    it('shares a corridor whose sender policy is unproved', () => {
        // Bridge names a restriction where it has one. Silence about EUR is not
        // a restriction, and withholding the share screen over it would hide a
        // working feature — the copy carries the uncertainty instead.
        const unproved = account({ matching: { ...account().matching, sender: 'unknown' } })
        expect(canShare(unproved, READY)).toBe(true)
    })

    it('will not share an account that is not active yet', () => {
        expect(canShare(account({ status: 'provisioning' }), READY)).toBe(false)
    })

    it('does not offer to claim an account the user already holds', () => {
        expect(resolveScreen('claim', eur, account(), READY)).toBe('details')
    })

    it('does not offer to claim while the gate is not ready', () => {
        expect(resolveScreen('claim', eur, undefined, BLOCKED)).toBe('list')
    })

    it('does not offer to claim a corridor that cannot be held', () => {
        expect(resolveScreen('claim', ars, undefined, READY)).toBe('list')
    })

    it('sends details with no account to the claim step', () => {
        expect(resolveScreen('details', eur, undefined, READY)).toBe('claim')
    })

    // A corridor nobody can hold has no account, no claim and no screen of its
    // own — the row on the list points straight at its top-up flow, which
    // states its own verification rule. A link naming one lands on the list.
    it('sends a corridor that cannot be held back to the list', () => {
        expect(resolveScreen('details', ars, undefined, READY)).toBe('list')
    })

    it('keeps a revoked account on its details, where the reason is', () => {
        expect(resolveScreen('details', eur, account({ status: 'revoked' }), READY)).toBe('details')
    })

    it('passes a legitimate share through', () => {
        expect(canShare(account(), READY)).toBe(true)
    })
})

/**
 * The footer and the resolver have to give the same answer. They did not: the
 * footer asked the sender policy alone, so a retiring account, one without
 * details, or one whose gate had since closed offered a Share button the
 * resolver refused.
 */
/**
 * A revoked corridor has no claim route. The provider's create call is
 * idempotent per customer and currency, so claiming again returns the same
 * dead account rather than a replacement — an "open new details" button would
 * loop into the same failure. The screen offers support instead.
 */
describe('resolveScreen on a revoked corridor', () => {
    const revoked = account({ status: 'revoked' })

    it('never reaches the claim step, whatever the gate says', () => {
        expect(resolveScreen('claim', eur, revoked, READY)).toBe('details')
        expect(resolveScreen('claim', eur, revoked, BLOCKED)).toBe('details')
    })

    it('serves the revoked details, which explain why money sent there comes back', () => {
        expect(resolveScreen('details', eur, revoked, READY)).toBe('details')
    })

    it('does not offer to share details that no longer receive', () => {
        expect(canShare(revoked, READY)).toBe(false)
    })
})

describe('canShare', () => {
    it('only allows active, usable details with a ready gate', () => {
        const cases = [
            account(),
            account({ status: 'retiring' }),
            account({ status: 'provisioning' }),
            account({ instructions: undefined }),
            account({ matching: { nameOnAccount: 'user', sender: 'own-name-only' } }),
        ]
        for (const gate of [READY, BLOCKED]) {
            for (const [index, candidate] of cases.entries()) {
                expect(canShare(candidate, gate)).toBe(gate === READY && index === 0)
            }
        }
    })
})

describe('the payment step', () => {
    const extra: ClaimableCorridor = { ...CLAIMABLE_EUR, blockedBy: 'account-limit', extra: true }
    const renewal = { priceUsd: 10, months: 6 }
    const until = '2027-06-30T00:00:00.000Z'

    it('takes the place of the claim step where the account costs money', () => {
        expect(resolveScreen('claim', eur, undefined, READY, extra)).toBe('pay')
        expect(resolveScreen('details', eur, undefined, READY, extra)).toBe('pay')
        expect(resolveScreen('list', eur, undefined, READY, extra)).toBe('list')
        // with a free swap beside it the claim step offers both
        const swap = { ...extra, swapFrom: { id: 'usd', currency: 'USD' } }
        expect(resolveScreen('claim', eur, undefined, READY, swap)).toBe('claim')
        expect(resolveScreen('pay', eur, undefined, READY, swap)).toBe('pay')
    })

    it('shows the switch-on wait while the provider is still working even with an offer', () => {
        const paused = { since: until, reason: 'unpaid' as const, switchingOn: true as const }
        expect(resolveScreen('pay', eur, undefined, READY, { ...extra, paused })).toBe('claim')
    })

    it('is not there for a free account, nor for one that needs no renewal', () => {
        expect(resolveScreen('pay', eur, undefined, READY, CLAIMABLE_EUR)).toBe('claim')
        expect(resolveScreen('pay', eur, account(), READY)).toBe('details')
        expect(resolveScreen('pay', eur, account({ paid: { until } }), READY)).toBe('details')
        expect(resolveScreen('pay', eur, account({ paid: { until, renewal } }), READY)).toBe('pay')
        expect(resolveScreen('pay', eur, undefined, BLOCKED, extra)).toBe('list')
    })

    it('stays for a payment that goes on, whatever is on offer', () => {
        const payment = {
            method: 'SEPA_EU',
            currency: 'EUR',
            status: 'confirming' as const,
            amountUsd: 10,
            chargeId: 'charge',
        }
        expect(resolveScreen('pay', eur, undefined, BLOCKED, undefined, payment)).toBe('pay')
    })
})
