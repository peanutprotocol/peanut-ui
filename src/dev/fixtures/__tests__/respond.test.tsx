import { renderHook } from '@testing-library/react'
import { DEMO_USER } from '@/constants/demo-data'
import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'
import { otherWaysRows } from '@/features/deposit-accounts/hubRows'
import { useBankRows } from '@/hooks/useBankRows'
import { clearFixture } from '@/dev/fixtures/active'
import { FIXTURES } from '@/dev/fixtures/registry'
import { featureReport } from '@/dev/fixtures/featureReport'
import { addLiveActivity, fixtureRespond, settleMotion } from '@/dev/fixtures/respond'
import { getDemoBalanceUnits } from '@/utils/demo-balance'
import type { Fixture } from '@/dev/fixtures/types'
import type { IdentityVerification, UserCapabilities } from '@/types/capabilities'

const mockDemoRespond = jest.fn()
let mockCapabilities: UserCapabilities
let mockAuthUser: unknown

jest.mock('@/constants/dev-tools.consts', () => ({ DEV_TOOLS_ENABLED: true }))
jest.mock('@/utils/demo-api', () => ({ demoRespond: (...args: unknown[]) => mockDemoRespond(...args) }))
jest.mock('@/app/actions/clients', () => ({}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ capabilities: mockCapabilities, nextActions: mockCapabilities.nextActions }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockAuthUser }) }))
jest.mock('@/utils/native-platform', () => ({ useHydrationSnapshot: () => null }))

class TestResponse {
    status: number
    constructor(
        private body: unknown,
        init?: { status?: number }
    ) {
        this.status = init?.status ?? 200
    }
    headers = { get: () => 'application/json' }
    get ok() {
        return this.status >= 200 && this.status < 300
    }
    json() {
        return Promise.resolve(typeof this.body === 'string' ? JSON.parse(this.body) : this.body)
    }
}

const originalResponse = global.Response

beforeAll(() => {
    global.Response = TestResponse as unknown as typeof Response
})

afterAll(() => {
    global.Response = originalResponse
})

beforeEach(() => {
    window.history.replaceState({}, '', '/')
    window.sessionStorage.clear()
    mockCapabilities = DEMO_USER.capabilities as UserCapabilities
    mockAuthUser = undefined
    mockDemoRespond.mockResolvedValue(new TestResponse(DEMO_USER))
})

afterEach(() => {
    delete FIXTURES['test-report-synthesis']
    delete FIXTURES['test-duplicate-email']
    delete FIXTURES['test-explicit-report']
    delete FIXTURES['test-delayed-rewards']
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/')
})

function activateFixture(name: string) {
    window.history.replaceState({}, '', `/profile/accounts?__fixture=${name}`)
    window.sessionStorage.setItem('peanut_fixture', name)
}

function addFixture(name: string, fixture: Fixture) {
    FIXTURES[name] = fixture
    activateFixture(name)
}

