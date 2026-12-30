/**
 * @jest-environment node
 */
// node env: the WebView's global Response/Request are natively present in Node
// but stripped by jsdom. demo-api uses only web-standard APIs, so node is faithful.
import { REQUIRED_API_CONTRACTS } from '@/utils/api-contracts'
import { openApiDecoder } from '@/utils/api-decode'
import { demoRespond } from '@/utils/demo-api'
import { DEMO_CONTACTS, DEMO_HISTORY_ENTRIES, DEMO_USER } from '@/constants/demo-data'
import { PEANUT_API_URL } from '@/constants/general.consts'
import { parseResidenceRestrictionSets, setServerResidenceRestrictionSets } from '@/utils/residence-restriction-sets'
import { DEMO_RESIDENCE_RESTRICTIONS } from '@/utils/demo-kyc'
import { KYC_INTENTS_BY_COUNTRY } from '@/test-utils/kycIntents.fixture'
import openapi from '@/types/api.openapi.json'
import { parseUsdPayoutRailFees } from '@/services/usd-payout-rail-fees'

// The web-safe test requires @/utils/demo → general.utils → app/actions/clients, whose
// module-scope viem clients start 60s RPC-ranking timers (fallback rank) that keep the
// Jest worker alive → "force exited" warning. Nothing here needs the clients.
jest.mock('@/app/actions/clients', () => ({}))

// The web-safe test requires @/utils/demo → general.utils → app/actions/clients, whose
// module-scope viem clients start 60s RPC-ranking timers (fallback rank) that keep the
// Jest worker alive → "force exited" warning. Nothing here needs the clients.

const body = async (path: string, options?: RequestInit) => {
    const res = await demoRespond(path, options)
    return { res, data: await res.json() }
}

