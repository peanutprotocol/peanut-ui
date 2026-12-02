import type { GateState } from '@/utils/capability-gate'
import { buildBankRows, type UnlockRow } from '@/utils/unlock-payments.utils'
import { isWaitView } from '../depositGate'
import { closedBankRow, closedOpenRow, corridorMatchesSearch, otherWaysRows, virtualAccountRows } from '../hubRows'
import { corridorRecord, DEPOSIT_RAIL_ORDER, emptyCorridorRecord } from '../rails'
import type { ClaimableCorridor, DepositAccountView, DepositCorridor, UnavailableCorridor } from '../types'

const READY: GateState = { kind: 'ready' }
const gatesAll = (gate: GateState = READY) => corridorRecord(() => gate)

const held = (corridor: DepositCorridor, status: DepositAccountView['status'] = 'active'): DepositAccountView => ({
    id: `acct-${corridor}`,
    railId: `bridge.${corridor.toLowerCase()}`,
    country: 'DE',
    currency: 'EUR',
    status,
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: 'anyone' },
})

const input = (over: {
    corridors?: DepositCorridor[]
    accounts?: Partial<Record<DepositCorridor, DepositAccountView>>
    claimable?: Partial<Record<DepositCorridor, ClaimableCorridor>>
    unavailable?: Partial<Record<DepositCorridor, UnavailableCorridor>>
    gates?: Record<DepositCorridor, GateState>
}) => ({
    corridors: over.corridors ?? DEPOSIT_RAIL_ORDER,
    accounts: { ...emptyCorridorRecord<DepositAccountView>(), ...over.accounts },
    claimable: { ...emptyCorridorRecord<ClaimableCorridor>(), ...over.claimable },
    unavailable: { ...emptyCorridorRecord<UnavailableCorridor>(), ...over.unavailable },
    gates: over.gates ?? gatesAll(),
})

const notOffered = (corridor: DepositCorridor): UnavailableCorridor => ({
    railId: `bridge.${corridor.toLowerCase()}`,
    method: corridor,
    country: 'CO',
    currency: 'COP',
    reason: 'not-offered',
})

/** a withheld corridor with the cause the backend names (TASK-23054) */
const withheldFor = (
    corridor: DepositCorridor,
    cause: UnavailableCorridor['cause'],
    reason: UnavailableCorridor['reason'] = 'not-offered'
): UnavailableCorridor => ({ ...notOffered(corridor), reason, cause })

/**
 * QA 2026-09-24 (QA-03/04/15): "Accounts" lists only accounts the user
 * holds. The rest sit under "Open new account".
 */
/** these tests read what a tap does; the pill's word is `statusWord`'s, tested beside it */
const NO_WORDS = { brl: null, ars: null, usd: null, mxn: null, sepa: null }

