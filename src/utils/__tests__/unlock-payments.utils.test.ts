import { gatingResidenceIso2s, residenceAllows } from '@/features/deposit-accounts/residenceGate'
import { buildBankRows, dedupeHeldBankRows, type BankRowsInput } from '@/utils/unlock-payments.utils'

const CLOSED_ALL = {
    brl: 'notAvailable',
    ars: 'notAvailable',
    usd: 'notAvailable',
    mxn: 'notAvailable',
    sepa: 'notAvailable',
} as const
const UNLOCK_ALL = { brl: 'unlock', ars: 'unlock', usd: 'unlock', mxn: 'unlock', sepa: 'unlock' } as const

const NOT_SET_UP_ALL = {
    brl: 'not_set_up',
    ars: 'not_set_up',
    usd: 'not_set_up',
    mxn: 'not_set_up',
    sepa: 'not_set_up',
} as const

const CLOSED_LOCAL = { ...UNLOCK_ALL, brl: 'notAvailable', ars: 'notAvailable' } as const

const bank = (over?: Partial<BankRowsInput>) =>
    buildBankRows({
        bankChips: UNLOCK_ALL,
        bankWords: NOT_SET_UP_ALL,
        closedBecause: {},
        residenceIso2: null,
        isEuropeResidence: false,
        ...over,
    })

/** the bank rows of these currencies, in the order they render */
const rowsOf = (rows: ReturnType<typeof buildBankRows>, ...keys: string[]) =>
    rows.filter((row) => keys.includes(row.labelKey))

