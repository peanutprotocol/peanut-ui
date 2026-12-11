import { statusWord } from '@/features/kyc-features/report'
import { openRequestHref } from '@/features/verification/openRequest'
import type { FeatureReport } from '@/types/capabilities'
import {
    fetchInformationRequest,
    readInformationRequests,
    sendInformationRequestAnswers,
    withInformationRequests,
} from '../information-requests'
import type { InformationRequestSummary } from '../information-requests.types'

const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))

const summary = (state: InformationRequestSummary['state']): InformationRequestSummary => ({
    id: 'req-1',
    provider: 'bridge',
    state,
    deadline: '2027-01-04T00:00:00.000Z',
    onExpiry: 'close_request',
    itemCount: 2,
})

const report = (usd: FeatureReport['bank']['accounts'][string]): FeatureReport => ({
    qr: { state: 'on' },
    local: { state: 'on', provider: 'manteca', accounts: { ARS: { state: 'on', provider: 'manteca' } } },
    bank: { state: 'setting_up', accounts: { USD: usd, EUR: { state: 'on' }, GBP: { state: 'ready' } } },
    card: { state: 'setting_up', inReview: true },
})

/** The part of a fetch Response the module reads (jsdom has no Response). */
const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

beforeEach(() => mockApiFetch.mockReset())

describe('readInformationRequests', () => {
    it('reads the summaries and leaves out what this build cannot read', () => {
        expect(
            readInformationRequests({
                informationRequests: [
                    summary('open'),
                    { ...summary('open'), state: 'expired' },
                    { ...summary('open'), provider: 'rain' },
                    { id: 'bad-deadline', provider: 'bridge', state: 'open', deadline: 123 },
                    'junk',
                ],
            })
        ).toEqual([summary('open')])
    })

    it('accepts null or omitted deadline for due-now customer-record asks', () => {
        expect(
            readInformationRequests({
                informationRequests: [
                    { ...summary('open'), id: 'null-deadline', deadline: null },
                    { id: 'omitted-deadline', provider: 'bridge', state: 'open' },
                ],
            })
        ).toEqual([
            { ...summary('open'), id: 'null-deadline', deadline: null },
            {
                id: 'omitted-deadline',
                provider: 'bridge',
                state: 'open',
                deadline: null,
                onExpiry: 'close_request',
                itemCount: 0,
            },
        ])
    })

    it('reads an older API without the field as no request', () => {
        expect(readInformationRequests({ rails: [] })).toEqual([])
        expect(readInformationRequests(undefined)).toEqual([])
    })
})

describe('the request on the accounts', () => {
    const wordOf = (
        state: InformationRequestSummary['state'],
        usd = { state: 'setting_up' as const, inReview: true }
    ) => withInformationRequests(report(usd), [summary(state)])!

    it('gives an account the user asked for the word of the request', () => {
        expect(statusWord(wordOf('open').bank.accounts.USD)).toBe('action_needed')
        expect(statusWord(wordOf('preparing').bank.accounts.USD)).toBe('under_review')
        expect(statusWord(wordOf('in_review').bank.accounts.USD)).toBe('under_review')
        expect(statusWord(wordOf('open', { state: 'refused', reason: 'x' } as never).bank.accounts.USD)).toBe(
            'action_needed'
        )
    })

    it('does not let a preparing or in_review request hide the user’s own pending action step (F0437)', () => {
        const postalRefusal = {
            state: 'refused' as const,
            reason: 'invalid_bank_postal_code',
            provider: 'bridge',
        }
        const pendingStep = { state: 'action_required' as const, action: 'supplement:proof_of_address' }
        expect(statusWord(wordOf('preparing', postalRefusal as never).bank.accounts.USD)).toBe('action_needed')
        expect(statusWord(wordOf('in_review', postalRefusal as never).bank.accounts.USD)).toBe('action_needed')
        expect(statusWord(wordOf('preparing', pendingStep as never).bank.accounts.USD)).toBe('action_needed')
        expect(statusWord(wordOf('in_review', pendingStep as never).bank.accounts.USD)).toBe('action_needed')
    })

    it('leaves an account that works, one not asked for and the other providers alone', () => {
        const held = wordOf('open')
        expect(statusWord(held.bank.accounts.EUR)).toBe('available')
        expect(statusWord(held.bank.accounts.GBP)).toBe('not_set_up')
        expect(held.local.accounts.ARS.informationRequest).toBeUndefined()
        expect(statusWord(held.card)).toBe('under_review')
    })

    it('sends a push link to the drawer of the account the request holds', () => {
        expect(openRequestHref(wordOf('open'))).toBe('/settings/verification?verification=account&verificationFor=USD')
        expect(openRequestHref(wordOf('preparing'))).toBe('/home')
    })

    it('shows the request the user can answer first', () => {
        const held = withInformationRequests(report({ state: 'setting_up' }), [summary('in_review'), summary('open')])!
        expect(held.bank.accounts.USD.informationRequest?.state).toBe('open')
    })
})