describe('demoRespond — routing', () => {
    it('bounds and forwards the shared FX passthrough', async () => {
        const originalFetch = global.fetch
        global.fetch = jest.fn().mockResolvedValue(
            new Response(JSON.stringify({ rate: '1' }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            })
        )

        try {
            const { data } = await body('/fx/rate?from=USD&to=USD')

            expect(data).toEqual({ rate: '1' })
            expect(global.fetch).toHaveBeenCalledWith(
                `${PEANUT_API_URL}/fx/rate?from=USD&to=USD`,
                expect.objectContaining({ signal: expect.any(AbortSignal) })
            )
        } finally {
            global.fetch = originalFetch
        }
    })

    it('returns the synthetic user for GET /users/me', async () => {
        const { res, data } = await body('/users/me')
        expect(res.status).toBe(200)
        expect(res.headers.get('content-type')).toBe('application/json')
        expect(data.user.username).toBe(DEMO_USER.user.username)
        expect(data.residence).toMatchObject({
            verified: null,
            declared: { country: 'BR', status: 'UNVERIFIED', secondCountry: null },
            secondaryDeclaredCountry: null,
        })
    })

    it('answers the verified-address read the bank form makes on open, even in strict capture mode', async () => {
        // The form asks for it the moment it opens with "this account is mine"
        // ticked. Unmapped, strict mode throws and the screen-capture harness
        // fails the screen ("Missing synthetic responses").
        const res = await demoRespond('/users/me/verified-address', { method: 'GET' }, { offline: true, strict: true })
        expect(res.status).toBe(200)
        // Nothing to prefill, so the form asks — no synthetic address is served.
        expect(await res.json()).toEqual({})
    })

    it('answers the avatar art map with an empty map in strict capture mode', async () => {
        // every UserAvatar reads it; unmapped, strict mode fails every screen with an avatar
        const res = await demoRespond('/avatars/art', { method: 'GET' }, { offline: true, strict: true })
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({})
    })

    it('answers the attention read with an empty ranking in strict capture mode', async () => {
        // the attention manager reads it on every authed screen; unmapped, strict mode fails them all
        const res = await demoRespond('/users/me/attention', { method: 'GET' }, { offline: true, strict: true })
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ version: 1, ranking: [], verdicts: {}, nextAsk: null })
    })

    // the information request flow reads and sends these; unmapped, strict mode fails its fixtures (TASK-25645)
    it('answers the information request routes in strict capture mode', async () => {
        const read = await demoRespond(
            '/users/information-requests/req-1',
            { method: 'GET' },
            { offline: true, strict: true }
        )
        expect(read.status).toBe(200)
        expect(await read.json()).toMatchObject({ id: 'req-1', state: 'in_review', items: [] })
        const sent = await demoRespond(
            '/users/information-requests/req-1/answers',
            { method: 'POST', body: new FormData() },
            { offline: true, strict: true }
        )
        expect(sent.status).toBe(200)
        expect(await sent.json()).toEqual({ status: 'accepted' })
    })

    // Manteca in-app limit-increase routes (TASK-26141); strict capture mode must answer both
    it('answers the Manteca limit-increase routes in strict capture mode', async () => {
        const read = await demoRespond(
            '/users/manteca/limit-increase?geo=AR',
            { method: 'GET' },
            { offline: true, strict: true }
        )
        expect(read.status).toBe(200)
        expect(await read.json()).toMatchObject({
            featureEnabled: false,
            eligible: false,
            geo: 'AR',
            request: null,
        })
        const sent = await demoRespond(
            '/users/manteca/limit-increase',
            { method: 'POST', body: new FormData() },
            { offline: true, strict: true }
        )
        expect(sent.status).toBe(200)
        expect(await sent.json()).toEqual({ id: 'demo-limit-increase-1', status: 'PENDING_REVIEW' })
    })

    it('answers the kill-switch read with an empty map in strict capture mode', async () => {
        // the app reads it on start; unmapped, strict mode fails every screen
        const res = await demoRespond('/config/kill-switches', { method: 'GET' }, { offline: true, strict: true })
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({})
    })

    // Both are called by /qr-pay for a PIX key, and the screen-capture harness
    // runs strict: an unmapped route fails the qr-pay-pix-key-owner fixture.
    it('answers the PIX key owner lookup in strict capture mode', async () => {
        const res = await demoRespond(
            '/manteca/pix-key/owner',
            { method: 'POST', body: JSON.stringify({ pixKey: 'maria@silva.com.br' }) },
            { offline: true, strict: true }
        )
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ name: 'DEMO RECIPIENT', legalIdMasked: null })
    })

    // The Pix screens call these; the screen-capture harness runs strict, so an
    // unmapped route would fail the pix-* fixtures on the dev Screen library run.
    it.each([
        ['GET', '/pix/deposit/rules', { minAmountBrl: '20', blockedBanks: [] }],
        ['GET', '/pix/deposit/demo-pix-deposit', { status: 'AWAITING_USER_ACTION', pixReceived: false }],
        ['POST', '/pix/key', { ownAccount: true, blocked: false }],
        ['POST', '/pix/withdraw/preview', { provider: 'Avenia', ownAccount: true }],
        ['GET', '/pix/withdraw/demo-pix-withdraw', { state: 'paid', selfPay: false, perk: null }],
    ])('answers %s %s in strict capture mode', async (method, path, expected) => {
        const res = await demoRespond(path, { method }, { offline: true, strict: true })
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject(expected)
    })

    // The owner's ruling of 15 Nov: R$5 to withdraw or send to a Pix key; adding money stays at R$20
    it.each([
        ['withdraw', '5'],
        ['deposit', '20'],
    ])('names the %s minimum on the Pix route and in the quote: R$%s', async (operation, minimum) => {
        const me = await (await demoRespond('/users/me', { method: 'GET' }, { offline: true, strict: true })).json()
        const route = me.capabilities.routes.find(
            (r: { operation: string; method: string }) => r.operation === operation && r.method === 'PIX_BR'
        )
        expect(route.limits.minAmount).toBe(minimum)
        const quote = await demoRespond(
            `/pix/quote?operation=${operation}&amountBrl=100`,
            { method: 'GET' },
            {
                offline: true,
                strict: true,
            }
        )
        expect(await quote.json()).toMatchObject({ operation, minAmountBrl: minimum })
    })

    // The QR flow reads the payment's reward from this answer; the snapshot makes `perk` required
    // (null until the reward is issued), so the demo answer carries every field the snapshot names.
    it('answers the Pix payment read with every field the API snapshot requires', async () => {
        const schema = openapi.paths['/pix/pay/{intentId}'].get.responses['200'].content['application/json']
            .schema as unknown as { required: string[] }
        const res = await demoRespond('/pix/pay/demo-pix-pay', { method: 'GET' }, { offline: true, strict: true })
        expect(res.status).toBe(200)
        const data = await res.json()
        expect(schema.required).toContain('perk')
        for (const field of schema.required) expect(data).toHaveProperty(field)
    })

    it('answers the card markup read with "nothing to compare" in strict capture mode', async () => {
        const res = await demoRespond(
            '/fx/card-markup?currency=BRL',
            { method: 'GET' },
            { offline: true, strict: true }
        )
        expect(res.status).toBe(404)
    })

    // The request receipt and the created screen read this once the requester
    // shares bank details. Unmapped, the strict capture harness fails both
    // fixture screens (dev Screen library, 2026-10-16).
    it('answers the request deposit-instructions read in strict capture mode', async () => {
        const res = await demoRespond(
            '/requests/demo-request/deposit-instructions',
            { method: 'GET' },
            { offline: true, strict: true }
        )
        expect(res.status).toBe(200)
        const data = await res.json()
        expect(data.paymentReference).toBe('demo-req')
        expect(data.depositAccount.currency).toBe('EUR')
    })

    it('only advertises badges with live unlock paths in the demo catalog', async () => {
        const { data } = await body('/badge/catalog')
        const codes = data.badges.map(({ code }: { code: string }) => code)

        expect(codes).toEqual(expect.arrayContaining(['CARD_FIRST_SWIPE', 'CARD_SPENT_1K', 'ENS', 'TRON']))
        // campaign links still award these, but they are not earnable (Hugo, 2026-09-25)
        expect(codes).not.toContain('SURF_UP')
        expect(codes).not.toEqual(
            expect.arrayContaining(['FIRST_INVITE', 'SECOND_INVITE', 'VERIFIED', 'OG_2025_10_12'])
        )
        // every account holds BETA_TESTER from sign-up, so the API does not list it as earnable
        expect(codes).not.toContain('BETA_TESTER')
        expect(data.badges.every(({ earnable }: { earnable: boolean }) => earnable)).toBe(true)
    })

    it('returns populated contacts for GET /users/contacts', async () => {
        const { data } = await body('/users/contacts?limit=20&offset=0')
        expect(data.contacts).toHaveLength(DEMO_CONTACTS.length)
        expect(data.total).toBe(DEMO_CONTACTS.length)
        expect(data.hasMore).toBe(false)
    })

    it('ignores the query string when matching', async () => {
        const { data } = await body('/users/history?cursor=abc&limit=50')
        expect(data.entries).toHaveLength(DEMO_HISTORY_ENTRIES.length)
        expect(data.hasMore).toBe(false)
    })

    it('extracts path params for GET /requests/:uuid', async () => {
        const { data } = await body('/requests/req-123')
        expect(data.uuid).toBe('req-123')
    })

    it('echoes the requested amount back on POST /requests', async () => {
        const { data } = await body('/requests', {
            method: 'POST',
            body: JSON.stringify({ tokenAmount: '42.50' }),
        })
        expect(data.tokenAmount).toBe('42.50')
    })

    it('treats GET /requests (search) as "none found" via 404', async () => {
        const { res } = await body('/requests?recipient=demo')
        expect(res.status).toBe(404)
    })

    it('returns a terminal claim status for the optimistic-claim poll', async () => {
        const { res, data } = await body('/send-links/demo-pubkey/status?c=42161&v=v4.4&i=0')

        expect(res.status).toBe(200)
        expect(data).toMatchObject({ pubKey: 'demo-pubkey', status: 'CLAIMED' })
    })

    it('returns a believable off-ramp success for POST /bridge/offramp/create', async () => {
        const { data } = await body('/bridge/offramp/create', { method: 'POST', body: '{}' })
        expect(data.transferId).toBeTruthy()
        expect(data.depositInstructions.toAddress).toBeTruthy()
    })

    it('routes by method — DELETE cancel returns success', async () => {
        const { data } = await body('/bridge/onramp/t1/cancel', { method: 'DELETE' })
        expect(data.success).toBe(true)
    })

    it('stamps activationCelebratedAt after dismiss so the unlock modal shows once', async () => {
        // first load: not yet celebrated → home opens the "You're unlocked" modal
        const before = await body('/users/me')
        expect(before.data.user.activationCelebratedAt).toBeFalsy()

        // dismissing the modal PATCHes the user with dismissActivationCelebration
        await body('/update-user', {
            method: 'POST',
            body: JSON.stringify({ username: 'demo', dismissActivationCelebration: true }),
        })

        // subsequent loads report it stamped → the modal stays dismissed
        const after = await body('/users/me')
        expect(after.data.user.activationCelebratedAt).toBeTruthy()
    })

    it('keeps the picked avatar between update-user and users/me, null clears it', async () => {
        // a pick made through the picker (TASK-22142) must survive the refetch
        // that follows it, or the tile snaps back to the initial in demo mode
        expect((await body('/users/me')).data.user.avatarKey).toBeNull()

        await body('/update-user', {
            method: 'POST',
            body: JSON.stringify({ username: 'demo', avatarKey: 'basic.frog' }),
        })
        expect((await body('/users/me')).data.user.avatarKey).toBe('basic.frog')

        // a body without the field leaves the pick alone, as the API does
        await body('/update-user', { method: 'POST', body: JSON.stringify({ username: 'demo', showFullName: true }) })
        expect((await body('/users/me')).data.user.avatarKey).toBe('basic.frog')

        await body('/update-user', { method: 'POST', body: JSON.stringify({ username: 'demo', avatarKey: null }) })
        expect((await body('/users/me')).data.user.avatarKey).toBeNull()
    })

    it('persists the celebration stamp across cold starts via localStorage', async () => {
        // in-memory-only state re-showed the modal on every demo launch; a fresh
        // module registry per isolateModules block simulates the cold start
        const store: Record<string, string> = {}
        ;(globalThis as { window?: unknown }).window = {
            localStorage: {
                getItem: (k: string) => store[k] ?? null,
                setItem: (k: string, v: string) => {
                    store[k] = v
                },
            },
        }
        try {
            await jest.isolateModulesAsync(async () => {
                const { demoRespond: freshRespond } = await import('@/utils/demo-api')
                await freshRespond('/update-user', {
                    method: 'POST',
                    body: JSON.stringify({ username: 'demo', dismissActivationCelebration: true }),
                })
            })
            await jest.isolateModulesAsync(async () => {
                const { demoRespond: freshRespond } = await import('@/utils/demo-api')
                const data = await (await freshRespond('/users/me')).json()
                expect(data.user.activationCelebratedAt).toBeTruthy()
            })
        } finally {
            delete (globalThis as { window?: unknown }).window
        }
    })
})

