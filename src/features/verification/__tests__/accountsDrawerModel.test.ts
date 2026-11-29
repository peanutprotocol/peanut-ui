import type { DepositAccountView, DepositCorridor } from '@/features/deposit-accounts/types'
import type { CapabilityRoute, FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { accountsDrawerModel, type AccountsDrawerInput } from '../accountsDrawerModel'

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
        residenceIso2s: ['DE'],
        locked: false,
        ...over,
    })
const holding = (...corridors: DepositCorridor[]) => ({
    held: corridors,
    accounts: Object.fromEntries(corridors.map((corridor) => [corridor, active])),
    slotsHeld: corridors.length,
})

describe('accountsDrawerModel (spec 5.1)', () => {
    it('at the limit: two of two, the other currencies on one line with Contact support', () => {
        const m = model({ ...holding('ACH_US', 'SEPA_EU'), accountLimit: 2 })
        expect(m.word).toBe('available')
        expect(m.slots).toEqual({ held: 2, limit: 2 })
        expect(m.held.map((row) => [row.currency, row.word, row.link])).toEqual([
            ['USD', 'available', undefined],
            ['EUR', 'available', undefined],
        ])
        expect(m.open).toEqual([])
        expect(m.other).toEqual({ kind: 'line', currencies: ['GBP', 'MXN', 'COP'] })
    })

    it('below the limit: an approved account to open reads Available with Set up', () => {
        const m = model({ ...holding('ACH_US'), accountLimit: 2 })
        expect(m.open).toEqual([{ corridor: 'SEPA_EU', currency: 'EUR', word: 'available', link: 'set-up' }])
        expect(m.other).toMatchObject({ kind: 'rows' })
        expect(m.other?.kind === 'rows' && m.other.rows.map((row) => [row.currency, row.word, row.link])).toEqual([
            ['GBP', 'available', 'set-up'],
            ['MXN', 'available', 'set-up'],
            ['COP', 'not_set_up', 'set-up'],
        ])
    })

    it('an approved USD with no standing account: Available with Set up, and the group reads Available', () => {
        const m = model({ report: report({ EUR: e('ready') }) })
        expect(m.open).toEqual([
            { corridor: 'ACH_US', currency: 'USD', word: 'available', link: 'set-up' },
            { corridor: 'SEPA_EU', currency: 'EUR', word: 'not_set_up', link: 'set-up' },
        ])
        expect(m.word).toBe('available')
    })

    it('with claims off, an account to open leads to the bank hub, never to the claim step', () => {
        const m = model({ claimsEnabled: false, report: report({ EUR: e('ready') }) })
        expect(m.open.map((row) => [row.currency, row.word, row.link])).toEqual([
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
        expect(m.open.map((row) => [row.currency, row.word, row.link])).toEqual([
            ['USD', 'available', undefined],
            ['EUR', 'not_set_up', 'set-up'],
        ])
    })

    it('at the limit, an account to open asks support and keeps an approval', () => {
        const m = model({
            ...holding('SPEI_MX', 'FASTER_PAYMENTS_GB'),
            report: report({ EUR: e('ready') }),
            accountLimit: 2,
        })
        expect(m.open.map((row) => [row.currency, row.word, row.link])).toEqual([
            ['USD', 'available', 'ask-support'],
            ['EUR', null, 'ask-support'],
        ])
    })

    it('reads a limit the API does not send as two', () => {
        expect(model({ ...holding('ACH_US', 'SEPA_EU') }).slots).toEqual({ held: 2, limit: 2 })
    })

    it('a refusal: Not approved with Contact support, and the other ways to add money', () => {
        const m = model({ report: report({ USD: e('refused'), EUR: e('refused'), GBP: e('ready'), MXN: e('ready') }) })
        expect(m.word).toBe('not_approved')
        expect(m.open.map((row) => [row.word, row.link])).toEqual([
            ['not_approved', 'support'],
            ['not_approved', 'support'],
        ])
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
        expect(m.open.map((row) => [row.word, row.link, row.addressStep])).toEqual([
            ['action_needed', 'step', true],
            ['action_needed', 'step', false],
        ])
        expect(m.otherWays).toBe(false)
    })

    it('a held account the provider still asks about keeps its step', () => {
        const m = model({
            report: report({ EUR: ADDRESS }),
            held: ['SEPA_EU'],
            accounts: { SEPA_EU: { status: 'provisioning' } as DepositAccountView },
            slotsHeld: 1,
        })
        expect(m.held).toEqual([
            { corridor: 'SEPA_EU', currency: 'EUR', word: 'action_needed', link: 'step', addressStep: true },
        ])
    })

    it('a wait: Under review only with inReview, Getting ready without it', () => {
        expect(
            model({ report: report({ USD: e('setting_up', { inReview: true }), EUR: e('setting_up') }) }).open.map(
                (row) => row.word
            )
        ).toEqual(['under_review', 'getting_ready'])
    })

    it('before the ID check: Not set up, and nothing offers to open', () => {
        const verify = e('action_required', { action: 'verify' })
        const m = model({ report: report({ USD: verify, EUR: verify, GBP: verify, MXN: verify }), locked: true })
        expect(m.word).toBe('not_set_up')
        expect(m.open.map((row) => [row.word, row.link])).toEqual([
            ['not_set_up', undefined],
            ['not_set_up', undefined],
        ])
    })

    it('transfers: the residence local account, and the Pix key send outside Brazil', () => {
        const ar = model({
            report: report({}, { ARS: e('on') }),
            residenceIso2s: ['AR'],
            routes: [pixWithdraw('ready')],
        })
        expect(ar.transfers).toEqual([{ corridor: 'BANK_TRANSFER_AR', currency: 'ARS', word: 'available' }])
        expect(ar.pixSend).toBe('available')

        const br = model({
            report: report({}, { BRL: e('on') }),
            residenceIso2s: ['BR'],
            routes: [pixWithdraw('ready')],
        })
        expect(br.transfers.map((row) => row.currency)).toEqual(['BRL'])
        expect(br.pixSend).toBeNull()
    })

    // a Brazilian whose ID has no CPF: the transfer's step is a new ID document, and its row links to it
    it('a transfer that asks for a step links to it; one that waits or was refused does not', () => {
        const m = model({
            report: report({}, { BRL: e('action_required', { action: 'restart-identity' }), ARS: e('refused') }),
            residenceIso2s: ['BR'],
        })
        expect(m.transfers).toEqual([
            { corridor: 'BANK_TRANSFER_AR', currency: 'ARS', word: 'not_approved' },
            { corridor: 'PIX_BR', currency: 'BRL', word: 'action_needed', link: 'step', addressStep: false },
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
        expect(m.open.map((row) => [row.currency, row.word])).toEqual([
            ['USD', 'not_approved'],
            ['EUR', 'not_approved'],
        ])
    })

    it('hides an account not offered where the user lives, COP included', () => {
        const m = model({
            report: report({ USD: NOT_HERE }),
            unavailable: { BANK_TRANSFER_CO: { cause: 'residence-restricted' } as never },
        })
        expect(m.open.map((row) => row.currency)).toEqual(['EUR'])
        expect(m.other?.kind === 'rows' && m.other.rows.map((row) => row.currency)).toEqual(['GBP', 'MXN'])
    })

    it('a held account that was closed reads Closed and links to support, without the other ways', () => {
        const m = model({
            held: ['ACH_US'],
            accounts: { ACH_US: { status: 'revoked' } as DepositAccountView },
            slotsHeld: 1,
        })
        expect(m.held).toEqual([{ corridor: 'ACH_US', currency: 'USD', word: 'closed', link: 'support' }])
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
})