describe('fixtureRespond capability report', () => {
    it.each(['get-paid-usd-closed-bangladesh', 'get-paid-usd-closed-bangladesh-claim'])(
        '%s carries the paperwork USD refusal into its synthesized report',
        async (name) => {
            activateFixture(name)
            const body = await (await fixtureRespond('/users/me')).json()
            const paperwork = await (await fixtureRespond('/users/kyc/paperwork')).json()
            expect(paperwork.products).toContainEqual(
                expect.objectContaining({ product: 'bridge.usd', available: false })
            )
            expect(body.capabilities.features.bank.accounts.USD).toMatchObject({ state: 'refused' })
            expect(body.capabilities.features.bank.accounts.EUR.state).toBe('action_required')
            expect(body.capabilities.features.bank.accounts.GBP.state).toBe('action_required')
            expect(body.capabilities.features.bank.accounts.MXN.state).toBe('action_required')
        }
    )

    it.each(['qr-pay-identity-missing', 'qr-pay-identity-restart-pending', 'qr-pay-identity-document-missing'])(
        '%s exposes an explicit resolved identity restart and a matching QR action',
        async (name) => {
            activateFixture(name)
            const body = await (await fixtureRespond('/users/me')).json()
            expect(body.capabilities.features.qr).toMatchObject({
                state: 'action_required',
                action: 'restart-identity',
            })
            const qr = body.capabilities.rails.find((rail: { id: string }) => rail.id === 'manteca.pix_br')
            expect(qr.resolved).toMatchObject({
                status: 'fixable',
                blocking: { selfHealable: true, selfHealKind: 'restart-identity' },
                nextAction: { kind: 'restart-identity' },
            })
        }
    )

    it('preserves capability restriction metadata in report synthesis', async () => {
        const restriction = {
            code: 'manteca_us_nationality',
            affectedRailIds: ['manteca.pix_br'],
            userMessage: 'This identity cannot use this provider.',
        }
        addFixture('test-report-synthesis', {
            route: '/profile/accounts',
            about: 'Synthetic restricted identity metadata fixture',
            responses: {
                'GET /users/me': {
                    capabilities: { rails: [], nextActions: [], restrictions: [restriction] },
                    identityVerification: { status: 'verified' },
                    residence: { declared: 'BR', verified: null },
                },
            },
        })
        const body = await (await fixtureRespond('/users/me')).json()
        expect(body.capabilities.restrictions).toEqual([restriction])
        expect(body.capabilities.features.local.accounts.BRL).toMatchObject({ state: 'refused' })
    })

    it.each(['withdraw-brazil-paused'])(
        '%s supplies the Brazil residence used by the pause and capability report',
        async (name) => {
            activateFixture(name)
            const body = await (await fixtureRespond('/users/me')).json()

            expect(body.residence.verified.country).toBe('BR')
            expect(body.residence.secondaryDeclaredCountry).toBeNull()
            expect(body.capabilities.features).toEqual(
                featureReport({
                    rails: body.capabilities.rails,
                    nextActions: body.capabilities.nextActions,
                    identity: body.identityVerification,
                    residence: 'BR',
                })
            )
            // the router pauses the pay route; the app reads the route, not the switch
            expect(body.capabilities.routes).toEqual([expect.objectContaining({ operation: 'pay', state: 'paused' })])
        }
    )

    it('builds a report from merged rails, actions, identity refusal and verified residence', async () => {
        expect(DEMO_USER.capabilities!.features).toBeDefined()
        const fixture: Fixture = {
            route: '/profile/accounts',
            about: 'Synthetic report synthesis acceptance fixture',
            responses: {
                'GET /users/me': {
                    capabilities: {
                        rails: [
                            {
                                id: 'bridge.ach_us',
                                provider: 'bridge',
                                method: 'ACH_US',
                                channel: 'bank',
                                country: 'US',
                                currency: 'USD',
                                status: 'enabled',
                            },
                        ],
                        nextActions: [{ key: 'identity:review', kind: 'wait', purpose: 'identity-review' }],
                    },
                    identityVerification: {
                        status: 'failed',
                        reason: { code: 'document_rejected', userMessage: 'Synthetic refusal' },
                        rejectLabels: ['proof_of_address'],
                    },
                    residence: { declared: { country: 'PT' }, verified: { country: 'AR' } },
                },
            },
        }
        addFixture('test-report-synthesis', fixture)

        const response = await fixtureRespond('/users/me')
        const body = (await response.json()) as {
            capabilities: UserCapabilities
            identityVerification: IdentityVerification
        }
        const expected = featureReport({
            rails: body.capabilities.rails,
            nextActions: body.capabilities.nextActions,
            identity: body.identityVerification,
            residence: 'AR',
        })

        expect(body.capabilities.features).toEqual(expected)
        expect(body.capabilities.features).not.toEqual(DEMO_USER.capabilities!.features)
    })

    it('forwards duplicate-email rejection labels when no rail is enabled', async () => {
        addFixture('test-duplicate-email', {
            route: '/profile/accounts',
            about: 'Synthetic duplicate-email acceptance fixture',
            responses: {
                'GET /users/me': {
                    capabilities: { rails: [], nextActions: [] },
                    identityVerification: {
                        status: 'action_required',
                        reason: { code: 'identity_document_insufficient', userMessage: 'Synthetic identity action' },
                        rejectLabels: ['DUPLICATE_EMAIL'],
                    },
                    residence: { declared: { country: 'PT' }, verified: null },
                },
            },
        })

        const response = await fixtureRespond('/users/me')
        const body = (await response.json()) as { capabilities: UserCapabilities }

        expect(body.capabilities.features?.bank?.accounts.USD).toMatchObject({
            state: 'refused',
            reason: 'duplicate_account',
        })
    })

    it('rebuilds the merged report even when the fixture has no users/me override', async () => {
        addFixture('test-report-synthesis', { route: '/profile/accounts', about: 'Synthetic baseline-only fixture' })
        mockDemoRespond.mockResolvedValue(
            new TestResponse({
                ...DEMO_USER,
                capabilities: { ...DEMO_USER.capabilities, rails: [], nextActions: [] },
                identityVerification: { status: 'not_started' },
                residence: null,
            })
        )

        const response = await fixtureRespond('/users/me')
        const body = (await response.json()) as { capabilities: UserCapabilities }

        expect(body.capabilities.features?.bank.accounts.USD).toEqual({ state: 'action_required', action: 'verify' })
    })

    // the demo user lives in Brazil: its routes must not answer for a fixture that describes another user
    it("keeps the demo's Brazil routes out of a fixture with its own capability block, unless it states routes", async () => {
        addFixture('test-report-synthesis', {
            route: '/profile/accounts',
            about: 'Own capabilities, no routes',
            responses: { 'GET /users/me': { capabilities: { rails: [], nextActions: [], restrictions: [] } } },
        })
        expect(
            ((await (await fixtureRespond('/users/me')).json()) as { capabilities: UserCapabilities }).capabilities
                .routes
        ).toEqual([])

        activateFixture('pix-manteca-withdraw-review')
        const manteca = (await (await fixtureRespond('/users/me')).json()) as { capabilities: UserCapabilities }
        expect(manteca.capabilities.routes?.map((route) => route.provider)).toEqual(['manteca', 'manteca', 'manteca'])

        activateFixture('pix-deposit-amount')
        const avenia = (await (await fixtureRespond('/users/me')).json()) as { capabilities: UserCapabilities }
        expect(avenia.capabilities.routes?.[0]).toMatchObject({ provider: 'avenia', limits: { minAmount: '20' } })
    })

    it('answers a signed-out fixture with its null user instead of building a report', async () => {
        activateFixture('guest-invite')

        const response = await fixtureRespond('/users/me')

        expect(await response.json()).toBeNull()
    })

    it('preserves an explicit fixture report instead of synthesizing over it', async () => {
        const explicitReport = {
            qr: { state: 'pending' },
            local: { state: 'on', accounts: { BRL: { state: 'on' }, ARS: { state: 'on' } } },
            bank: {
                state: 'on',
                accounts: {
                    EUR: { state: 'on' },
                    GBP: { state: 'on' },
                    MXN: { state: 'on' },
                    USD: { state: 'pending' },
                },
            },
            card: { state: 'on' },
        }
        addFixture('test-explicit-report', {
            route: '/profile/accounts',
            about: 'Synthetic explicit report acceptance fixture',
            responses: { 'GET /users/me': { capabilities: { features: explicitReport } } },
        })

        const response = await fixtureRespond('/users/me')
        const body = (await response.json()) as { capabilities: UserCapabilities }

        expect(body.capabilities.features?.qr?.state).toBe('pending')
        expect(body.capabilities.features?.bank).toEqual(explicitReport.bank)
    })

    // The i18n-overflow gate on ui#4198: a report naming one feature replaced the
    // whole demo report, and every screen reading another feature crashed.
    it.each(['feature-activation-local-on', 'feature-activation-bank-ready'])(
        '%s keeps the features it does not name and its own entries whole',
        async (name) => {
            activateFixture(name)
            const body = (await (await fixtureRespond('/users/me')).json()) as { capabilities: UserCapabilities }
            const features = body.capabilities.features!
            const named = name.includes('-local-') ? 'local' : 'bank'
            const other = named === 'local' ? 'bank' : 'local'
            expect(features[other]).toEqual(DEMO_USER.capabilities!.features![other])
            expect(features.qr).toEqual(DEMO_USER.capabilities!.features!.qr)
            expect(features.card).toEqual(DEMO_USER.capabilities!.features!.card)
            const account = named === 'local' ? 'ARS' : 'EUR'
            expect(features[named].accounts[account]).toEqual(
                name.endsWith('-on') ? { state: 'on' } : { state: 'ready', action: 'activate' }
            )
        }
    )

    it('feeds the active profile accounts fixture into the bank rows and keeps USD after answered-open filtering', async () => {
        expect(DEV_TOOLS_ENABLED).toBe(true)
        expect(FIXTURES['profile-accounts'].route).toBe('/settings/verification?verification=accounts')
        activateFixture('profile-accounts')

        const response = await fixtureRespond('/users/me')
        const body = (await response.json()) as {
            user: Record<string, unknown>
            residence?: Record<string, unknown>
            capabilities: UserCapabilities
        }
        mockCapabilities = body.capabilities
        mockAuthUser = { user: body.user, residence: body.residence }

        const { result } = renderHook(() => useBankRows())
        const usd = result.current.rows.find((row) => row.labelKey === 'usd')
        const otherWays = otherWaysRows(result.current.rows, new Set(['EUR']), new Set(['ACH_US']))

        expect(body.capabilities.features?.bank?.accounts.USD).toEqual({ state: 'on' })
        expect(usd).toMatchObject({ chip: 'active' })
        expect(otherWays.some((row) => row.labelKey === 'usd')).toBe(true)
    })
})

