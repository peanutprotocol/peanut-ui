/** @jest-environment node */
import { serverFetch } from '@/utils/api-fetch'
import { loadProfileSubject } from '../profile'
import { loadRequestSubject } from '../request'

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))
jest.mock('../profile', () => ({ loadProfileSubject: jest.fn() }))

const mockFetch = serverFetch as jest.MockedFunction<typeof serverFetch>
const mockProfile = loadProfileSubject as jest.MockedFunction<typeof loadProfileSubject>

const REQUEST_ID = '3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f'
const CHARGE_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
const REQUESTER = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'
const PAYER = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359'

// GET /requests/:uuid as the payer's (public) read answers it: only paid charges are listed
const REQUEST = {
    uuid: REQUEST_ID,
    status: 'OPEN',
    recipientAddress: REQUESTER,
    tokenAmount: '120',
    tokenSymbol: 'USDC',
    currency: null,
    requestedAmount: null,
    requestedFxRate: null,
    reference: 'Asado del sábado',
    recipientAccount: { identifier: 'konrad', type: 'peanut-wallet', user: { username: 'konrad' } },
    totalCollectedAmount: 0,
    charges: [],
    initiatorLocale: 'es-AR',
}
// GET /request-charges/:uuid
const charge = (paid: boolean, overrides: Record<string, unknown> = {}) => ({
    uuid: CHARGE_ID,
    tokenAmount: '25',
    tokenSymbol: 'USDC',
    intentKind: 'P2P_REQUEST_FULFILL',
    status: paid ? 'COMPLETED' : 'PENDING',
    fulfillmentPayment: paid
        ? { status: 'SUCCESSFUL', verifiedAt: '2026-12-08T14:05:00.000Z', createdAt: '2026-12-08T14:04:00.000Z' }
        : null,
    payments: paid
        ? [
              {
                  status: 'SUCCESSFUL',
                  payerAddress: PAYER,
                  payerAccount: { identifier: PAYER, user: { username: 'maria' } },
              },
          ]
        : [],
    requestLink: {
        uuid: REQUEST_ID,
        recipientAddress: REQUESTER,
        reference: 'Asado del sábado',
        recipientAccount: { identifier: 'konrad', type: 'peanut-wallet', user: { username: 'konrad' } },
    },
    initiatorLocale: 'pt-BR',
    ...overrides,
})
// a fresh body per call: a Response is read once
const answer = (status: number, body: unknown) =>
    mockFetch.mockImplementation(async () => new Response(JSON.stringify(body), { status }))