describe('demoRespond — rain card overview', () => {
    it('returns a full RainCardOverview shape (useRainCardOverview derefs .status, cardState derefs .cards)', async () => {
        const { res, data } = await body('/rain/cards')
        expect(res.status).toBe(200)
        expect(data.status.hasApplication).toBe(false)
        expect(data.balance).toBeNull()
        expect(Array.isArray(data.cards)).toBe(true)
    })
})

describe('demoRespond — shape-aware fallback (never throws on undefined.map)', () => {
    it('returns [] for an unmatched collection-ish path', async () => {
        const { res, data } = await body('/something/payments')
        expect(res.status).toBe(200)
        expect(Array.isArray(data)).toBe(true)
    })

    it('returns {} for an unmatched object path', async () => {
        const { data } = await body('/totally/unknown/thing')
        expect(Array.isArray(data)).toBe(false)
        expect(typeof data).toBe('object')
    })

    it('rewards endpoint returns an array (consumer maps over it)', async () => {
        const { data } = await body('/users/demo-user/rewards')
        expect(Array.isArray(data)).toBe(true)
    })

    it.each([undefined, { offline: true, strict: true }])(
        'answers GET /rewards with a schema-valid v3 payload in mode %p',
        async (capture) => {
            const res = await demoRespond('/rewards', { method: 'GET' }, capture)
            expect(res.status).toBe(200)
            const data = await res.json()
            expect(data.rewardsV3Screen).toBe(true)
            expect(openApiDecoder('GET /rewards').decode(data)).toMatchObject({ ok: true })
        }
    )

    it('invite-graph endpoints return an object with array fields (InvitesGraph derefs .nodes.length)', async () => {
        for (const path of ['/invites/user-graph', '/invites/graph']) {
            const { data } = await body(path)
            expect(Array.isArray(data)).toBe(false)
            expect(Array.isArray(data.nodes)).toBe(true)
            expect(Array.isArray(data.edges)).toBe(true)
            expect(typeof data.stats?.totalNodes).toBe('number')
        }
    })

    it('POST /charges returns a TCharge with data.id (withdraw "Failed to create charge")', async () => {
        const { data } = await body('/charges', { method: 'POST' })
        expect(data.data?.id).toBeTruthy()
        expect(Array.isArray(data.warnings)).toBe(true)
    })

    it('GET /request-charges/:id returns a usable charge with requestLink.recipientAddress', async () => {
        const { data } = await body('/request-charges/demo-charge')
        expect(data.requestLink?.recipientAddress).toBeTruthy()
        expect(data.uuid).toBe('demo-charge')
    })

    it('POST /rhino/deposit returns a deposit address (add-money crypto network crash)', async () => {
        const { data } = await body('/rhino/deposit', { method: 'POST' })
        expect(data.depositAddress).toBeTruthy()
        expect(typeof data.minDepositLimitUsd).toBe('number')
        expect(Array.isArray(data.supportedChains)).toBe(true)
    })

    it('GET /ens/:name resolves to an address (so ENS sends complete in demo)', async () => {
        const { data } = await body('/ens/vitalik.eth')
        expect(data.address).toMatch(/^0x[a-fA-F0-9]{40}$/)
    })

    it('charge store carries the real amount + a random tx hash through to the receipt', async () => {
        // create a charge for $10 (as the send flow does)
        const { data: charge } = await body('/charges', {
            method: 'POST',
            body: JSON.stringify({
                local_price: { amount: '10', currency: 'USD' },
                requestProps: { tokenAmount: '10' },
            }),
        })
        const id = charge.data.id
        expect(id).toBeTruthy()

        // receipt fetches the charge → real amount, not 0; not the fixed 2026-01-01 date
        const { data: rc } = await body(`/request-charges/${id}`)
        expect(rc.tokenAmount).toBe('10')
        expect(rc.currencyAmount).toBe('10')
        expect(rc.createdAt).not.toBe('2026-01-01T00:00:00.000Z')

        // payment record → random tx hash (not 0xdede), and same amount
        const { data: pay } = await body(`/charges/${id}/payments`, { method: 'POST' })
        expect(pay.payerTransactionHash).toMatch(/^0x[a-f0-9]{64}$/)
        expect(pay.payerTransactionHash).not.toBe('0xdede')
        expect(pay.requestCharge.tokenAmount).toBe('10')
    })
})