describe('fixtureRespond sequences', () => {
    afterEach(clearFixture)

    it('quotes the amount the bank transfer will show on the receipt', async () => {
        activateFixture('add-money-bank-transfer-received')
        const quote = await fixtureRespond('/bridge/onramp/quote?accountType=iban')
        const rate = await fixtureRespond('/bridge/exchange-rate?accountType=iban')
        expect(quote.ok && rate.ok).toBe(true)
        const { netRate, peanutFee } = await quote.json()
        const { buy_rate } = await rate.json()
        const { transferId, depositInstructions } = await (
            await fixtureRespond('/bridge/onramp/create', { method: 'POST' })
        ).json()
        const entry = await (await fixtureRespond(`/history/${transferId}`)).json()
        expect(peanutFee).toBe('0.0000')
        expect((Number(depositInstructions.amount) * Number(netRate)).toFixed(2)).toBe(entry.amount)
        expect((Number(depositInstructions.amount) / Number(buy_rate)).toFixed(2)).toBe(entry.amount)
    })

    it('answers a polled route in turn, then repeats the last answer', async () => {
        activateFixture('add-money-bank-transfer-received')
        const path = '/history/fixture-onramp-eur'
        const statuses = []
        for (let turn = 0; turn < 3; turn++) statuses.push((await (await fixtureRespond(path)).json()).status)
        expect(statuses).toEqual(['AWAITING_FUNDS', 'PAYMENT_PROCESSED', 'PAYMENT_PROCESSED'])
    })

    it('plays the sequence from the start again when the fixture is turned off and reopened', async () => {
        const name = 'add-money-bank-transfer-received'
        const path = '/history/fixture-onramp-eur'
        const status = async () => (await (await fixtureRespond(path)).json()).status
        window.history.replaceState({}, '', `/add-money?__fixture=${name}`)
        await status()
        expect(await status()).toBe('PAYMENT_PROCESSED')

        window.history.replaceState({}, '', '/add-money?__fixture=off')
        await fixtureRespond('/users/me')
        window.history.replaceState({}, '', `/add-money?__fixture=${name}`)
        expect(await status()).toBe('AWAITING_FUNDS')
    })
})