describe('loadRequestSubject', () => {
    beforeEach(() => {
        mockFetch.mockReset()
        mockProfile.mockReset()
    })

    describe('a request link (?id=)', () => {
        it('reads the request without auth, with a time limit, in the requester’s language', async () => {
            answer(200, REQUEST)

            expect(await loadRequestSubject({ segments: ['konrad'], id: REQUEST_ID })).toEqual({
                kind: 'request',
                status: 'open',
                requester: { name: 'konrad', address: REQUESTER },
                asked: { amount: '120', currency: 'USD' },
                received: undefined,
                payers: 0,
                note: 'Asado del sábado',
                initiatorLocale: 'es-AR',
            })
            expect(mockFetch).toHaveBeenCalledWith(
                `/requests/${REQUEST_ID}`,
                expect.objectContaining({ method: 'GET', includeAuth: false, timeoutMs: 3000 })
            )
        })

        it('counts what came in and who paid it (bug 7: the ?id is no longer ignored)', async () => {
            answer(200, { ...REQUEST, totalCollectedAmount: 84, charges: [{}, {}, {}, {}, {}, {}, {}] })

            expect(await loadRequestSubject({ segments: ['konrad'], id: REQUEST_ID })).toMatchObject({
                received: { amount: '84', currency: 'USD' },
                payers: 7,
            })
        })

        it('shows a request asked in another currency in it, and turns what came in into it', async () => {
            answer(200, {
                ...REQUEST,
                currency: 'ars',
                requestedAmount: '25000',
                requestedFxRate: '0.001',
                totalCollectedAmount: 10,
            })

            expect(await loadRequestSubject({ id: REQUEST_ID })).toMatchObject({
                asked: { amount: '25000', currency: 'ARS' },
                received: { amount: '10000', currency: 'ARS' },
            })
        })

        it('counts repeat contributions from a person or wallet once, retaining anonymous contributions', async () => {
            answer(200, {
                ...REQUEST,
                totalCollectedAmount: 40,
                charges: [
                    { fulfillmentPayment: { payerAccount: { user: { username: 'Maria' } }, payerAddress: PAYER } },
                    { fulfillmentPayment: { payerAccount: { user: { username: 'maria' } }, payerAddress: REQUESTER } },
                    { fulfillmentPayment: { payerAddress: PAYER } },
                    { fulfillmentPayment: { payerAddress: PAYER.toLowerCase() } },
                    {},
                    {},
                ],
            })
            expect(await loadRequestSubject({ id: REQUEST_ID })).toMatchObject({ payers: 3 })
        })

        it('has no asked amount for an open-amount request', async () => {
            answer(200, { ...REQUEST, tokenAmount: null })
            expect(await loadRequestSubject({ id: REQUEST_ID })).toMatchObject({ asked: undefined })
        })

        it('reads a closed request as closed', async () => {
            answer(200, { ...REQUEST, status: 'CLOSED', paidAt: null })
            expect(await loadRequestSubject({ id: REQUEST_ID })).toMatchObject({
                kind: 'request',
                status: 'closed',
                received: undefined,
            })
        })

        it('reads a paid-off request as fully received, bank money and a lossy rail’s cent included', async () => {
            // paid by bank transfer: the public read counts no charge money
            answer(200, { ...REQUEST, status: 'CLOSED', paidAt: '2026-12-08T14:05:00.000Z' })
            expect(await loadRequestSubject({ id: REQUEST_ID })).toMatchObject({
                status: 'closed',
                received: { amount: '120', currency: 'USD' },
            })
            answer(200, {
                ...REQUEST,
                status: 'CLOSED',
                paidAt: '2026-12-08T14:05:00.000Z',
                totalCollectedAmount: 119.99,
            })
            expect(await loadRequestSubject({ id: REQUEST_ID })).toMatchObject({
                received: { amount: '120', currency: 'USD' },
            })
            // more than asked stays what came in
            answer(200, { ...REQUEST, status: 'CLOSED', paidAt: '2026-12-08T14:05:00.000Z', totalCollectedAmount: 130 })
            expect(await loadRequestSubject({ id: REQUEST_ID })).toMatchObject({
                received: { amount: '130', currency: 'USD' },
            })
        })

        it('reads an API without initiatorLocale (before peanut-api-ts#2550) as no language', async () => {
            const { initiatorLocale: _, ...before } = REQUEST
            answer(200, before)
            expect(await loadRequestSubject({ id: REQUEST_ID })).toMatchObject({ initiatorLocale: null })
        })

        it('wins over ?chargeId and the URL, as on the page', async () => {
            answer(200, REQUEST)
            await loadRequestSubject({ segments: ['konrad', '5usdc'], id: REQUEST_ID, chargeId: CHARGE_ID })
            expect(mockFetch).toHaveBeenCalledTimes(1)
            expect(mockFetch).toHaveBeenCalledWith(`/requests/${REQUEST_ID}`, expect.anything())
        })

        it.each([
            ['the first ?id', { id: [REQUEST_ID, CHARGE_ID] }, `/requests/${REQUEST_ID}`],
            ['the first ?chargeId', { chargeId: [CHARGE_ID, REQUEST_ID] }, `/request-charges/${CHARGE_ID}`],
            [
                'a repeated ?id over ?chargeId',
                { id: [REQUEST_ID, REQUEST_ID], chargeId: CHARGE_ID },
                `/requests/${REQUEST_ID}`,
            ],
            // searchParams.get gives the page '', which it treats as no ?id
            [
                '?chargeId when the first ?id is empty',
                { id: ['', REQUEST_ID], chargeId: CHARGE_ID },
                `/request-charges/${CHARGE_ID}`,
            ],
        ])('reads %s, as the page does', async (_case, query, path) => {
            answer(404, {})
            await loadRequestSubject({ segments: ['konrad', '5usdc'], ...query })
            expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([path])
        })

        it.each([
            ['an unknown request', () => answer(404, { error: 'Request not found' })],
            ['an unknown status', () => answer(200, { ...REQUEST, status: 'PENDING' })],
            [
                'an open request in a token the page no longer takes',
                () => answer(200, { ...REQUEST, tokenSymbol: 'ETH' }),
            ],
            ['a failed read', () => mockFetch.mockRejectedValue(new Error('timeout'))],
        ])('gives %s an unreadable subject', async (_case, arrange) => {
            arrange()
            expect(await loadRequestSubject({ id: REQUEST_ID })).toEqual({ kind: 'unreadable' })
        })

        it('does not ask the API about an id that is no uuid', async () => {
            expect(await loadRequestSubject({ id: 'not-a-uuid' })).toEqual({ kind: 'unreadable' })
            expect(mockFetch).not.toHaveBeenCalled()
        })
    })

    describe('a charge link (?chargeId=)', () => {
        it('reads a paid charge as a receipt from the payer to the requester', async () => {
            answer(200, charge(true))

            expect(await loadRequestSubject({ segments: ['konrad'], chargeId: CHARGE_ID })).toEqual({
                kind: 'receipt',
                verb: 'request_payment',
                status: 'done',
                from: { name: 'maria', address: PAYER },
                to: { name: 'konrad', address: REQUESTER },
                amount: { amount: '25', currency: 'USD' },
                date: '2026-12-08T14:05:00.000Z',
                initiatorLocale: 'pt-BR',
            })
            expect(mockFetch).toHaveBeenCalledWith(
                `/request-charges/${CHARGE_ID}`,
                expect.objectContaining({ method: 'GET', includeAuth: false })
            )
        })

        it('reads an unpaid charge as a request for its amount', async () => {
            answer(200, charge(false))

            expect(await loadRequestSubject({ segments: ['konrad'], chargeId: CHARGE_ID })).toEqual({
                kind: 'request',
                status: 'open',
                requester: { name: 'konrad', address: REQUESTER },
                asked: { amount: '25', currency: 'USD' },
                note: 'Asado del sábado',
                initiatorLocale: 'pt-BR',
            })
        })

        it('asks for no amount on an unpaid open-amount charge, whose amount is the payer’s pick', async () => {
            answer(200, charge(false, { openAmount: true }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toMatchObject({
                kind: 'request',
                requester: { name: 'konrad' },
                asked: undefined,
            })
        })

        it('keeps the amount on the receipt of a paid open-amount charge', async () => {
            answer(200, charge(true, { openAmount: true, settledAmount: '25' }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toMatchObject({
                kind: 'receipt',
                amount: { amount: '25', currency: 'USD' },
            })
        })

        it('shows the settled amount on a completed short-payment receipt', async () => {
            answer(200, charge(true, { status: 'COMPLETED', settledAmount: '10', partialPayment: true }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toMatchObject({
                kind: 'receipt',
                amount: { amount: '10', currency: 'USD' },
            })
        })

        it('keeps the asked amount on an unpaid charge even if some money has arrived', async () => {
            answer(200, charge(false, { settledAmount: '10' }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toMatchObject({
                kind: 'request',
                asked: { amount: '25', currency: 'USD' },
            })
        })

        it.each(['0', '-1', 'invalid'])(
            'does not present an invalid settled amount %s as paid',
            async (settledAmount) => {
                answer(200, charge(true, { settledAmount }))
                expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toMatchObject({
                    kind: 'receipt',
                    amount: undefined,
                })
            }
        )

        it('gives a paid charge in a token that is no USD stablecoin a receipt without amount (the site default)', async () => {
            answer(200, charge(true, { tokenSymbol: 'ETH', tokenAmount: '0.1' }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toMatchObject({
                kind: 'receipt',
                amount: undefined,
            })
        })

        it('gives an unpaid charge in a token the page no longer takes an unreadable subject', async () => {
            answer(200, charge(false, { tokenSymbol: 'ETH', tokenAmount: '0.1' }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toEqual({ kind: 'unreadable' })
        })

        it.each([
            ['a paid withdrawal', true, 'CRYPTO_WITHDRAW'],
            ['an unpaid withdrawal', false, 'CRYPTO_WITHDRAW'],
            ['a bank withdrawal', true, 'OFFRAMP'],
            ['a QR payment', true, 'QR_PAY'],
            ['a charge without a kind', true, undefined],
        ])('gives %s an unreadable subject (the site default)', async (_case, paid, intentKind) => {
            answer(200, charge(paid, { intentKind }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toEqual({ kind: 'unreadable' })
        })

        it.each(['CANCELLED', 'REFUNDED'])(
            'gives an unpaid %s charge an unreadable subject, because nobody can pay it',
            async (status) => {
                answer(200, charge(false, { status }))
                expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toEqual({ kind: 'unreadable' })
            }
        )

        it('keeps the card of an unpaid charge the API timed out as FAILED, which can still be paid', async () => {
            answer(200, charge(false, { status: 'FAILED' }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toMatchObject({ kind: 'request', status: 'open' })
        })

        it('keeps the card of a direct send', async () => {
            answer(200, charge(false, { intentKind: 'DIRECT_TRANSFER' }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toMatchObject({
                kind: 'request',
                note: 'Asado del sábado',
            })
        })

        it('gives a charge without its request link an unreadable subject', async () => {
            answer(200, charge(false, { requestLink: null }))
            expect(await loadRequestSubject({ chargeId: CHARGE_ID })).toEqual({ kind: 'unreadable' })
        })
    })

    describe('a typed link (no record)', () => {
        it('asks for the URL’s amount in the profile owner’s language', async () => {
            mockProfile.mockResolvedValue({ kind: 'profile', person: { name: 'konrad' }, initiatorLocale: 'es-AR' })

            expect(await loadRequestSubject({ segments: ['Konrad@arbitrum', '5usdc'] })).toEqual({
                kind: 'request',
                status: 'open',
                requester: { name: 'konrad' },
                asked: { amount: '5', currency: 'USD' },
                initiatorLocale: 'es-AR',
            })
            expect(mockProfile).toHaveBeenCalledWith('konrad')
            expect(mockFetch).not.toHaveBeenCalled()
        })

        it('has no asked amount for a bare handle, so the card is the profile', async () => {
            mockProfile.mockResolvedValue({ kind: 'profile', person: { name: 'konrad' }, initiatorLocale: null })
            expect(await loadRequestSubject({ segments: ['konrad'] })).toMatchObject({ asked: undefined })
        })

        it('gives an unknown handle an unreadable subject', async () => {
            mockProfile.mockResolvedValue({ kind: 'unreadable' })
            expect(await loadRequestSubject({ segments: ['nobodyhere', '5'] })).toEqual({ kind: 'unreadable' })
        })

        it('reads an address without a lookup and without a language', async () => {
            expect(await loadRequestSubject({ segments: [`${REQUESTER}@base`, '10usdc'] })).toEqual({
                kind: 'request',
                status: 'open',
                requester: { address: REQUESTER.toLowerCase() },
                asked: { amount: '10', currency: 'USD' },
                initiatorLocale: null,
            })
            expect(mockProfile).not.toHaveBeenCalled()
            expect(mockFetch).not.toHaveBeenCalled()
        })

        it('prints an ENS name only once it resolves to an address, without a language', async () => {
            answer(200, { address: REQUESTER })
            expect(await loadRequestSubject({ segments: ['Vitalik.eth', '2.5'] })).toEqual({
                kind: 'request',
                status: 'open',
                requester: { name: 'vitalik.eth', address: REQUESTER },
                asked: { amount: '2.5', currency: 'USD' },
                initiatorLocale: null,
            })
            expect(mockProfile).not.toHaveBeenCalled()
        })

        it.each([
            ['a name the API cannot resolve', () => answer(404, { message: 'not found' })],
            ['an answer of the wrong shape', () => answer(200, { address: 'nope' })],
            ['a failed lookup', () => mockFetch.mockRejectedValue(new Error('timeout'))],
        ])('never prints a typed ENS name after %s (bug 1)', async (_case, arrange) => {
            arrange()
            expect(await loadRequestSubject({ segments: ['refund-desk-call.eth', '5000'] })).toEqual({
                kind: 'unreadable',
            })
        })

        it.each([
            ['an ETH request to an address', [`${REQUESTER}@base`, '0.1eth']],
            ['an ETH request to a username', ['alice', '10eth']],
            ['a DAI request', [`${REQUESTER}@ethereum`, '10dai']],
            ['a malformed amount', [`${REQUESTER}@arbitrum`, '1.2.3usdc']],
            ['no recipient', []],
            ['a segment that cannot be a recipient', ['es-ar', '5']],
        ])('gives %s an unreadable subject, never its amount', async (_case, segments) => {
            expect(await loadRequestSubject({ segments })).toEqual({ kind: 'unreadable' })
        })
    })
})