describe('virtualAccountRows', () => {
    it('keeps a Bridge postal block openable from Accounts', () => {
        const gates = gatesAll()
        gates.ACH_US = {
            kind: 'blocked-rejection',
            userMessage: null,
            reason: { code: 'invalid_bank_postal_code', userMessage: '' },
        }
        const { open } = virtualAccountRows(input({ corridors: ['ACH_US'], gates }), true)
        expect(open.find((row) => row.corridor === 'ACH_US')?.openable).toBe(true)
    })

    it('lists held accounts apart from the ones the user could open, one-off transfers in neither', () => {
        const { held: heldRows, open } = virtualAccountRows(
            input({ accounts: { SEPA_EU: held('SEPA_EU'), SPEI_MX: held('SPEI_MX', 'revoked') } }),
            true
        )

        expect(heldRows).toEqual(['SEPA_EU', 'SPEI_MX'])
        expect(open.map((row) => row.corridor)).toEqual(['FASTER_PAYMENTS_GB', 'ACH_US', 'BANK_TRANSFER_CO'])
    })

    it('offers nothing to open while the rollout flag is off, and keeps the held accounts readable', () => {
        const { held: heldRows, open } = virtualAccountRows(input({ accounts: { SEPA_EU: held('SEPA_EU') } }), false)

        expect(heldRows).toEqual(['SEPA_EU'])
        expect(open).toEqual([])
    })

    // Hugo, 2026-09-25: "the other virtual account options should still show"
    it('lists every account the user does not hold; one the backend gave no verdict on is unchecked', () => {
        const gates = corridorRecord<GateState>((corridor) =>
            corridor === 'BANK_TRANSFER_CO' ? { kind: 'needs-enrollment' } : READY
        )
        // only SEPA_EU has a verdict; ACH_US is a ready rail with none, and
        // BANK_TRANSFER_CO a review corridor with no rail and none (chip, ui#3479)
        const { open } = virtualAccountRows(input({ corridors: ['SEPA_EU'], gates }), true)

        expect(open.map((row) => [row.corridor, row.openable, row.unchecked])).toEqual([
            ['SEPA_EU', true, false],
            ['FASTER_PAYMENTS_GB', false, true],
            ['ACH_US', false, true],
            ['SPEI_MX', false, true],
            ['BANK_TRANSFER_CO', false, true],
        ])
    })

    // "always have grey items at bottom" (Hugo)
    it('sorts a row that can only explain itself last, catalogue order kept inside each group', () => {
        const { open } = virtualAccountRows(
            input({ unavailable: { FASTER_PAYMENTS_GB: notOffered('FASTER_PAYMENTS_GB') } }),
            true
        )

        expect(open.map((row) => [row.corridor, row.openable])).toEqual([
            ['SEPA_EU', true],
            ['ACH_US', true],
            ['SPEI_MX', true],
            ['BANK_TRANSFER_CO', true],
            ['FASTER_PAYMENTS_GB', false],
        ])
    })

    // Release 171 review round 2: Add money's bank row opens this list, so the residence's own account leads it
    it("leads with the residence's own account, and only where it opens", () => {
        const lead = (homeCorridor: DepositCorridor, over: Parameters<typeof input>[0] = {}) =>
            virtualAccountRows(input(over), true, false, homeCorridor).open.map((row) => row.corridor)

        expect(lead('SPEI_MX')).toEqual(['SPEI_MX', 'SEPA_EU', 'FASTER_PAYMENTS_GB', 'ACH_US', 'BANK_TRANSFER_CO'])
        // COP paused: the API answers not-open, and the row stays with the ones that only explain themselves
        const copPaused = { unavailable: { BANK_TRANSFER_CO: notOffered('BANK_TRANSFER_CO') } }
        expect(lead('BANK_TRANSFER_CO', copPaused)).toEqual([
            'SEPA_EU',
            'FASTER_PAYMENTS_GB',
            'ACH_US',
            'SPEI_MX',
            'BANK_TRANSFER_CO',
        ])
    })

    /*
     * Kush's COP row on staging (2026-09-24): a stale REJECTED Bre-B rail made
     * the gate read `blocked-rejection`, so the row could not be opened. It is
     * closed, and the tap explains why.
     */
    it('closes a row whose gate only a person can lift, with no backend reason', () => {
        const gates = { ...gatesAll(), BANK_TRANSFER_CO: { kind: 'blocked-rejection', userMessage: null } as GateState }
        const { open } = virtualAccountRows(input({ gates }), true)

        expect(open.find((row) => row.corridor === 'BANK_TRANSFER_CO')?.openable).toBe(false)
    })

    /*
     * TASK-24909: while Bridge reviews the customer, the backend lists the
     * corridor in neither list and the gate only waits. The row read "We cannot
     * open COP accounts for you. Support can check why." Its tap now opens the
     * wait drawer, which says there is nothing to do.
     */
    const inReview: GateState = { kind: 'pending', reason: { code: 'requirements_in_review', userMessage: '' } }
    it.each([
        [
            'waiting-on-provider, with no answer from the backend',
            { kind: 'waiting-on-provider', userMessage: null },
            {},
        ],
        ['pending, with no answer from the backend', { kind: 'pending' }, {}],
        [
            'a supplement in review on an offered corridor',
            inReview,
            {
                BANK_TRANSFER_CO: {
                    railId: 'bridge.bank_transfer_co',
                    method: 'BANK_TRANSFER_CO',
                    country: 'CO',
                    currency: 'COP',
                    matching: { sender: 'unknown' },
                },
            },
        ],
    ] as [string, GateState, Partial<Record<DepositCorridor, ClaimableCorridor>>][])(
        'opens a corridor whose gate is %s to the wait drawer',
        (_case, gate, claimable) => {
            const gates = { ...gatesAll(), BANK_TRANSFER_CO: gate }
            const { open } = virtualAccountRows(input({ gates, claimable }), true)
            const row = open.find((r) => r.corridor === 'BANK_TRANSFER_CO')!

            expect(row.openable).toBe(true)
            expect(isWaitView(row.view)).toBe(true)
        }
    )

    it('keeps a gate that offers nothing to wait for closed', () => {
        const gates = { ...gatesAll(), BANK_TRANSFER_CO: { kind: 'needs-enrollment' } as GateState }
        const { open } = virtualAccountRows(input({ gates }), true)
        const row = open.find((r) => r.corridor === 'BANK_TRANSFER_CO')!

        expect(isWaitView(row.view)).toBe(false)
        expect(row.openable).toBe(false)
    })

    it('keeps rows open where the tap leads to verification, a provider review or the account limit', () => {
        const gates = { ...gatesAll(), SEPA_EU: { kind: 'needs-identity' } as GateState }
        const offered = (corridor: DepositCorridor, blockedBy: ClaimableCorridor['blockedBy']): ClaimableCorridor => ({
            railId: `bridge.${corridor.toLowerCase()}`,
            method: corridor,
            country: 'CO',
            currency: 'COP',
            matching: { sender: 'unknown' },
            blockedBy,
        })
        const { open } = virtualAccountRows(
            input({
                gates,
                claimable: {
                    SPEI_MX: offered('SPEI_MX', 'account-limit'),
                    BANK_TRANSFER_CO: offered('BANK_TRANSFER_CO', 'endorsement-required'),
                },
            }),
            true
        )

        expect(open.every((row) => row.openable)).toBe(true)
    })
})