describe('demo mode is server-inert', () => {
    afterEach(() => {
        jest.resetModules()
        jest.dontMock('@/utils/capacitor')
    })

    it('isDemoMode() is false without a browser, even when enabled', () => {
        jest.resetModules()
        jest.doMock('@/utils/capacitor', () => ({ isCapacitor: () => false }))
        const { isDemoMode, enableDemoMode } = require('@/utils/demo')
        enableDemoMode()
        expect(isDemoMode()).toBe(false)
    })
})

describe('demoRespond — card application', () => {
    it('walks apply → terms → pending like the real contract', async () => {
        const before = await body('/rain/cards')
        expect(before.data.status.hasApplication).toBe(false)

        const ask = await body('/rain/cards', { method: 'POST', body: JSON.stringify({ termsAccepted: false }) })
        expect(ask.data.status).toBe('terms-required')

        const accept = await body('/rain/cards', { method: 'POST', body: JSON.stringify({ termsAccepted: true }) })
        expect(accept.data.status).toBe('pending')

        const after = await body('/rain/cards')
        expect(after.data.status).toEqual({ hasApplication: true, railStatus: 'PENDING' })
    })
})

describe('demoRespond — USD payout fee table (PEANUT-UI-V2F)', () => {
    it('answers a table the action accepts, offline included', async () => {
        const res = await demoRespond('/bridge/offramp/rail-fees', { method: 'GET' }, { offline: true, strict: true })
        expect(res.status).toBe(200)
        const table = parseUsdPayoutRailFees(await res.json())
        expect(table?.rails).toEqual([
            { rail: 'ach', feeUsd: '0.00', railFeeUsd: '0.00', smallPayoutFeeUsd: '0.00', minimumUsd: '1.00' },
            { rail: 'ach_same_day', feeUsd: '0.00', railFeeUsd: '0.00', smallPayoutFeeUsd: '0.00', minimumUsd: '1.00' },
            { rail: 'wire', feeUsd: '20.00', railFeeUsd: '20.00', smallPayoutFeeUsd: '0.00', minimumUsd: '21.00' },
        ])
    })

    it.each([
        ['bankReceives=100', { bankReceivesUsd: '100.00', totalUsd: '120.00' }],
        ['amountUsd=100', { bankReceivesUsd: '80.00', totalUsd: '100.00' }],
    ])('prices a wire for %s', async (query, wire) => {
        const res = await demoRespond(`/bridge/offramp/rail-fees?${query}`, { method: 'GET' })
        expect(parseUsdPayoutRailFees(await res.json())?.rails[2]).toMatchObject(wire)
    })
})