describe('buildBankRows', () => {
    it("puts each currency's word on its row, beside the chip the tap reads", () => {
        const rows = bank({ bankWords: { ...NOT_SET_UP_ALL, usd: 'under_review', ars: 'not_available' } })
        expect(rowsOf(rows, 'usd')[0]).toMatchObject({ chip: 'unlock', word: 'under_review' })
        expect(rowsOf(rows, 'ars')[0].word).toBe('not_available')
    })

    it("floats the residence region's rows to the top, the rest in catalog order", () => {
        expect(bank({ residenceIso2: 'US' }).map((r) => r.labelKey)).toEqual(['usd', 'mxn', 'brl', 'ars', 'sepa'])
        expect(bank().map((r) => r.labelKey)).toEqual(['brl', 'ars', 'usd', 'mxn', 'sepa'])
    })

    it('a Brazilian or Argentine residence floats the shared South America rows; Mexico floats the US', () => {
        for (const iso2 of ['BR', 'AR']) expect(bank({ residenceIso2: iso2 })[0].labelKey).toBe('brl')
        expect(bank({ residenceIso2: 'MX' })[0].labelKey).toBe('usd')
    })

    it('a second residence floats its region too, so a dual resident sees both first', () => {
        const keys = bank({ residenceIso2: 'DE', isEuropeResidence: true, secondResidenceIso2: 'BR' }).map(
            (r) => r.labelKey
        )
        expect(keys).toEqual(['brl', 'ars', 'sepa', 'usd', 'mxn'])
    })

    it('a European residence floats the euro row', () => {
        expect(bank({ residenceIso2: 'DE', isEuropeResidence: true })[0].labelKey).toBe('sepa')
    })

    it('South America is one row per currency, each with its own allowance', () => {
        const rows = bank({
            bankChips: { ...UNLOCK_ALL, brl: 'active' },
            residenceIso2: 'AR',
        })
        expect(rowsOf(rows, 'brl', 'ars').map((r) => [r.id, r.chip, r.limitRefs])).toEqual([
            ['brl-bank', 'active', ['BRL']],
            ['ars-bank', 'unlock', ['ARS']],
        ])
    })

    it('splits the US from Mexico, so one chip can never speak for the other', () => {
        const rows = bank({ bankChips: { ...UNLOCK_ALL, usd: 'active' } })
        expect(rowsOf(rows, 'usd', 'mxn').map((r) => [r.id, r.chip, r.limitRefs])).toEqual([
            ['usd-bank', 'active', ['bridge']],
            ['mxn-bank', 'unlock', ['bridge']],
        ])
    })

    it('sibling rows share the one unlock intent behind their two currencies', () => {
        expect(rowsOf(bank({ residenceIso2: 'BR' }), 'brl')[0].regionPath).toBe('latam')
        expect(rowsOf(bank({ residenceIso2: 'AR' }), 'ars')[0].regionPath).toBe('latam')
        const rows = bank({ residenceIso2: 'BR' })
        expect(rowsOf(rows, 'usd', 'mxn').map((r) => r.regionPath)).toEqual(['north-america', 'north-america'])
    })

    it('active rows carry no tap target; offer rows route into the region intent', () => {
        const rows = bank({ bankChips: { ...UNLOCK_ALL, sepa: 'active' }, residenceIso2: 'BR' })
        expect(rowsOf(rows, 'sepa')[0].regionPath).toBeUndefined()
        expect(rowsOf(rows, 'usd')[0]).toEqual(expect.objectContaining({ chip: 'unlock', regionPath: 'north-america' }))
        expect(rowsOf(rows, 'brl')[0].regionPath).toBe('latam')
    })

    it('a pending verification keeps its own Processing status, never collapsed into Unlock', () => {
        expect(
            rowsOf(bank({ bankChips: { ...UNLOCK_ALL, brl: 'processing' }, residenceIso2: 'BR' }), 'brl')[0]
        ).toEqual(expect.objectContaining({ chip: 'processing', regionPath: 'latam' }))
    })

    it('reported country refusals render every bank row Not available with their reason', () => {
        for (const row of bank({ bankChips: CLOSED_ALL })) {
            expect(row.chip).toBe('notAvailable')
            expect(row.regionPath).toBeUndefined()
            expect(row.unavailableBecause).toBe('restricted-country')
        }
    })

    it('a provider refusal carries its reason to the drawer (TASK-24969)', () => {
        const [usd] = rowsOf(
            bank({
                bankChips: { ...UNLOCK_ALL, usd: 'notAvailable' },
                closedBecause: { usd: 'refused' },
                refusalReasons: { usd: 'blocklist_check_failed' },
            }),
            'usd'
        )
        expect(usd).toEqual(
            expect.objectContaining({ unavailableBecause: 'refused', refusalReason: 'blocklist_check_failed' })
        )
    })

    it('every bank row carries its own flag, currency code and corridor', () => {
        expect(bank().map((r) => [r.labelKey, r.flag, r.currency, r.corridor])).toEqual([
            ['brl', 'br', 'BRL', 'PIX_BR'],
            ['ars', 'ar', 'ARS', 'BANK_TRANSFER_AR'],
            ['usd', 'us', 'USD', 'ACH_US'],
            ['mxn', 'mx', 'MXN', 'SPEI_MX'],
            ['sepa', 'eu', 'EUR', 'SEPA_EU'],
        ])
    })
})

/**
 * The Manteca corridors open a first-party account to residents of that
 * country (Brazil through a client-side CPF-by-residence pre-check). A row that
 * is not an offer must not say Unlock — and must not carry another country's
 * Processing either (the abandoned Argentine ghost on a Portuguese resident's
 * screen, 2026-09-22).
 */