describe('closedOpenRow', () => {
    const rowOf = (corridors: DepositCorridor[], gate: GateState) =>
        virtualAccountRows(input({ corridors, gates: corridorRecord<GateState>(() => gate) }), true).open.find(
            (row) => row.corridor === 'FASTER_PAYMENTS_GB'
        )!

    it('names the limit first: at the limit nothing opens', () => {
        expect(closedOpenRow(rowOf([], READY), { reachedLimit: 2, hasResidence: true })).toEqual({
            kind: 'account-limit',
            limit: 2,
        })
    })

    // chip, ui#3479: a missing verdict is unknown, never openable and never a residence refusal
    it.each([
        ['a ready rail with no verdict', READY],
        ['a review corridor with no rail and no verdict', { kind: 'needs-enrollment' } as GateState],
    ])('reads %s as unchecked', (_case, gate) => {
        const row = rowOf([], gate)
        expect(row.openable).toBe(false)
        expect(closedOpenRow(row, { hasResidence: true })).toEqual({
            kind: 'unchecked',
            corridor: 'FASTER_PAYMENTS_GB',
        })
    })

    // the API's `not-offered` is "their region, or not open yet"; the residence is what the user can change
    it("reads the backend's not-offered as where the user lives, or asks where that is", () => {
        const unavailable = notOffered('FASTER_PAYMENTS_GB')
        const { open } = virtualAccountRows(input({ unavailable: { FASTER_PAYMENTS_GB: unavailable } }), true)
        const row = open.find((r) => r.corridor === 'FASTER_PAYMENTS_GB')!
        expect(closedOpenRow(row, { unavailable, hasResidence: true })).toEqual({
            kind: 'not-offered-here',
            corridor: 'FASTER_PAYMENTS_GB',
        })
        expect(closedOpenRow(row, { unavailable, hasResidence: false })).toEqual({
            kind: 'residence-missing',
            corridor: 'FASTER_PAYMENTS_GB',
        })
    })

    // TASK-25643: a pause that is this user's alone carries its reason to the drawer; an ops pause has none
    it('passes on why a paused corridor is paused', () => {
        const paused: UnavailableCorridor = { ...notOffered('FASTER_PAYMENTS_GB'), cause: 'paused' }
        const row = rowOf([], READY)
        expect(
            closedOpenRow(row, { unavailable: { ...paused, pauseReason: 'information-request' }, hasResidence: true })
        ).toStrictEqual({ kind: 'paused', corridor: 'FASTER_PAYMENTS_GB', pauseReason: 'information-request' })
        expect(closedOpenRow(row, { unavailable: paused, hasResidence: true })).toEqual({
            kind: 'paused',
            corridor: 'FASTER_PAYMENTS_GB',
        })
    })
})

