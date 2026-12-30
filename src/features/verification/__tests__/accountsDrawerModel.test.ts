import type { DepositAccountView, DepositCorridor } from '@/features/deposit-accounts/types'
import type { CapabilityRoute, FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import {
    accountsDrawerButtons,
    accountsDrawerModel,
    refusalReasonKey,
    rowPill,
    type AccountRow,
    type AccountsDrawerInput,
} from '../accountsDrawerModel'

const e = (state: FeatureReportEntry['state'], more: Partial<FeatureReportEntry> = {}): FeatureReportEntry => ({
    state,
    ...more,
})
const NOT_HERE = e('refused', { offered: false })
const ADDRESS = e('action_required', { action: 'sumsub:address_of_residence' })

function report(
    bank: Record<string, FeatureReportEntry>,
    local: Record<string, FeatureReportEntry> = {}
): FeatureReport {
    return {
        qr: e('on'),
        bank: { ...e('on'), accounts: { USD: e('on'), EUR: e('on'), GBP: e('on'), MXN: e('on'), ...bank } },
        local: { ...e('refused'), accounts: { ARS: NOT_HERE, BRL: NOT_HERE, ...local } },
        card: e('ready'),
    }
}
const active = { status: 'active' } as DepositAccountView
const pixWithdraw = (state: CapabilityRoute['state']) =>
    ({ operation: 'withdraw', method: 'PIX_BR', provider: 'avenia', state, candidates: [] }) as CapabilityRoute

const model = (over: Partial<AccountsDrawerInput>) =>
    accountsDrawerModel({
        report: report({}),
        accounts: {},
        held: [],
        claimsEnabled: true,
        slotsHeld: 0,
        readFailed: false,
        residenceIso2s: ['DE'],
        locked: false,
        ...over,
    })
const holding = (...corridors: DepositCorridor[]) => ({
    held: corridors,
    accounts: Object.fromEntries(corridors.map((corridor) => [corridor, active])),
    slotsHeld: corridors.length,
})

// "My bank accounts" is one list (30 Nov): USD and EUR first, then the other currencies
const MAIN = ['USD', 'EUR']
const main = (m: { mine: AccountRow[] }) => m.mine.filter((row) => MAIN.includes(row.currency))
const rest = (m: { mine: AccountRow[] }) => m.mine.filter((row) => !MAIN.includes(row.currency))

describe('accountsDrawerModel (spec 5.1)', () => {
    it("says whose name every account of the list carries: the account's own answer, else the provider's usual naming", () => {
        const named = (nameOnAccount: string, status = 'active') =>
            ({ status, matching: { nameOnAccount } }) as DepositAccountView
        // nothing opened: USD, EUR, MXN and COP are in the user's name, GBP is held by the provider
        expect(model({}).holders).toEqual({ user: ['USD', 'EUR', 'MXN', 'COP'], provider: ['GBP'] })

        const m = model({
            held: ['FASTER_PAYMENTS_GB', 'ACH_US', 'SEPA_EU', 'SPEI_MX'],
            accounts: {
                ACH_US: named('user'),
                SEPA_EU: named('unknown'),
                FASTER_PAYMENTS_GB: named('provider'),
                SPEI_MX: named('provider'),
            },
            slotsHeld: 4,
            accountLimit: 4,
        })
        // EUR's name is not known, so it keeps the usual naming; the MXN account says the provider holds it,
        // and its own answer wins over the usual naming
        expect(m.holders).toEqual({ user: ['USD', 'EUR', 'COP'], provider: ['GBP', 'MXN'] })
    })

    // an opened account cannot change currency, so the limit is stated before Set up (Dec 19 China wave)
    it('states the accounts left while a row offers Set up, and nothing at the limit or with claims off', () => {
        expect(model({}).slotsLeft).toBe(2)
        expect(model({ ...holding('ACH_US') }).slotsLeft).toBe(1)
        expect(model({ ...holding('ACH_US'), accountLimit: 4 }).slotsLeft).toBe(3)
        expect(model({ ...holding('ACH_US', 'SEPA_EU'), accountLimit: 2 }).slotsLeft).toBeUndefined()
        expect(model({ claimsEnabled: false }).slotsLeft).toBeUndefined()
    })

    it('keeps stating the limit while other currencies are in review: a review holds no slot (Chip, ui#4716)', () => {
        const inReview = e('setting_up', { inReview: true })
        const m = model({ report: report({ USD: inReview, EUR: inReview }) })
        expect(m.mine.find((row) => row.currency === 'GBP')?.link).toBe('set-up')
        expect(m.slotsLeft).toBe(2)
    })

    it('states no count when the accounts could not be read, though rows still offer Set up (Chip, ui#4716)', () => {
        const m = model({ readFailed: true })
        expect(m.mine.some((row) => row.link === 'set-up')).toBe(true)
        expect(m.slotsLeft).toBeUndefined()
    })

    it('lists every bank currency under one heading, USD and EUR first', () => {
        expect(model({}).mine.map((row) => row.currency)).toEqual(['USD', 'EUR', 'GBP', 'MXN', 'COP'])
    })

    it('at a limit of one, leads to the claim step only for an account that can be swapped in', () => {
        const m = model({
            ...holding('ACH_US'),
            accountLimit: 1,
            swappable: new Set(['SEPA_EU' as const]),
        })
        const link = (currency: string) => m.mine.find((row) => row.currency === currency)?.link
        expect(link('EUR')).toBe('set-up')
        expect(m.mine.filter((row) => row.swap).map((row) => row.currency)).toEqual(['EUR'])
        expect(model({}).mine.some((row) => row.swap)).toBe(false)
        expect(link('GBP')).toBe('ask-support')
        expect(model({ accountLimit: 1 }).slotsLeft).toBeUndefined()
    })

    it('at the limit, leads to the payment where one more account costs money, with its price', () => {
        const offer = { priceUsd: 10, months: 6, left: 4 }
        const m = model({
            ...holding('ACH_US'),
            accountLimit: 1,
            extra: new Set(['SEPA_EU' as const]),
            offer,
        })
        const row = m.mine.find(({ currency }) => currency === 'EUR')!
        expect(row).toMatchObject({ link: 'set-up', price: offer })
        // "Available" beside a price would read as an account that is open
        expect(rowPill(row)).toBeNull()
        expect(m.mine.find(({ currency }) => currency === 'USD')?.price).toBeUndefined()
        expect(m.mine.find(({ currency }) => currency === 'GBP')?.link).toBe('ask-support')
    })

    it('offers to switch a paused account on, or the limit drawer where no place is free', () => {
        const paused = new Set(['SEPA_EU' as const])
        const row = (over: object) => model(over).mine.find(({ currency }) => currency === 'EUR')!
        expect(row({ paused })).toMatchObject({ word: 'paused', link: 'set-up', switchOn: true })
        const full = row({ ...holding('ACH_US'), accountLimit: 1, paused })
        expect(full).toMatchObject({ word: 'paused', link: 'ask-support' })
        expect(rowPill(full)).toBe('paused')
    })

    it('at the limit, a reopening that waits keeps its own way in: it holds its slot already', () => {
        const waiting = {
            ...holding('ACH_US'),
            slotsHeld: 2,
            accountLimit: 2,
            reopening: new Set(['SEPA_EU' as const]),
        }
        const rowOf = (currency: string, over = {}) =>
            model({ ...waiting, ...over }).mine.find((row) => row.currency === currency)!
        expect(rowOf('EUR')).toMatchObject({ word: 'available', link: 'set-up' })
        expect(rowOf('EUR').swap).toBeUndefined()
        expect(rowOf('EUR', { paused: waiting.reopening })).toMatchObject({ word: 'paused', link: 'set-up' })
        expect(rowOf('GBP').link).toBe('ask-support')
    })

    it('names the day a paid account pauses only while it can be paid again', () => {
        const until = '2027-06-30T00:00:00.000Z'
        const base = holding('SEPA_EU')
        const eur = (paid: object) =>
            model({ ...base, accounts: { SEPA_EU: { ...base.accounts.SEPA_EU!, paid } } } as never).mine.find(
                ({ currency }) => currency === 'EUR'
            )
        expect(eur({ until })?.closesAt).toBeUndefined()
        expect(eur({ until, renewal: { priceUsd: 10, months: 6 } })?.closesAt).toBe(until)
    })

    it('at the limit: USD and EUR held, the other currencies a row each, which opens the limit drawer', () => {
        const m = model({ ...holding('ACH_US', 'SEPA_EU'), accountLimit: 2 })
        expect(m.word).toBe('available')
        expect(main(m).map((row) => [row.currency, row.word, row.link])).toEqual([
            ['USD', 'available', 'details'],
            ['EUR', 'available', 'details'],
        ])
        expect(rest(m).map((row) => [row.currency, row.word, row.link])).toEqual([
            ['GBP', 'available', 'ask-support'],
            ['MXN', 'available', 'ask-support'],
            ['COP', 'not_set_up', 'ask-support'],
        ])
    })

    it('below the limit: My bank accounts lists USD held and EUR to open with Set up', () => {
        const m = model({ ...holding('ACH_US'), accountLimit: 2 })
        expect(main(m)).toEqual([
            { corridor: 'ACH_US', currency: 'USD', word: 'available', link: 'details' },
            { corridor: 'SEPA_EU', currency: 'EUR', word: 'available', link: 'set-up' },
        ])
        expect(rest(m).map((row) => [row.currency, row.word, row.link])).toEqual([
            ['GBP', 'available', 'set-up'],
            ['MXN', 'available', 'set-up'],
            ['COP', 'not_set_up', 'set-up'],
        ])
    })

    it('an approved USD with no standing account: Available with Set up, and the group reads Available', () => {
        const m = model({ report: report({ EUR: e('ready') }) })
        expect(main(m)).toEqual([
            { corridor: 'ACH_US', currency: 'USD', word: 'available', link: 'set-up' },
            { corridor: 'SEPA_EU', currency: 'EUR', word: 'not_set_up', link: 'set-up' },
        ])
        expect(m.word).toBe('available')
    })

    it('with claims off, an account to open leads to the bank hub, never to the claim step', () => {
        const m = model({ claimsEnabled: false, report: report({ EUR: e('ready') }) })
        expect(main(m).map((row) => [row.currency, row.word, row.link])).toEqual([
            ['USD', 'available', 'hub'],
            ['EUR', 'not_set_up', 'hub'],
        ])
    })

    it('a corridor the accounts list refuses keeps its word and offers no Set up; one a review holds still does', () => {
        type Withheld = NonNullable<NonNullable<AccountsDrawerInput['unavailable']>['ACH_US']>
        const withheld = (cause: string) => ({ reason: 'not-offered', cause }) as Withheld
        const m = model({
            report: report({ EUR: e('ready') }),
            unavailable: { ACH_US: withheld('residence-restricted'), SEPA_EU: withheld('review-pending') },
        })
        expect(main(m).map((row) => [row.currency, row.word, row.link])).toEqual([
            ['USD', 'available', undefined],
            ['EUR', 'not_set_up', 'set-up'],
        ])
    })

    it('at the limit, an account to open leads to the limit drawer; a held account of another currency keeps its place in the list', () => {
        const m = model({
            ...holding('SPEI_MX', 'FASTER_PAYMENTS_GB'),
            report: report({ EUR: e('ready') }),
            accountLimit: 2,
        })
        expect(main(m).map((row) => [row.currency, row.word, row.link])).toEqual([
            ['USD', 'available', 'ask-support'],
            ['EUR', 'not_set_up', 'ask-support'],
        ])
        expect(rest(m).map((row) => [row.currency, row.word, row.link])).toEqual([
            ['GBP', 'available', 'details'],
            ['MXN', 'available', 'details'],
            ['COP', 'not_set_up', 'ask-support'],
        ])
    })

    it('at the limit, an account never opened shows no pill; an open one and every row with its own reason keep theirs', () => {
        const inReview = e('setting_up', { inReview: true })
        const pills = (over: Partial<AccountsDrawerInput>) =>
            Object.fromEntries(model(over).mine.map((row) => [row.currency, rowPill(row)]))
        const atLimit = holding('ACH_US', 'SEPA_EU')
        expect(pills(atLimit)).toEqual({
            USD: 'available',
            EUR: 'available',
            GBP: null,
            MXN: null,
            COP: null,
        })
        expect(pills({ ...atLimit, report: report({ GBP: inReview, MXN: e('refused') }) })).toMatchObject({
            GBP: 'under_review',
            MXN: 'not_approved',
        })
        expect(pills({ ...atLimit, report: report({ GBP: ADDRESS }) })).toMatchObject({ GBP: 'action_needed' })
        const closed = {
            ...atLimit,
            accounts: { ACH_US: active, SEPA_EU: { status: 'revoked' } as DepositAccountView },
        }
        expect(pills(closed)).toMatchObject({ EUR: 'closed' })
        // below the limit the same account can be opened, so its pill is true
        expect(pills(holding('ACH_US'))).toMatchObject({ GBP: 'available', MXN: 'available', COP: 'not_set_up' })
    })

    it('reads a limit the API does not send as two', () => {
        expect(rest(model({ ...holding('ACH_US', 'SEPA_EU') })).every((row) => row.link === 'ask-support')).toBe(true)
    })

    it('a refusal: Not approved with no link on its row, support named once, and the other ways to add money', () => {
        const m = model({ report: report({ USD: e('refused'), EUR: e('refused'), GBP: e('ready'), MXN: e('ready') }) })
        expect(m.word).toBe('not_approved')
        expect(main(m).map((row) => [row.word, row.link])).toEqual([
            ['not_approved', undefined],
            ['not_approved', undefined],
        ])
        expect(m.supportCase).toEqual({
            lines: [{ kind: 'refused', currencies: ['USD', 'EUR'] }],
            about: 'USD account not approved, EUR account not approved',
        })
        expect(m.otherWays).toBe(true)
    })

    it('a request: Action needed with the proof of address, or another step', () => {
        const m = model({
            report: report({
                USD: ADDRESS,
                EUR: e('action_required', { action: 'bridge-hosted:eur' }),
                GBP: e('ready'),
                MXN: e('ready'),
            }),
        })
        expect(m.word).toBe('action_needed')
        expect(main(m).map((row) => [row.word, row.link, row.addressStep])).toEqual([
            ['action_needed', 'step', true],
            ['action_needed', 'step', false],
        ])
        expect(m.otherWays).toBe(false)
    })

    it('the Bridge postal code: Action needed with its own step, and no other ways to add money', () => {
        const postal = e('refused', { reason: 'invalid_bank_postal_code', action: 'contact-support' })
        const m = model({ report: report({ USD: postal, EUR: postal, GBP: postal, MXN: postal }) })
        expect(m.word).toBe('action_needed')
        expect(main(m).find((row) => row.currency === 'USD')).toEqual({
            corridor: 'ACH_US',
            currency: 'USD',
            word: 'action_needed',
            link: 'step',
            addressStep: false,
            postalStep: true,
            actionSummary: 'correctPostalCode',
        })
        expect(
            rest(m)
                .filter((row) => row.postalStep)
                .map((row) => row.currency)
        ).toEqual(['GBP', 'MXN'])
        expect(m.otherWays).toBe(false)
    })

    it('a held account the provider still asks about keeps its step', () => {
        const m = model({
            report: report({ EUR: ADDRESS }),
            held: ['SEPA_EU'],
            accounts: { SEPA_EU: { status: 'provisioning' } as DepositAccountView },
            slotsHeld: 1,
        })
        expect(main(m).find((row) => row.currency === 'EUR')).toEqual({
            corridor: 'SEPA_EU',
            currency: 'EUR',
            word: 'action_needed',
            link: 'step',
            addressStep: true,
            actionSummary: 'addHomeAddress',
        })
    })

    it('a wait: Under review only with inReview, Getting ready without it, and the other ways while nothing works', () => {
        const m = model({
            report: report({
                USD: e('setting_up', { inReview: true }),
                EUR: e('setting_up'),
                GBP: e('ready'),
                MXN: e('ready'),
            }),
        })
        expect(main(m).map((row) => row.word)).toEqual(['under_review', 'getting_ready'])
        expect(m.otherWays).toBe(true)
        expect(m.hasWorkingBank).toBe(false)
    })

    it('a review next to a working account offers no other ways', () => {
        const m = model({ ...holding('ACH_US'), report: report({ EUR: e('setting_up', { inReview: true }) }) })
        expect(main(m).map((row) => row.word)).toEqual(['available', 'under_review'])
        expect(m.otherWays).toBe(false)
    })

    it('a wait nobody reviews offers no other ways', () => {
        const m = model({
            report: report({ USD: e('setting_up'), EUR: e('setting_up'), GBP: e('ready'), MXN: e('ready') }),
        })
        expect(m.otherWays).toBe(false)
    })

    it('before the ID check: Not set up, and nothing offers to open', () => {
        const verify = e('action_required', { action: 'verify' })
        const m = model({ report: report({ USD: verify, EUR: verify, GBP: verify, MXN: verify }), locked: true })
        expect(m.word).toBe('not_set_up')
        expect(main(m).map((row) => [row.word, row.link])).toEqual([
            ['not_set_up', undefined],
            ['not_set_up', undefined],
        ])
    })

    // a user who holds accounts can have the ID check open again (a restart, a retake)
    it('at the limit, an open ID check changes nothing: an account never opened opens the limit drawer', () => {
        const m = model({ ...holding('ACH_US', 'SEPA_EU'), locked: true })
        expect(rest(m).map((row) => [row.currency, row.link, rowPill(row)])).toEqual([
            ['GBP', 'ask-support', null],
            ['MXN', 'ask-support', null],
            ['COP', 'ask-support', null],
        ])
        expect(main(m).map((row) => [row.link, rowPill(row)])).toEqual([
            ['details', 'available'],
            ['details', 'available'],
        ])
    })

    it('below the limit, an open ID check keeps each word and offers nothing', () => {
        const m = model({ ...holding('ACH_US'), locked: true })
        expect(m.mine.slice(1).map((row) => [row.currency, row.link, rowPill(row)])).toEqual([
            ['EUR', undefined, 'available'],
            ['GBP', undefined, 'available'],
            ['MXN', undefined, 'available'],
            ['COP', undefined, 'not_set_up'],
        ])
        expect(m.slotsLeft).toBeUndefined()
    })

    it('transfers: the residence local account, and the Pix key send outside Brazil', () => {
        const ar = model({
            report: report({}, { ARS: e('on') }),
            residenceIso2s: ['AR'],
            routes: [pixWithdraw('ready')],
        })
        expect(ar.transfers).toEqual([{ corridor: 'BANK_TRANSFER_AR', currency: 'ARS', word: 'available' }])
        expect(ar.pixSend).toBe('available')
        // a resident's own ARS row stands for pesos: no second ARS row
        expect(ar.arsPay).toBeNull()

        const br = model({
            report: report({}, { BRL: e('on') }),
            residenceIso2s: ['BR'],
            routes: [pixWithdraw('ready')],
        })
        expect(br.transfers.map((row) => row.currency)).toEqual(['BRL'])
        expect(br.pixSend).toBeNull()
        expect(br.arsPay).toBe('available')
    })

    it('ARS, pay a Mercado Pago QR: everyone outside Argentina, with the word of QR payments', () => {
        expect(model({}).arsPay).toBe('available')
        const verify = e('action_required', { action: 'verify' })
        expect(model({ report: { ...report({}), qr: verify }, locked: true }).arsPay).toBe('not_set_up')
        expect(model({ report: { ...report({}), qr: e('setting_up', { inReview: true }) } }).arsPay).toBe(
            'under_review'
        )
        // QR payments not offered where the user lives: no row
        expect(model({ report: { ...report({}), qr: e('refused', { offered: false }) } }).arsPay).toBeNull()
    })

    // a Brazilian whose ID has no CPF: the transfer's step is a new ID document, and its row links to it
    it('a transfer that asks for a step links to it; one that waits or was refused does not', () => {
        const m = model({
            report: report({}, { BRL: e('action_required', { action: 'restart-identity' }), ARS: e('refused') }),
            residenceIso2s: ['BR'],
        })
        expect(m.transfers).toEqual([
            { corridor: 'BANK_TRANSFER_AR', currency: 'ARS', word: 'not_approved' },
            {
                corridor: 'PIX_BR',
                currency: 'BRL',
                word: 'action_needed',
                link: 'step',
                addressStep: false,
                actionSummary: 'verifyAgain',
            },
        ])
    })

    it('keeps a refused account that the accounts list also labels closed', () => {
        const m = model({
            report: report({ USD: e('refused'), EUR: e('refused') }),
            unavailable: {
                ACH_US: { cause: 'residence-restricted' } as never,
                SEPA_EU: { cause: 'residence-restricted' } as never,
            },
        })
        expect(main(m).map((row) => [row.currency, row.word])).toEqual([
            ['USD', 'not_approved'],
            ['EUR', 'not_approved'],
        ])
    })

    it('hides an account not offered where the user lives, COP included', () => {
        const m = model({
            report: report({ USD: NOT_HERE }),
            unavailable: { BANK_TRANSFER_CO: { cause: 'residence-restricted' } as never },
        })
        expect(main(m).map((row) => row.currency)).toEqual(['EUR'])
        expect(rest(m).map((row) => row.currency)).toEqual(['GBP', 'MXN'])
    })

    // Neon review of Release 171: the API hides a paused rail's accounts, so a COP holder read "Not set up",
    // a dead row under the limit and the limit drawer at it
    it('reads a paused COP account as Paused, and the row opens the paused drawer, under and at the limit', () => {
        const unavailable = { BANK_TRANSFER_CO: { reason: 'not-offered', cause: 'paused' } as never }
        const cop = (m: { mine: AccountRow[] }) => m.mine.find((row) => row.currency === 'COP')
        expect(cop(model({ unavailable }))).toMatchObject({ word: 'paused', link: 'paused' })
        // the hidden COP account still takes a slot
        expect(cop(model({ ...holding('SEPA_EU'), slotsHeld: 2, accountLimit: 2, unavailable }))).toMatchObject({
            word: 'paused',
            link: 'paused',
        })
    })

    it('a held account that was closed reads Closed with no link on its row, and support knows which one, without the other ways', () => {
        const m = model({
            held: ['ACH_US'],
            accounts: { ACH_US: { status: 'revoked' } as DepositAccountView },
            slotsHeld: 1,
        })
        expect(main(m)[0]).toEqual({ corridor: 'ACH_US', currency: 'USD', word: 'closed' })
        expect(m.supportCase).toEqual({
            lines: [{ kind: 'closed', currencies: ['USD'] }],
            about: 'USD account closed',
        })
        expect(m.otherWays).toBe(false)
    })

    it('a Pix key send whose route is paused reads Paused', () => {
        const m = model({ residenceIso2s: ['AR'], routes: [pixWithdraw('paused')] })
        expect(m.pixSend).toBe('paused')
    })

    it('leaves out a transfer the report has not answered yet', () => {
        const m = model({ report: report({}, { ARS: e('pending') }), residenceIso2s: ['AR'] })
        expect(m.transfers).toEqual([])
    })

    it('promotes a single shared Bridge step when all Action needed bank rows share one step and no bank works', () => {
        const poa = e('action_required', { action: 'sumsub:proof_of_address' })
        const shared = model({ report: report({ USD: poa, EUR: poa, GBP: poa, MXN: poa }) })
        expect(shared.sharedStep).toMatchObject({
            corridor: 'ACH_US',
            currency: 'USD',
            link: 'step',
            actionSummary: 'addProofOfAddress',
        })
        expect(shared.sharedStepMultiple).toBe(true)

        // Two distinct steps (address vs hosted): no single shared step
        const mixed = model({
            report: report({
                USD: ADDRESS,
                EUR: e('action_required', { action: 'bridge-hosted:eur' }),
                GBP: e('ready'),
                MXN: e('ready'),
            }),
        })
        expect(mixed.sharedStep).toBeUndefined()

        // Distinct non-unified actions (e.g. base ToS vs SEPA v2 ToS) stay distinct even if an open informationRequest is attached
        const openIr = {
            id: 'ir-1',
            provider: 'bridge' as const,
            state: 'open' as const,
            deadline: null,
            onExpiry: 'close_request' as const,
            itemCount: 1,
        }
        const distinctTosWithIr = model({
            report: report({
                USD: e('action_required', { action: 'accept-tos', informationRequest: openIr }),
                EUR: e('action_required', { action: 'accept-tos-sepa', informationRequest: openIr }),
                GBP: e('ready'),
                MXN: e('ready'),
            }),
        })
        expect(distinctTosWithIr.sharedStep).toBeUndefined()

        // A working bank account already available: no shared step promotion
        const withWorking = model({
            ...holding('ACH_US'),
            report: report({ USD: e('on'), EUR: poa, GBP: poa, MXN: poa }),
        })
        expect(withWorking.sharedStep).toBeUndefined()
    })
})

// Release 171 review round 2 (finding 5): a wait of over a week escalates here too, as the one-account drawer does
describe('accountsDrawerModel: a wait of over a week', () => {
    const NOW = Date.parse('2026-11-30T12:00:00Z')
    const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString()
    const waiting = (days: number, more: Partial<FeatureReportEntry> = {}) =>
        e('setting_up', { since: daysAgo(days), ...more })

    it('a held account getting ready for 8 days is late; for 6 days it is not', () => {
        const held = (days: number) =>
            model({
                now: NOW,
                report: report({ USD: waiting(days) }),
                held: ['ACH_US'],
                accounts: { ACH_US: { status: 'provisioning' } as DepositAccountView },
                slotsHeld: 1,
            })
        expect(held(8).mine[0]).toMatchObject({ currency: 'USD', word: 'getting_ready' })
        expect(held(8).lateWait).toBe(true)
        expect(held(6).lateWait).toBe(false)
    })

    it('an account under review for 8 days is late', () => {
        const m = model({ now: NOW, report: report({ EUR: waiting(8, { inReview: true }) }) })
        expect(main(m)[1]).toMatchObject({ currency: 'EUR', word: 'under_review' })
        expect(m.lateWait).toBe(true)
    })

    it('a transfer getting ready for 8 days is late', () => {
        const m = model({ now: NOW, report: report({}, { ARS: waiting(8) }), residenceIso2s: ['AR'] })
        expect(m.transfers[0]).toMatchObject({ currency: 'ARS', word: 'getting_ready' })
        expect(m.lateWait).toBe(true)
    })

    it('an old since on a row that does not wait, or a wait with no since, is never late', () => {
        expect(model({ now: NOW, report: report({ USD: e('on', { since: daysAgo(30) }) }) }).lateWait).toBe(false)
        expect(model({ now: NOW, report: report({ USD: e('setting_up') }) }).lateWait).toBe(false)
    })
})

// Release 171 review round 2 (finding 6): Settings and /profile/accounts land here, so a held account opens its details
it('a held account that takes money opens its details; one still getting ready or closed does not', () => {
    const m = model({
        held: ['ACH_US', 'SEPA_EU', 'SPEI_MX'],
        accounts: {
            ACH_US: active,
            SEPA_EU: { status: 'provisioning' } as DepositAccountView,
            SPEI_MX: { status: 'revoked' } as DepositAccountView,
        },
        slotsHeld: 3,
        accountLimit: 4,
    })
    expect(m.mine.filter((row) => row.link === 'details').map((row) => row.currency)).toEqual(['USD'])
    expect(m.mine.find((row) => row.currency === 'EUR')).toMatchObject({ word: 'getting_ready' })
    expect(m.mine.find((row) => row.currency === 'MXN')).toEqual({
        corridor: 'SPEI_MX',
        currency: 'MXN',
        word: 'closed',
    })
})

// TASK-26181: support is a button under the list, never a link on a row, and there are two buttons at most
describe('the buttons beside a refused or closed account', () => {
    const REFUSED = e('refused', { reason: 'bridge_terminal_rejection' })
    const READY = e('ready')
    const REVIEW = e('setting_up', { inReview: true })
    const HOSTED = e('action_required', { action: 'bridge-hosted:eur' })
    const bank = (USD: FeatureReportEntry, EUR: FeatureReportEntry, GBP = READY) =>
        report({ USD, EUR, GBP, MXN: READY })
    const closed = (...corridors: DepositCorridor[]) => ({
        held: corridors,
        accounts: Object.fromEntries(corridors.map((c) => [c, { status: 'revoked' } as DepositAccountView])),
        slotsHeld: corridors.length,
    })
    const SUPPORT_THEN_ROUTE = { primary: 'support', secondary: 'route' }

    it.each<[string, Partial<AccountsDrawerInput>, object]>([
        ['all refused', { report: bank(REFUSED, REFUSED) }, SUPPORT_THEN_ROUTE],
        ['one refused, the others not set up', { report: bank(REFUSED, READY) }, SUPPORT_THEN_ROUTE],
        ['one refused, one works', { report: bank(REFUSED, e('on')) }, { primary: 'support' }],
        [
            'one refused, one needs a step',
            { report: bank(REFUSED, ADDRESS) },
            { primary: 'step', secondary: 'support' },
        ],
        [
            'one refused, two need different steps',
            { report: bank(REFUSED, ADDRESS, HOSTED) },
            { primary: 'step', secondary: 'support' },
        ],
        // with an account that works, a step stays on its row, as before
        ['refused, a step, and one works', { report: bank(REFUSED, ADDRESS, e('on')) }, { primary: 'support' }],
        ['one refused, one under review', { report: bank(REFUSED, REVIEW) }, SUPPORT_THEN_ROUTE],
        ['one refused, one getting ready', { report: bank(REFUSED, e('setting_up')) }, SUPPORT_THEN_ROUTE],
        ['one closed, nothing works', { report: bank(READY, READY), ...closed('ACH_US') }, SUPPORT_THEN_ROUTE],
        ['one closed, one works', { report: bank(READY, e('on')), ...closed('ACH_US') }, { primary: 'support' }],
        ['one closed, one refused', { report: bank(READY, REFUSED), ...closed('ACH_US') }, SUPPORT_THEN_ROUTE],
        // unchanged
        ['nothing refused, at the limit', holding('ACH_US', 'SEPA_EU'), { primary: 'got-it' }],
        ['nothing set up', { report: bank(READY, READY) }, { primary: 'got-it' }],
        ['one step, nothing refused', { report: bank(ADDRESS, READY) }, { primary: 'step' }],
        ['two different steps, nothing refused', { report: bank(ADDRESS, HOSTED) }, { primary: 'got-it' }],
        ['a review, nothing works', { report: bank(REVIEW, REVIEW) }, { primary: 'route' }],
        ['a review beside an account that works', { report: bank(e('on'), REVIEW) }, { primary: 'got-it' }],
        [
            'only a transfer refused',
            { report: { ...bank(READY, READY), local: { ...e('refused'), accounts: { ARS: e('refused') } } } },
            { primary: 'route' },
        ],
    ])('%s', (_case, over, expected) => {
        expect(accountsDrawerButtons(model(over), true)).toEqual(expected)
    })

    it('without a route yet, support stands alone', () => {
        expect(accountsDrawerButtons(model({ report: bank(REFUSED, REFUSED) }), false)).toEqual({ primary: 'support' })
    })

    it('before the ID check passes, a refusal never promotes a step', () => {
        const m = model({ report: bank(REFUSED, ADDRESS), locked: true })
        expect(accountsDrawerButtons(m, true)).toEqual(SUPPORT_THEN_ROUTE)
    })

    it('only rows with the promoted step lose their link when the steps differ', () => {
        expect(model({ report: bank(REFUSED, ADDRESS, HOSTED) })).toMatchObject({
            sharedStep: { currency: 'EUR' },
            sharedStepMultiple: false,
            otherSteps: true,
        })
        expect(model({ report: bank(REFUSED, ADDRESS, ADDRESS) }).otherSteps).toBeUndefined()
    })

    it('one line per reason, and support hears about every account, a late wait too', () => {
        const NOW = Date.parse('2026-11-30T12:00:00Z')
        const m = model({
            now: NOW,
            report: bank(READY, REFUSED, e('refused', { reason: 'duplicate_account' })),
            ...closed('ACH_US'),
        })
        expect(m.supportCase).toEqual({
            lines: [
                { kind: 'closed', currencies: ['USD'] },
                { kind: 'refused', currencies: ['EUR'] },
                { kind: 'refused', reasonKey: 'identity.reasons.duplicate_account', currencies: ['GBP'] },
            ],
            about: 'USD account closed, EUR account not approved, GBP account not approved',
        })
        const late = model({
            now: NOW,
            report: bank(REFUSED, e('setting_up', { inReview: true, since: '2026-11-01T00:00:00Z' })),
        })
        expect(late.supportCase?.about).toBe('USD account not approved, EUR account waiting for over a week')
    })

    it('has no support case when nothing is refused or closed', () => {
        expect(model({}).supportCase).toBeUndefined()
        expect(model({ report: bank(ADDRESS, REVIEW) }).supportCase).toBeUndefined()
    })
})

describe('refusalReasonKey: "Our provider did not approve this account." only where it is true', () => {
    it.each([
        [{}, undefined],
        [{ reason: 'bridge_terminal_rejection' }, undefined],
        [{ reason: 'terminal_rejection' }, undefined],
        [{ reason: 'a_code_the_app_does_not_know' }, undefined],
        // also a step that ran out of retries, which no provider refused (Chip, ui#4818)
        [{ reason: 'verification_blocked' }, 'verification.drawers.refusedSupportBody'],
        // its catalog line asks for a new ID check, which the drawers cannot start
        [{ reason: 'document_country_unsupported' }, 'verification.drawers.refusedSupportBody'],
        [{ reason: 'duplicate_account' }, 'identity.reasons.duplicate_account'],
        [{ reason: 'duplicate_customer_detected' }, 'identity.reasons.duplicate_customer_detected'],
        [{ reason: 'residence_bank_restricted' }, 'identity.reasons.residence_bank_restricted'],
        [{ reason: 'identity_rejected', action: 'identity' }, 'verification.drawers.afterIdRefused'],
    ])('%j reads %s', (more, key) => {
        expect(refusalReasonKey(e('refused', more))).toBe(key)
    })

    it('says nothing for an entry that is not refused', () => {
        expect(refusalReasonKey(e('setting_up', { reason: 'duplicate_account' }))).toBeUndefined()
    })
})