describe('buildBankRows — renders supplied local account chips', () => {
    // all-users replay W3: a banking restriction withdraws offers, never a working rail
    it('a banking-restricted residence keeps a working ARS rail Available and closes the rest', () => {
        const rows = bank({
            residenceIso2: 'VE',
            bankChips: { ...CLOSED_ALL, ars: 'active' },
        })
        const ars = rows.find((r) => r.labelKey === 'ars')!
        expect(ars.chip).toBe('active')
        expect(ars.unavailableBecause).toBeUndefined()
        for (const key of ['brl', 'usd', 'mxn', 'sepa']) {
            expect(rows.find((r) => r.labelKey === key)).toEqual(
                expect.objectContaining({ chip: 'notAvailable', unavailableBecause: 'restricted-country' })
            )
        }
    })

    const latamRows = (input: Partial<BankRowsInput>) =>
        rowsOf(bank(input), 'brl', 'ars').map((r) => [r.id, r.chip, r.regionPath])

    it('a resident of neither country reads Not available on both, with no tap target, and residence is why', () => {
        expect(latamRows({ residenceIso2: 'PT', bankChips: CLOSED_LOCAL })).toEqual([
            ['brl-bank', 'notAvailable', undefined],
            ['ars-bank', 'notAvailable', undefined],
        ])
        expect(
            rowsOf(
                bank({ residenceIso2: 'PT', bankChips: CLOSED_LOCAL, closedBecause: { brl: 'residence' } }),
                'brl'
            )[0].unavailableBecause
        ).toBe('residence')
    })

    // The API opens a Manteca local account by the one residence (peanut.manteca-local-residence).
    it('local report entries are preserved when a second residence changes the ordering', () => {
        expect(latamRows({ residenceIso2: 'BR', bankChips: { ...CLOSED_LOCAL, brl: 'unlock' } })).toEqual([
            ['brl-bank', 'unlock', 'latam'],
            ['ars-bank', 'notAvailable', undefined],
        ])
        expect(latamRows({ residenceIso2: 'PT', secondResidenceIso2: 'AR', bankChips: CLOSED_LOCAL })).toEqual([
            ['brl-bank', 'notAvailable', undefined],
            ['ars-bank', 'notAvailable', undefined],
        ])
        expect(
            latamRows({ residenceIso2: 'BR', secondResidenceIso2: 'AR', bankChips: { ...CLOSED_LOCAL, brl: 'unlock' } })
        ).toEqual([
            ['brl-bank', 'unlock', 'latam'],
            ['ars-bank', 'notAvailable', undefined],
        ])
    })

    it('a working rail stays available whatever the residence says', () => {
        expect(latamRows({ residenceIso2: 'PT', bankChips: { ...CLOSED_LOCAL, ars: 'active' } })).toEqual([
            ['brl-bank', 'notAvailable', undefined],
            ['ars-bank', 'active', undefined],
        ])
    })

    it('an unknown residence renders the account refusals the API supplied', () => {
        expect(latamRows({ residenceIso2: null, bankChips: CLOSED_LOCAL })).toEqual([
            ['brl-bank', 'notAvailable', undefined],
            ['ars-bank', 'notAvailable', undefined],
        ])
    })

    it('a reported refusal stays Not available instead of narrating an old mid-flight rail', () => {
        expect(latamRows({ residenceIso2: 'PT', bankChips: CLOSED_LOCAL })).toEqual([
            ['brl-bank', 'notAvailable', undefined],
            ['ars-bank', 'notAvailable', undefined],
        ])
    })

    it('a rail that already works stays a fact after a move', () => {
        expect(latamRows({ residenceIso2: 'PT', bankChips: { ...CLOSED_LOCAL, brl: 'active' } })).toEqual([
            ['brl-bank', 'active', undefined],
            ['ars-bank', 'notAvailable', undefined],
        ])
    })

    it('the Bridge rows are untouched by it', () => {
        const rows = bank({ residenceIso2: 'PT', bankChips: CLOSED_LOCAL })
        expect(rowsOf(rows, 'sepa')[0].chip).toBe('unlock')
        expect(rowsOf(rows, 'usd', 'mxn').map((r) => r.chip)).toEqual(['unlock', 'unlock'])
    })
})