// C11 / C12: `not-offered` covered four facts, and every one of them read as
// "not available where you live, or not yet", or asked for a residence.
describe('a withheld corridor with its cause', () => {
    const rowFor = (unavailable: UnavailableCorridor) =>
        virtualAccountRows(input({ unavailable: { SEPA_EU: unavailable } }), true).open.find(
            (row) => row.corridor === 'SEPA_EU'
        )!

    // setup-pending: 30 Nov (ACH_US), an account still being set up after verification read "not offered here"
    it.each(['review-action', 'review-pending', 'setup-pending', 'address-in-review', 'not_started'] as const)(
        'opens the claim step, whose gate drawer names the step or the wait, for %s',
        (cause) => {
            expect(rowFor(withheldFor('SEPA_EU', cause)).openable).toBe(true)
        }
    )

    it('keeps a closed review openable: its reason is support, which the claim step words', () => {
        expect(rowFor(withheldFor('SEPA_EU', 'review-closed', 'support-required')).openable).toBe(true)
    })

    it('names a restricted residence, never "or not yet", with or without a residence on file', () => {
        const unavailable = withheldFor('SEPA_EU', 'residence-restricted')
        const row = rowFor(unavailable)
        expect(row.openable).toBe(false)
        for (const hasResidence of [true, false]) {
            expect(closedOpenRow(row, { unavailable, hasResidence })).toEqual({
                kind: 'residence-restricted',
                corridor: 'SEPA_EU',
            })
        }
    })

    it('says a corridor is not open yet, and never asks for a residence that cannot change it', () => {
        const unavailable = withheldFor('SEPA_EU', 'not-open')
        const row = rowFor(unavailable)
        expect(row.openable).toBe(false)
        expect(closedOpenRow(row, { unavailable, hasResidence: false })).toEqual({
            kind: 'not-open',
            corridor: 'SEPA_EU',
        })
    })

    it('still puts the limit first', () => {
        const unavailable = withheldFor('SEPA_EU', 'residence-restricted')
        expect(closedOpenRow(rowFor(unavailable), { unavailable, reachedLimit: 2, hasResidence: true })).toEqual({
            kind: 'account-limit',
            limit: 2,
        })
    })
})

describe('otherWaysRows', () => {
    const rows = buildBankRows({
        bankChips: { brl: 'active', ars: 'notAvailable', usd: 'active', mxn: 'unlock', sepa: 'active' },
        bankWords: NO_WORDS,
        closedBecause: { ars: 'residence' },
        residenceIso2: 'PT',
        isEuropeResidence: true,
    })

    it('drops the bank row an active virtual account covers, and sorts rows the user cannot use last', () => {
        // PT: BRL keeps its active rail, ARS is residence-gated
        expect(otherWaysRows(rows, new Set(['EUR'])).map((row) => [row.labelKey, row.chip])).toEqual([
            ['brl', 'active'],
            ['usd', 'active'],
            ['mxn', 'unlock'],
            ['ars', 'notAvailable'],
        ])
    })

    // C16: "EUR — Verify ID" under the accounts and "EUR — Processing" under
    // the other ways, on one screen.
    it('lists a currency once: a bank row it cannot use yet goes where the account row answers for it', () => {
        const pending = buildBankRows({
            bankChips: { brl: 'active', ars: 'notAvailable', usd: 'processing', mxn: 'attention', sepa: 'processing' },
            bankWords: NO_WORDS,
            closedBecause: { ars: 'residence' },
            residenceIso2: 'PT',
            isEuropeResidence: true,
        })
        const answered = new Set<DepositCorridor>(['SEPA_EU', 'ACH_US', 'SPEI_MX'])

        const currencies = otherWaysRows(pending, new Set(), answered).map((row) => row.currency)

        for (const currency of ['EUR', 'USD', 'MXN']) expect(currencies).not.toContain(currency)
        // one-off Manteca transfers are not accounts, so they stay
        expect(currencies).toEqual(expect.arrayContaining(['BRL', 'ARS']))
    })

    it('keeps a usable bank row beside an account row: a transfer to oneself needs no account slot', () => {
        const answered = new Set<DepositCorridor>(['SEPA_EU', 'ACH_US', 'SPEI_MX'])

        const kept = otherWaysRows(rows, new Set(), answered).map((row) => [row.labelKey, row.chip])

        expect(kept).toEqual(
            expect.arrayContaining([
                ['sepa', 'active'],
                ['usd', 'active'],
            ])
        )
        // the MXN rail is not usable yet, and the account row says where it stands
        expect(kept.map(([key]) => key)).not.toContain('mxn')
    })

    // TASK-25643: a usable top-up rides the paused rail too, so the account row's Paused answers for it
    it('drops the bank row of a paused corridor, usable or not', () => {
        const answered = new Set<DepositCorridor>(['SEPA_EU', 'ACH_US'])
        const paused = new Set<DepositCorridor>(['SEPA_EU', 'ACH_US'])

        const kept = otherWaysRows(rows, new Set(), answered, paused).map((row) => row.labelKey)

        expect(kept).not.toContain('sepa')
        expect(kept).not.toContain('usd')
        expect(kept).toContain('brl')
    })

    it('keeps the bank row of a corridor the backend gave no answer on: it may be the only fix', () => {
        expect(otherWaysRows(rows, new Set()).map((row) => row.labelKey)).toContain('mxn')
    })
})

