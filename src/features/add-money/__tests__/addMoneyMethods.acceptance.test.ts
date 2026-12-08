import { displayedAddMoneyMethods, resolveAddMoneyMethods } from '../addMoneyMethods'

type Input = Parameters<typeof resolveAddMoneyMethods>[0]

const baseline: Input = {
    cryptoReady: true,
    standingEnabled: true,
    brazilPaused: false,
    residenceIso2s: [],
    activeAccounts: [],
    readyTopUps: [],
}

const resolve = (overrides: Partial<Input> = {}) => resolveAddMoneyMethods({ ...baseline, ...overrides })

describe('resolveAddMoneyMethods', () => {
    it('keeps the picker for a first-time user with Crypto as the only usable method', () => {
        expect(resolve({ firstPaymentAt: null })).toMatchObject({
            entry: 'picker',
            ready: { account: [], transfer: [], pix: [] },
        })
    })

    it('opens the drawer after a successful outgoing payment', () => {
        expect(resolve({ firstPaymentAt: '2026-01-01T00:00:00Z' })).toEqual({
            entry: 'drawer',
            ready: { account: [], transfer: [], pix: [], ars: [] },
            pickerMethods: ['bank', 'crypto'],
            pixPaused: false,
            arsRefused: false,
            pixRefused: false,
        })
    })

    it('keeps the picker after a successful outgoing payment when nothing is usable', () => {
        expect(
            resolve({
                firstPaymentAt: '2026-01-01T00:00:00Z',
                cryptoReady: false,
                standingEnabled: false,
            })
        ).toMatchObject({
            entry: 'picker',
            ready: { account: [], transfer: [], pix: [] },
        })
    })

    it('keeps a ready existing standing account usable when new accounts are disabled', () => {
        const result = resolve({
            standingEnabled: false,
            cryptoReady: false,
            activeAccounts: ['USD', 'USD', 'COP', 'ARS', 'unknown', ''],
        })
        expect(result).toMatchObject({
            entry: 'drawer',
            ready: { account: ['USD', 'COP'], transfer: [], pix: [] },
            pickerMethods: ['bank', 'crypto'],
        })
    })

    it('keeps the one bank row on the picker when opening is disabled and no usable account exists', () => {
        expect(resolve({ standingEnabled: false, activeAccounts: ['ARS', 'unknown'] })).toMatchObject({
            entry: 'picker',
            pickerMethods: ['bank', 'crypto'],
        })
    })

    // The owner, 15 Nov: bank accounts count as usable wherever the user can hold or open one
    describe('bank accounts and the drawer', () => {
        const returning = { firstPaymentAt: '2026-01-01T00:00:00Z', cryptoReady: false }

        it('bank accounts on and no account held: the drawer opens', () => {
            expect(resolve({ ...returning, standingEnabled: true }).entry).toBe('drawer')
        })

        it('bank accounts off, no account held and nothing else usable: the picker opens', () => {
            expect(resolve({ ...returning, standingEnabled: false }).entry).toBe('picker')
        })

        it('a held account opens the drawer, also with bank accounts off', () => {
            expect(resolve({ ...returning, standingEnabled: false, activeAccounts: ['USD'] }).entry).toBe('drawer')
        })

        it('bank accounts alone do not move a user with nothing ready and no payment to the drawer', () => {
            expect(resolve({ standingEnabled: true, firstPaymentAt: null }).entry).toBe('picker')
        })
    })

    // The owner, 25 Nov (Release 170.2): the picker has one bank row, never "Open a bank account" next to
    // "One-time bank transfer". Which of the two the user gets is decided behind it, in the bank hub
    // (`useDepositCountryRouting`), so the row is the same whether an account can be opened or not.
    describe('the one bank row on the picker', () => {
        it.each([
            ['can open an account', {}],
            ['holds an account', { standingEnabled: false, activeAccounts: ['USD'] }],
            ['cannot open one (bank accounts off)', { standingEnabled: false }],
            [
                'has only a ready one-time transfer',
                { standingEnabled: false, residenceIso2s: ['US'], readyTopUps: ['USD'] },
            ],
        ] as const)('a user who %s gets exactly one bank row, and no account or transfer row', (_, overrides) => {
            const { pickerMethods } = resolve(overrides as Partial<Input>)
            expect(pickerMethods.filter((method) => method === 'bank')).toHaveLength(1)
            expect(pickerMethods).not.toContain('account')
            expect(pickerMethods).not.toContain('transfer')
        })
    })

    // The owner, 15 Nov: one rule for the Pix row on both lists, read from the Pix deposit route
    describe('the Pix row', () => {
        const returning = { firstPaymentAt: '2026-01-01T00:00:00Z' }

        it('a verified user outside Brazil, whose Manteca route waits for its first use, gets no Pix row', () => {
            const result = resolve({ ...returning, residenceIso2s: ['DE'], pixDepositRouteOpen: true })
            expect(result.pickerMethods).toEqual(['bank', 'crypto'])
        })

        it('a resident on Avenia’s route gets Pix first on both lists', () => {
            const result = resolve({
                ...returning,
                residenceIso2s: ['BR'],
                readyTopUps: ['USD'],
                pixDepositOffered: true,
                pixDepositRouteOpen: true,
            })
            expect(result.pickerMethods).toEqual(['pix', 'bank', 'crypto'])
        })

        it('a ready Manteca Pix top-up shows after the bank methods on both lists', () => {
            const result = resolve({ ...returning, residenceIso2s: ['BR', 'US'], readyTopUps: ['BRL', 'USD'] })
            expect(result.pickerMethods).toEqual(['bank', 'pix', 'crypto'])
        })

        it('a declared resident of Brazil with an open route gets the row, after the bank methods', () => {
            const result = resolve({ ...returning, residenceIso2s: ['BR'], pixDepositRouteOpen: true })
            expect(result.pickerMethods).toEqual(['bank', 'pix', 'crypto'])
            // the row starts Pix; it does not make Pix ready
            expect(result.ready.pix).toEqual([])
        })

        it('a user with no residence on file gets no Pix row', () => {
            const result = resolve({ ...returning, residenceIso2s: [], pixDepositRouteOpen: true })
            expect(result.pickerMethods).not.toContain('pix')
        })

        it('the Brazil pause gets no Pix row, even for a resident with a ready top-up', () => {
            const result = resolve({
                ...returning,
                residenceIso2s: ['BR'],
                readyTopUps: ['BRL'],
                brazilPaused: true,
                pixDepositRouteOpen: false,
            })
            expect(result.pickerMethods).not.toContain('pix')
            // the list shows it as Paused instead (blind QA, release 171), and it moves nobody to the drawer
            expect(result.pixPaused).toBe(true)
        })

        it('the Brazil pause shows no paused Pix to a user who never had Pix', () => {
            const result = resolve({ ...returning, residenceIso2s: ['AR'], brazilPaused: true })
            expect(result.pixPaused).toBe(false)
        })

        it('a refused route gets no Pix row for a resident of Brazil', () => {
            const result = resolve({ ...returning, residenceIso2s: ['BR'], pixDepositRouteOpen: false })
            expect(result.pickerMethods).not.toContain('pix')
        })
    })

    it('deduplicates ready bank transfers and drops unsupported and malformed corridors', () => {
        const result = resolve({
            cryptoReady: false,
            readyTopUps: ['USD', 'USD', 'COP', 'ARS', 'BRL', '', 'not-a-corridor'],
        })
        expect(result).toMatchObject({
            entry: 'drawer',
            ready: { account: [], transfer: ['USD'], pix: [] },
            pickerMethods: ['bank', 'crypto'],
        })
    })

    // The owner, 15 Nov: a one-time bank transfer is never a row of its own, whoever the user is; the bank
    // row reaches it
    describe('the one-time bank transfer', () => {
        it('a ready transfer adds no row, the bank row stays, and the user is still returning', () => {
            const result = resolve({ residenceIso2s: ['US'], readyTopUps: ['USD'] })
            expect(result.ready.transfer).toEqual(['USD'])
            expect(result.pickerMethods).toEqual(['bank', 'crypto'])
            expect(result.entry).toBe('drawer')
        })

        it('a ready transfer that was the only usable method opens the picker, never an empty drawer', () => {
            const result = resolve({
                cryptoReady: false,
                standingEnabled: false,
                residenceIso2s: ['US'],
                readyTopUps: ['USD'],
            })
            expect(result.ready.transfer).toEqual(['USD'])
            expect(result.entry).toBe('picker')
            expect(result.pickerMethods).toContain('bank')
        })
    })

    // The owner, 24 Nov (TASK-25350): ARS leads both lists for a resident of Argentina, as Pix
    // leads on Avenia
    describe('the ARS row', () => {
        const returning = { firstPaymentAt: '2026-01-01T00:00:00Z' }

        it('a ready peso top-up is the ARS row, first on both lists, not a one-time transfer', () => {
            const result = resolve({ residenceIso2s: ['AR'], readyTopUps: ['ARS'] })
            expect(result.ready).toEqual({ account: [], transfer: [], pix: [], ars: ['ARS'] })
            expect(result.pickerMethods).toEqual(['ars', 'bank', 'crypto'])
            // a ready top-up still makes the user returning, so the Add button opens the drawer
            expect(result.entry).toBe('drawer')
        })

        it('a resident with an open gate gets the row before verifying, and still lands on the picker', () => {
            const result = resolve({ residenceIso2s: ['AR'], arsTopUpOpen: true, firstPaymentAt: null })
            expect(result.pickerMethods).toEqual(['ars', 'bank', 'crypto'])
            // the row starts the top-up; it does not make it ready, nor the user returning
            expect(result.ready.ars).toEqual([])
            expect(result.entry).toBe('picker')
        })

        it('a returning resident with an open gate gets the row first, and the drawer opens', () => {
            const result = resolve({ ...returning, residenceIso2s: ['AR'], arsTopUpOpen: true })
            expect(result.pickerMethods).toEqual(['ars', 'bank', 'crypto'])
            expect(result.entry).toBe('drawer')
        })

        it('a refused gate gets no row: the peso top-up stays behind the bank row', () => {
            const result = resolve({ ...returning, residenceIso2s: ['AR'], arsTopUpOpen: false })
            expect(result.pickerMethods).not.toContain('ars')
            expect(result.pickerMethods).toContain('bank')
            expect(result.arsRefused).toBe(false)
        })

        it('a provider-refused ARS rail sets arsRefused for an AR resident without counting as usable or returning', () => {
            const result = resolve({
                firstPaymentAt: null,
                residenceIso2s: ['AR'],
                arsTopUpOpen: false,
                arsProviderRefused: true,
            })
            expect(result.pickerMethods).toEqual(['bank', 'crypto'])
            expect(result.ready.ars).toEqual([])
            expect(result.entry).toBe('picker')
            expect(result.arsRefused).toBe(true)
            expect(
                displayedAddMoneyMethods({
                    pickerMethods: result.pickerMethods,
                    arsRefused: result.arsRefused,
                    pixRefused: result.pixRefused,
                    pixPaused: result.pixPaused,
                })
            ).toEqual(['ars', 'bank', 'crypto'])
        })

        it('a provider-refused Pix rail sets pixRefused for a BR resident without counting as usable or returning', () => {
            const result = resolve({
                firstPaymentAt: null,
                residenceIso2s: ['BR'],
                pixDepositOffered: false,
                pixDepositRouteOpen: false,
                pixProviderRefused: true,
            })
            expect(result.pickerMethods).toEqual(['bank', 'crypto'])
            expect(result.ready.pix).toEqual([])
            expect(result.entry).toBe('picker')
            expect(result.pixRefused).toBe(true)
            expect(
                displayedAddMoneyMethods({
                    pickerMethods: result.pickerMethods,
                    arsRefused: result.arsRefused,
                    pixRefused: result.pixRefused,
                    pixPaused: result.pixPaused,
                })
            ).toEqual(['pix', 'bank', 'crypto'])
        })

        it.each([[['DE']], [['BR']], [[]]])('a user with residence %j gets no row', (residenceIso2s) => {
            const result = resolve({ ...returning, residenceIso2s, arsTopUpOpen: true, readyTopUps: ['ARS'] })
            expect(result.ready.ars).toEqual([])
            expect(result.pickerMethods).not.toContain('ars')
        })
    })

    it('lists Pix separately from bank transfers for a Brazilian resident', () => {
        const result = resolve({
            residenceIso2s: ['BR'],
            readyTopUps: ['BRL', 'BRL'],
            pixDepositOffered: true,
        })
        expect(result).toMatchObject({
            entry: 'drawer',
            ready: { account: [], transfer: [], pix: ['BRL'] },
            pickerMethods: ['pix', 'bank', 'crypto'],
        })
    })

    it('puts Pix first on a Pix deposit route on Avenia (Aleks, 2026-11-12 and 2026-11-14)', () => {
        const result = resolve({ residenceIso2s: ['BR'], readyTopUps: ['USD'], pixDepositOffered: true })
        expect(result.ready.pix).toEqual(['BRL'])
        expect(result.pickerMethods[0]).toBe('pix')
        expect(resolve({ residenceIso2s: ['BR'], pixDepositOffered: true, brazilPaused: true }).ready.pix).toEqual([])
    })

    // review finding 6: Pix leads only on Avenia, and a ready Pix top-up on another route (Manteca)
    // stays on the drawer as before Avenia: it can be the user's only ready fiat method
    it('keeps a ready Pix top-up off a route on Avenia, after the bank row', () => {
        const result = resolve({ residenceIso2s: ['BR'], readyTopUps: ['BRL'] })
        expect(result.ready.pix).toEqual(['BRL'])
        expect(result.pickerMethods).toEqual(['bank', 'pix', 'crypto'])
        const withBank = resolve({ residenceIso2s: ['BR', 'US'], readyTopUps: ['BRL', 'USD'] })
        expect(withBank.pickerMethods).toEqual(['bank', 'pix', 'crypto'])
    })

    it('drops ready Pix when Brazil is paused without hiding an unrelated ready transfer', () => {
        const result = resolve({
            brazilPaused: true,
            residenceIso2s: ['BR'],
            readyTopUps: ['BRL', 'USD'],
        })
        expect(result).toMatchObject({
            entry: 'drawer',
            ready: { account: [], transfer: ['USD'], pix: [] },
            pickerMethods: ['bank', 'crypto'],
        })
    })

    it('keeps the picker for a new resident whose Avenia route is offered before verification', () => {
        const result = resolve({
            residenceIso2s: ['BR'],
            firstPaymentAt: null,
            pixDepositOffered: true,
            pixDepositRouteOpen: true,
        })
        expect(result.entry).toBe('picker')
        expect(result.pickerMethods[0]).toBe('pix')
    })

    it('does not activate Pix for a Brazilian resident without an exact ready Pix rail', () => {
        expect(resolve({ residenceIso2s: ['BR'] })).toMatchObject({
            entry: 'picker',
            ready: { account: [], transfer: [], pix: [] },
        })
    })
})