describe('dedupeHeldBankRows', () => {
    const allActive = { brl: 'active', ars: 'active', usd: 'active', mxn: 'active', sepa: 'active' } as const
    const rowsWith = (bankChips: BankRowsInput['bankChips']) => bank({ bankChips })
    const bankRows = rowsWith(allActive)

    it('drops the active sepa row once an active EUR account covers the same corridor', () => {
        const rows = dedupeHeldBankRows(bankRows, new Set(['EUR']))
        expect(rows.find((r) => r.labelKey === 'sepa')).toBeUndefined()
        expect(rows.find((r) => r.labelKey === 'brl')).toBeDefined()
    })

    it('drops only the currency the account covers, now the rows are split', () => {
        const usd = dedupeHeldBankRows(bankRows, new Set(['USD']))
        expect(usd.find((r) => r.labelKey === 'usd')).toBeUndefined()
        expect(usd.find((r) => r.labelKey === 'mxn')).toBeDefined()

        const mxn = dedupeHeldBankRows(bankRows, new Set(['MXN']))
        expect(mxn.find((r) => r.labelKey === 'mxn')).toBeUndefined()
        expect(mxn.find((r) => r.labelKey === 'usd')).toBeDefined()
    })

    it('keeps a row that still has something to do — it is the only way into the fix modal', () => {
        for (const chip of ['unlock', 'processing', 'attention'] as const) {
            const rows = rowsWith({ ...allActive, sepa: chip })
            expect(dedupeHeldBankRows(rows, new Set(['EUR'])).find((r) => r.labelKey === 'sepa')).toBeDefined()
        }
    })

    it('never drops the Brazil/Argentina Manteca rows — they are a distinct product from a Bridge VA', () => {
        const rows = dedupeHeldBankRows(bankRows, new Set(['BRL', 'ARS']))
        expect(rows.find((r) => r.labelKey === 'brl')).toBeDefined()
        expect(rows.find((r) => r.labelKey === 'ars')).toBeDefined()
    })

    it('is a no-op with no active accounts', () => {
        expect(dedupeHeldBankRows(bankRows, new Set())).toEqual(bankRows)
    })
})

/**
 * One residence derivation for every residence gate: the bank rows and the
 * top-up flows behind them read the same countries, verified first.
 */
describe('gatingResidenceIso2s', () => {
    it('a verified residence outranks a declared one, as on the backend', () => {
        expect(gatingResidenceIso2s({ verified: 'PT', declared: 'BR' })).toEqual(['PT'])
    })

    it('a declared residence counts while nothing is verified', () => {
        expect(gatingResidenceIso2s({ verified: null, declared: 'br' })).toEqual(['BR'])
        expect(gatingResidenceIso2s({})).toEqual([])
    })

    it('the row and the top-up agree: verified PT + declared BR reads not offered on both', () => {
        const residences = gatingResidenceIso2s({ verified: 'PT', declared: 'BR' })
        expect(residenceAllows('PIX_BR', residences)).toBe(false)
        expect(
            rowsOf(
                bank({ residenceIso2: 'PT', bankChips: CLOSED_LOCAL, closedBecause: { brl: 'residence' } }),
                'brl'
            )[0].chip
        ).toBe('notAvailable')
    })
})

// Closure policy is decided by the API. The row renders its supplied answer.
describe('reported account closures', () => {
    it('a refused residence-gated corridor has no tap target for a non-resident', () => {
        const rows = bank({
            residenceIso2: 'PT',
            bankChips: CLOSED_LOCAL,
            closedBecause: { brl: 'residence', ars: 'residence' },
        })
        for (const row of rowsOf(rows, 'brl', 'ars')) {
            expect(row.chip).toBe('notAvailable')
            expect(row.chip).not.toBe('processing')
            expect(row.unavailableBecause).toBe('residence')
            expect(row.regionPath).toBeUndefined()
        }
    })
    it('a reported working account stays open, and the reader does not override a resident’s reported refusal', () => {
        const rows = bank({
            residenceIso2: 'BR',
            bankChips: { ...CLOSED_LOCAL, ars: 'active' },
            closedBecause: { brl: 'account-residence' },
        })
        expect(rowsOf(rows, 'ars')[0].chip).toBe('active')
        expect(rowsOf(rows, 'brl')[0]).toMatchObject({ chip: 'notAvailable', unavailableBecause: 'account-residence' })
        expect(rowsOf(rows, 'sepa')[0].chip).toBe('unlock')
    })
})