describe('demoRespond — withdraw quote (TASK-23054)', () => {
    it('answers the typed bank amount at a synthetic 1:1 rate, offline included', async () => {
        const res = await demoRespond(
            '/bridge/offramp/quote?destinationCurrency=eur&destinationAmount=50',
            { method: 'GET' },
            { offline: true, strict: true }
        )
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ destinationCurrency: 'eur', rate: '1', sourceAmount: '50' })
    })

    it('answers only the rate before an amount is typed', async () => {
        const res = await demoRespond('/bridge/offramp/quote?destinationCurrency=gbp', { method: 'GET' })
        const body = await res.json()
        expect(body.rate).toBe('1')
        expect(body.sourceAmount).toBeUndefined()
    })
})

const strict = (path: string, options: RequestInit = { method: 'GET' }) =>
    demoRespond(path, options, { offline: true, strict: true })

// The KYC rework's reads: unmapped, the strict
// capture harness failed every Home, verification and setup screen.
describe('demoRespond — KYC reads in strict capture mode', () => {
    it('keeps the verified demo user on today’s flow with no open attempt', async () => {
        const plan = await (await strict('/users/kyc/plan')).json()
        expect(plan).toMatchObject({ available: false, flow: null, needs: [], activeAttemptId: null, routes: [] })
        const questions = await (await strict('/users/kyc/questions?feature=card')).json()
        expect(questions).toMatchObject({ available: false, steps: [], firstUnanswered: null, needs: [] })
    })

    it('answers an approved identity whose status needs no refresh', async () => {
        const profile = await (await strict('/users/kyc/profile')).json()
        expect(profile.identity.canonicalStatus).toBe('APPROVED')
        expect(profile.attempts).toEqual([])
        const refresh = await strict('/users/kyc/identity/refresh', { method: 'POST', body: '{}' })
        expect(await refresh.json()).toEqual({ status: null })
    })

    it('reopens no identity session for the verified user', async () => {
        const res = await strict('/users/kyc/attempts/vo-attempt/token', { method: 'POST', body: '{}' })
        expect(res.status).toBe(409)
        expect(await res.json()).toEqual({ code: 'verification_complete' })
    })

    it('serves the same feature report /users/me carries', async () => {
        const res = await strict('/users/kyc/features')
        expect(await res.json()).toEqual({ features: DEMO_USER.capabilities?.features })
    })

    it('answers the profile details with the address and tax number held by Sumsub', async () => {
        const details = await (await strict('/users/kyc/details')).json()
        expect(details.name).toEqual({ first: 'Demo', last: 'User' })
        expect(details.heldBySumsub).toEqual(['address', 'taxId'])
    })
})