describe('fixtureRespond delays', () => {
    it('holds a delayed answer back for its milliseconds, and only that one', async () => {
        jest.useFakeTimers()
        try {
            addFixture('test-delayed-rewards', {
                route: '/home',
                about: 'test',
                delays: { 'GET /rewards': 1500 },
            })
            let answered = false
            const rewards = fixtureRespond('/rewards').then(() => (answered = true))
            await expect(fixtureRespond('/users/me')).resolves.toBeDefined()
            await jest.advanceTimersByTimeAsync(1499)
            expect(answered).toBe(false)
            await jest.advanceTimersByTimeAsync(1)
            await rewards
            expect(answered).toBe(true)
        } finally {
            jest.useRealTimers()
        }
    })
})

describe('motion fixtures', () => {
    it('opens another review on Pay without a personal Pix key in the URL', async () => {
        activateFixture('motion-confirm')
        mockDemoRespond.mockResolvedValue(new TestResponse({}))
        expect(FIXTURES['motion-confirm'].route).toMatch(/-DEMO$/)
        const locked = await fixtureRespond('/manteca/qr-payment/init', { method: 'POST' })
        expect((await locked.json()).unsettledPayeePayment).toMatchObject({ currency: 'BRL', amount: '21.00' })
    })

    it('keeps interactive deposits and card charges in this demo, with distinct rows and receipts', async () => {
        activateFixture('motion-tour')
        expect(addLiveActivity('deposit')).toBe(false)
        activateFixture('motion-live')
        const history = async () => (await (await fixtureRespond('/users/history?limit=5')).json()).entries
        await history()
        expect(getDemoBalanceUnits()).toBe(186750000n)
        expect(addLiveActivity('deposit')).toBe(true)
        const [credit] = await history()
        expect(getDemoBalanceUnits()).toBe(211070000n)
        expect(credit).toMatchObject({ status: 'PAYMENT_PROCESSED', amount: '24.32' })
        expect(addLiveActivity('charge')).toBe(true)
        expect(addLiveActivity('charge')).toBe(true)
        const [second, first, deposit] = await history()
        expect(getDemoBalanceUnits()).toBe(202070000n)
        expect(deposit).toEqual(credit)
        expect(first.uuid).not.toEqual(second.uuid)
        expect(first.extraData.merchantName).toBe('Corner Coffee')
        expect(await (await fixtureRespond('/history/' + second.uuid)).json()).toEqual(second)
        activateFixture('motion-tour')
        mockDemoRespond.mockResolvedValue(new TestResponse({ entries: [], hasMore: false }))
        expect(await history()).toEqual([])
        expect(getDemoBalanceUnits()).toBe(186750000n)
    })

    it.each([
        ['motion-deposit', 211070000n, '24.32'],
        ['motion-payment', 168250000n, '18.50'],
    ] as const)('%s keeps one matching Activity row through background reads', async (name, balance, amount) => {
        activateFixture(name)
        mockDemoRespond.mockResolvedValue(new TestResponse({ entries: [], hasMore: false }))
        const history = async () => (await (await fixtureRespond('/users/history?limit=5')).json()).entries
        expect(await history()).toEqual([])
        expect(getDemoBalanceUnits()).toBe(186750000n)
        settleMotion(name)
        settleMotion(name)
        await fixtureRespond('/rewards')
        const rows = await history()
        expect(getDemoBalanceUnits()).toBe(balance)
        expect(rows[0]).toMatchObject({ uuid: name, amount })
        expect(rows.filter((row: { uuid: string }) => row.uuid === name)).toHaveLength(1)
        expect(await (await fixtureRespond(`/history/${name}`)).json()).toEqual(rows[0])
    })
})