describe('a refused identity', () => {
    const identityRefused: GateState = {
        kind: 'blocked-rejection',
        userMessage: null,
        reason: { code: 'identity_rejected', userMessage: '' },
        byIdentity: true,
    }

    it('closes every account to open on the identity, not on the corridor', () => {
        const { open } = virtualAccountRows(input({ gates: gatesAll(identityRefused) }), true)

        expect(open.every((row) => row.identityRefused && !row.openable)).toBe(true)
        expect(closedOpenRow(open[0], { hasResidence: true, gate: identityRefused })).toEqual({
            kind: 'identity-rejected',
            reason: identityRefused.reason,
        })
    })

    it('leaves a residence refusal and a provider refusal to the corridor', () => {
        const gates = {
            ...gatesAll(identityRefused),
            SEPA_EU: { kind: 'blocked-rejection', userMessage: null } as GateState,
            ACH_US: {
                kind: 'blocked-rejection',
                userMessage: null,
                reason: { code: 'identity_region_restricted', userMessage: '' },
                byIdentity: true,
            } as GateState,
        }
        const { open } = virtualAccountRows(
            input({ gates, unavailable: { SPEI_MX: withheldFor('SPEI_MX', 'residence-restricted') } }),
            true,
            true
        )
        const refused = (corridor: DepositCorridor) => open.find((row) => row.corridor === corridor)?.identityRefused

        expect(refused('SEPA_EU')).toBe(false)
        expect(refused('ACH_US')).toBe(false)
        expect(refused('SPEI_MX')).toBe(false)
        expect(refused('FASTER_PAYMENTS_GB')).toBe(true)
    })

    it('reads a final rejection over a verification the user cannot pass', () => {
        const { open } = virtualAccountRows(input({ gates: gatesAll({ kind: 'needs-identity' }) }), true, true)
        expect(open.every((row) => row.identityRefused)).toBe(true)
    })

    // mono#339 4a: the API refused every corridor on the residence a final rejection ended
    it('takes the backend at its word when it names the identity', () => {
        const unavailable = corridorRecord((corridor) => withheldFor(corridor, 'identity-rejected', 'support-required'))
        const { open } = virtualAccountRows(input({ unavailable }), true)

        expect(open.every((row) => row.identityRefused && !row.openable)).toBe(true)
        expect(closedOpenRow(open[0], { hasResidence: true, unavailable: unavailable[open[0].corridor] })).toEqual({
            kind: 'identity-rejected',
        })
    })

    it('sends a bank row the identity holds to the same drawer, and leaves a residence refusal alone', () => {
        const [brl] = buildBankRows({
            bankChips: { brl: 'attention', ars: 'notAvailable', usd: 'unlock', mxn: 'unlock', sepa: 'unlock' },
            bankWords: NO_WORDS,
            closedBecause: { ars: 'residence' },
            residenceIso2: 'BR',
            isEuropeResidence: false,
        })
        expect(closedBankRow(brl, false, { failed: false, gate: identityRefused })).toEqual({
            kind: 'identity-rejected',
            reason: identityRefused.reason,
        })
        expect(closedBankRow(brl, false, { failed: true })).toEqual({ kind: 'identity-rejected' })
        expect(
            closedBankRow({ ...brl, chip: 'notAvailable', unavailableBecause: 'residence' }, false, { failed: true })
        ).toEqual({ kind: 'residence', corridor: 'PIX_BR' })
        expect(closedBankRow({ ...brl, chip: 'active' }, false, { failed: true })).toBeNull()
    })

    // the BRL row's Pix route refused for its own reason: the drawer that says it as the Pix pages do
    it('sends a BRL row its Pix route refuses to the route drawer', () => {
        const [brl] = buildBankRows({
            bankChips: { brl: 'notAvailable', ars: 'unlock', usd: 'unlock', mxn: 'unlock', sepa: 'unlock' },
            bankWords: NO_WORDS,
            closedBecause: { brl: 'pix-route' },
            residenceIso2: 'BR',
            isEuropeResidence: false,
        })
        expect(closedBankRow(brl, false)).toEqual({ kind: 'pix-route' })
    })
})