describe('fetchInformationRequest', () => {
    const body = {
        ...summary('open'),
        version: 'v1',
        residence: 'DE',
        submission: null,
        items: [
            { id: 'i1', template: 'source_of_funds', question: 'Where?', answerKinds: ['text'] },
            { id: 'i2', template: 'new_template', question: 'What?', answerKinds: ['text', 'document'] },
            { id: 'i3', template: 'other', question: 'When?', answerKinds: ['date'] },
            {
                id: 'i4',
                template: 'tax_id',
                question: 'Tax ID?',
                answerKinds: ['fields', 'document'],
                maxFiles: 2,
                fields: [{ key: 'taxId', kind: 'taxId', required: true, format: null, value: null }],
            },
            {
                id: 'i5',
                template: 'birth_details',
                question: 'Birth?',
                answerKinds: ['fields'],
                fields: [{ key: 'dateOfBirth', kind: 'text', required: true, value: null }],
            },
            {
                id: 'i6',
                template: 'nationality',
                question: 'Nationality?',
                answerKinds: ['fields'],
                fields: [{ key: 'nationality', kind: 'country', required: true, value: null }],
            },
            {
                id: 'i7',
                template: 'tax_id',
                question: 'Missing fields',
                answerKinds: ['fields'],
            },
            {
                id: 'i8',
                template: 'tax_id',
                question: 'Unknown field kind',
                answerKinds: ['fields'],
                fields: [{ key: 'x', kind: 'future_kind', required: true, value: null }],
            },
        ],
    }

    it('reads the items, an unknown subject as other, and leaves out an answer kind it cannot take', async () => {
        mockApiFetch.mockResolvedValue(json(200, body))
        const request = await fetchInformationRequest('req-1')
        expect(mockApiFetch).toHaveBeenCalledWith('/users/information-requests/req-1', {
            method: 'GET',
            headers: { 'x-kyc-client': '4' },
        })
        expect(request!.version).toBe('v1')
        expect(request!.residence).toBe('DE')
        expect(request!.items.map((item) => [item.id, item.template])).toEqual([
            ['i1', 'source_of_funds'],
            ['i2', 'other'],
            ['i4', 'tax_id'],
            ['i5', 'birth_details'],
            ['i6', 'nationality'],
        ])
        expect(request!.items[2].fields).toEqual([
            { key: 'taxId', kind: 'taxId', required: true, format: null, value: null },
        ])
        expect(request!.items[2].maxFiles).toBe(2)
        expect(request!.items[0].maxFiles).toBeUndefined()
    })

    it('accepts a null deadline on the detail response', async () => {
        mockApiFetch.mockResolvedValue(
            json(200, {
                ...body,
                deadline: null,
                items: [body.items[0]],
            })
        )
        const request = await fetchInformationRequest('req-1')
        expect(request!.deadline).toBeNull()
    })

    it('reads a request the API no longer serves as closed', async () => {
        mockApiFetch.mockResolvedValue(json(404, { code: 'not_found' }))
        expect(await fetchInformationRequest('req-1')).toBeNull()
    })

    it('throws on a failed read', async () => {
        mockApiFetch.mockResolvedValue(json(500, {}))
        await expect(fetchInformationRequest('req-1')).rejects.toThrow()
    })
})