describe('Brazil bank funding capture contract', () => {
    const intentResponse = async (residence: string, idCountry?: string) => {
        const query = new URLSearchParams({ residence, ...(idCountry ? { idCountry } : {}) })
        return (await strict(`/config/kyc-intents?${query}`)).json()
    }

    it('keeps the generic Brazil bank option in regular demo mode', async () => {
        const { data } = await body('/config/kyc-intents?residence=BR')
        expect(data.intents.bank).toEqual({ available: true, currencies: [] })
    })

    it('offers supported currencies for an eligible/default Brazil document', async () => {
        const result = await intentResponse('BR')
        expect(result.intents.bank).toEqual({
            available: true,
            currencies: ['USD', 'EUR', 'GBP', 'MXN'],
        })
    })

    it('keeps bank funding unavailable for a refused issuer', async () => {
        const result = await intentResponse('BR', 'KP')
        expect(result.intents.bank).toEqual({
            available: false,
            reason: 'document_country_unsupported',
            currencies: [],
        })
    })

    it('preserves the existing empty-currency fallback for Portugal', async () => {
        const result = await intentResponse('PT')
        expect(result.intents.bank).toEqual({ available: true, currencies: [] })
    })
})

describe('demoRespond — kyc-intents per residence', () => {
    it.each(Object.entries(KYC_INTENTS_BY_COUNTRY))(
        'answers %s with synthetic availability and capture currencies',
        async (country, intents) => {
            const res = await strict(`/config/kyc-intents?residence=${country.toLowerCase()}`)
            expect(res.status).toBe(200)
            expect(await res.json()).toEqual({
                residence: country,
                intents: {
                    ...intents,
                    bank: { ...intents.bank, currencies: country === 'BR' ? intents.bank.currencies : [] },
                },
            })
        }
    )

    it('refuses every open feature for an ID whose issuer is refused', async () => {
        const data = await (await strict('/config/kyc-intents?residence=DE&idCountry=IR')).json()
        expect(data.idCountry).toBe('IR')
        expect(data.intents).toEqual({
            qr: { available: false, reason: 'document_country_unsupported' },
            local: { available: false, reason: 'local_residence_unsupported' },
            card: { available: false, reason: 'document_country_unsupported' },
            bank: { available: false, reason: 'document_country_unsupported', currencies: [] },
        })
    })

    it('keeps a Russian resident off Manteca and lets a Russian ID verify without the card', async () => {
        const resident = await (await strict('/config/kyc-intents?residence=RU')).json()
        expect(resident.intents.qr).toEqual({ available: false, reason: 'residence_sanctioned' })
        const document = await (await strict('/config/kyc-intents?residence=DE&idCountry=RU')).json()
        expect(document.intents).toEqual({
            qr: { available: true },
            local: { available: false, reason: 'local_residence_unsupported' },
            card: { available: false, reason: 'document_country_unsupported' },
            bank: { available: true, currencies: [] },
        })
    })

    it('answers 400 for a residence that is not a country code', async () => {
        expect((await strict('/config/kyc-intents?residence=Germany')).status).toBe(400)
        expect((await strict('/config/kyc-intents')).status).toBe(400)
    })
})