describe('closedBankRow', () => {
    const row = (over: Partial<UnlockRow>): UnlockRow => ({
        id: 'ars-bank',
        labelKey: 'ars',
        concept: 'bank',
        chip: 'unlock',
        word: 'not_set_up',
        corridor: 'BANK_TRANSFER_AR',
        regionPath: 'latam',
        ...over,
    })

    it('names the residence the Argentine and Brazilian rows need', () => {
        expect(closedBankRow(row({ chip: 'notAvailable', unavailableBecause: 'residence' }), false)).toEqual({
            kind: 'residence',
            corridor: 'BANK_TRANSFER_AR',
        })
    })

    // TASK-24969: a provider's refusal read as the residence line, whatever the cause
    it('keeps a provider refusal apart from the country rule, with its reason', () => {
        expect(
            closedBankRow(
                row({ chip: 'notAvailable', unavailableBecause: 'refused', refusalReason: 'blocklist_check_failed' }),
                false
            )
        ).toEqual({ kind: 'refused', reason: 'blocklist_check_failed' })
    })

    it('names the country rule where bank transfers are closed for every rail', () => {
        expect(closedBankRow(row({ chip: 'notAvailable', unavailableBecause: 'restricted-country' }), false)).toEqual({
            kind: 'restricted-country',
        })
    })

    it('explains a verification outage on a row that needs verification, and leaves a working row alone', () => {
        expect(closedBankRow(row({}), true)).toEqual({ kind: 'verification-down' })
        expect(closedBankRow(row({ chip: 'active' }), true)).toBeNull()
        expect(closedBankRow(row({}), false)).toBeNull()
    })
})

/** QA-07: the search filters the rows above the countries too. */
describe('corridorMatchesSearch', () => {
    it.each([
        ['eur', 'SEPA_EU'],
        ['euro', 'SEPA_EU'],
        ['germany', 'SEPA_EU'],
        ['sepa', 'SEPA_EU'],
        ['pix', 'PIX_BR'],
        ['brazil', 'PIX_BR'],
        ['mexi', 'SPEI_MX'],
    ] as const)('"%s" finds %s', (term, corridor) => {
        const railName = { SEPA_EU: 'SEPA', PIX_BR: 'Pix', SPEI_MX: 'SPEI' }[corridor]
        expect(corridorMatchesSearch(corridor, term, 'en', railName)).toBe(true)
    })

    it('finds a country by its name in the reader language', () => {
        expect(corridorMatchesSearch('SEPA_EU', 'alemanha', 'pt-BR', 'SEPA')).toBe(true)
    })

    it('leaves out a row the term does not name, and keeps every row for an empty term', () => {
        expect(corridorMatchesSearch('ACH_US', 'brazil', 'en', 'ACH or wire')).toBe(false)
        expect(corridorMatchesSearch('ACH_US', '  ', 'en', 'ACH or wire')).toBe(true)
    })
})