describe('sendInformationRequestAnswers', () => {
    const request = { id: 'req-1', version: 'v1' }
    const send = () =>
        sendInformationRequestAnswers(request, {
            i1: { text: 'from my sister' },
            i2: { files: [new File(['%PDF'], 'statement.pdf', { type: 'application/pdf' })] },
            i3: { fields: { sourceOfFunds: 'salary', emptyField: '' } },
        })

    it('sends every answer in one multipart request, the text as typed', async () => {
        mockApiFetch.mockResolvedValue(json(200, { status: 'accepted' }))
        expect(await send()).toEqual({ kind: 'sent' })
        const [path, options] = mockApiFetch.mock.calls[0]
        expect(path).toBe('/users/information-requests/req-1/answers')
        expect(options.headers).toEqual({ 'x-kyc-client': '4' })
        expect(options.timeoutMs).toBe(90_000)
        const form = options.body as FormData
        expect(form.get('version')).toBe('v1')
        expect(form.get('text.i1')).toBe('from my sister')
        expect((form.get('file.i2') as File).name).toBe('statement.pdf')
        expect(form.get('field.i3.sourceOfFunds')).toBe('salary')
        expect(form.get('field.i3.emptyField')).toBeNull()
    })

    it.each([
        [json(202, { status: 'unconfirmed' }), { kind: 'sent' }],
        [json(200, {}), { kind: 'unknown' }],
        [
            json(400, { code: 'invalid_answer', itemId: 'i2', problem: 'image_too_small' }),
            { kind: 'invalid', itemId: 'i2', problem: 'image_too_small' },
        ],
        [
            json(400, { code: 'invalid_answer', itemId: 'i2', problem: 'file_too_large' }),
            { kind: 'invalid', itemId: 'i2', problem: 'file_too_large' },
        ],
        [
            json(400, { code: 'invalid_answer', itemId: 'i3', problem: 'missing_fields' }),
            { kind: 'invalid', itemId: 'i3', problem: 'missing_fields' },
        ],
        [
            json(400, {
                code: 'invalid_answer',
                itemId: 'i3',
                problem: 'invalid_field',
                fieldErrors: { taxId: 'invalid_tax_id', ignored: 123 },
            }),
            {
                kind: 'invalid',
                itemId: 'i3',
                problem: 'invalid_field',
                fieldErrors: { taxId: 'invalid_tax_id' },
            },
        ],
        [json(409, { code: 'items_changed' }), { kind: 'changed' }],
        [json(404, { code: 'not_found' }), { kind: 'changed' }],
        [json(422, { code: 'refused_by_provider' }), { kind: 'refused' }],
        [json(502, { code: 'provider_unavailable' }), { kind: 'failed' }],
        [json(503, { code: 'unavailable' }), { kind: 'failed' }],
        [json(504, {}), { kind: 'unknown' }],
        [json(502, {}), { kind: 'unknown' }],
        [json(500, {}), { kind: 'unknown' }],
        [json(503, {}), { kind: 'unknown' }],
    ])('maps %#', async (response, outcome) => {
        mockApiFetch.mockResolvedValue(response)
        expect(await send()).toEqual(outcome)
    })

    it('reads a timeout as an unknown outcome', async () => {
        mockApiFetch.mockRejectedValue(Object.assign(new Error('timeout'), { name: 'AbortError' }))
        expect(await send()).toEqual({ kind: 'unknown' })
    })
})