describe('demoRespond — notification preferences', () => {
    it('saves the switches the settings screen sends and leaves the email channel alone', async () => {
        expect(await (await strict('/notifications/preferences')).json()).toEqual({
            push: true,
            email: true,
            marketingPush: false,
            emailUpdates: true,
            pushPermission: 'granted',
        })
        const saved = await strict('/notifications/preferences', {
            method: 'PUT',
            body: JSON.stringify({ marketingPush: true, email: false }),
        })
        expect(await saved.json()).toMatchObject({ marketingPush: true, email: true })
        expect(await (await strict('/notifications/preferences')).json()).toMatchObject({ marketingPush: true })
    })
})

it.each([undefined, { offline: true, strict: true }])('serves complete residence lists in mode %p', async (capture) => {
    const response = await demoRespond('/config/residence-restrictions', { method: 'GET' }, capture)
    expect(response.status).toBe(200)
    const answer = await response.json()
    expect(answer).toEqual(DEMO_RESIDENCE_RESTRICTIONS)
    expect(parseResidenceRestrictionSets(answer)).not.toBeNull()
    for (const issuer of answer.refusedIdIssuers) {
        const data = await (
            await demoRespond(`/config/kyc-intents?residence=DE&idCountry=${issuer}`, undefined, capture)
        ).json()
        expect(data.intents.bank).toEqual({ available: false, reason: 'document_country_unsupported', currencies: [] })
    }
})

it('derives issuer eligibility from the answer it serves, not from app memory', async () => {
    const served = parseResidenceRestrictionSets(await (await strict('/config/residence-restrictions')).json())!
    const [refused] = served.refusedIdIssuers
    setServerResidenceRestrictionSets({ ...served, refusedIdIssuers: new Set(['PT']) })
    try {
        const pt = await (await strict('/config/kyc-intents?residence=DE&idCountry=PT')).json()
        expect(pt.intents.bank).toEqual({ available: true, currencies: [] })
        const issuer = await (await strict(`/config/kyc-intents?residence=DE&idCountry=${refused}`)).json()
        expect(issuer.intents.bank).toEqual({
            available: false,
            reason: 'document_country_unsupported',
            currencies: [],
        })
    } finally {
        setServerResidenceRestrictionSets(null)
    }
})

describe('demo API compatibility', () => {
    it('advertises the exact contracts required by this bundled UI', async () => {
        const response = await demoRespond('/version', { method: 'GET' }, { offline: true, strict: true })
        expect(response.status).toBe(200)
        expect((await response.json()).contracts).toEqual(REQUIRED_API_CONTRACTS)
    })
})
