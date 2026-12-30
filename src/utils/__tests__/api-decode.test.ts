const mockApiFetch = jest.fn()
const mockReportApiContractError = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
jest.mock('@/utils/api-contracts', () => ({
    reportApiContractError: (...args: unknown[]) => mockReportApiContractError(...args),
}))

import { ApiError } from '@/services/api-error'
import {
    INVALID_RESPONSE_SHAPE_CODE,
    apiFetchJson,
    customDecoder,
    decodeApiResponse,
    decodeApiResponseOrThrow,
    openApiDecoder,
    validateJsonSchema,
} from '../api-decode'

function makeResponse(opts: { ok: boolean; status?: number; body?: unknown; jsonThrows?: boolean }): Response {
    const status = opts.status ?? (opts.ok ? 200 : 500)
    const json = opts.jsonThrows
        ? jest.fn(async () => {
              throw new SyntaxError('Unexpected token < in JSON')
          })
        : jest.fn(async () => opts.body)
    const text = opts.jsonThrows
        ? jest.fn(async () => '<html>502</html>')
        : jest.fn(async () => JSON.stringify(opts.body))
    return {
        ok: opts.ok,
        status,
        json,
        text,
        clone: () => ({ json, text }),
    } as unknown as Response
}

beforeEach(() => {
    jest.clearAllMocks()
})

describe('validateJsonSchema', () => {
    it('enforces required properties, nested types, arrays, enums, nullable, finite numbers, and JSON Pointers', () => {
        const schema = {
            type: 'object',
            required: ['id', 'items', 'count'],
            properties: {
                id: { type: 'string' },
                status: { enum: ['OPEN', 'CLOSED'] },
                note: { type: 'string', nullable: true },
                count: { type: 'number' },
                items: { type: 'array', items: { type: 'string' } },
            },
        }

        expect(validateJsonSchema(schema, { id: '1', items: ['a'], count: 2, status: 'OPEN', note: null })).toEqual({
            ok: true,
        })
        // Rolling deploys: additive backend fields must not break older UI bundles.
        expect(validateJsonSchema(schema, { id: '1', items: [], count: 0, brandNewField: true })).toEqual({ ok: true })

        expect(validateJsonSchema(schema, {})).toEqual({
            ok: false,
            pointer: '/id',
            reason: '/id: missing required property',
        })
        expect(validateJsonSchema(schema, { id: '1', items: 'not-array', count: 1 })).toEqual({
            ok: false,
            pointer: '/items',
            reason: '/items: expected array, got string',
        })
        expect(validateJsonSchema(schema, { id: '1', items: [123], count: 1 })).toEqual({
            ok: false,
            pointer: '/items/0',
            reason: '/items/0: expected string, got number',
        })
        expect(validateJsonSchema(schema, { id: '1', items: [], count: Number.NaN })).toEqual({
            ok: false,
            pointer: '/count',
            reason: '/count: expected number, got non-finite number',
        })
        // Never leak raw payload values in reason strings (PII-safe telemetry).
        const badEnum = validateJsonSchema(schema, { id: '1', items: [], count: 1, status: 'SECRET_PII_VALUE' })
        expect(badEnum).toEqual({
            ok: false,
            pointer: '/status',
            reason: '/status: value not in allowed enum (got string)',
        })
        expect(JSON.stringify(badEnum)).not.toContain('SECRET_PII_VALUE')
    })
})

describe('openApiDecoder (generated from src/types/api.openapi.json)', () => {
    it('rejects empty {} and malformed rails on GET /bridge/offramp/rail-fees (PEANUT-UI-V2F class)', () => {
        const decoder = openApiDecoder('GET /bridge/offramp/rail-fees')

        expect(decoder.decode({}).ok).toBe(false)
        expect(decoder.decode({ currency: 'USD', minimumAfterFeeUsd: '1.00', rails: null }).ok).toBe(false)
        expect(
            decoder.decode({
                currency: 'USD',
                minimumAfterFeeUsd: '1.00',
                rails: [
                    { rail: 'ach', feeUsd: '0.00', railFeeUsd: '0.00', smallPayoutFeeUsd: '0.00', minimumUsd: '1.00' },
                ],
            })
        ).toEqual({
            ok: true,
            data: {
                currency: 'USD',
                minimumAfterFeeUsd: '1.00',
                rails: [
                    { rail: 'ach', feeUsd: '0.00', railFeeUsd: '0.00', smallPayoutFeeUsd: '0.00', minimumUsd: '1.00' },
                ],
            },
        })
    })

    it('rejects empty {} on GET /badge/catalog and GET /fx/rates', () => {
        expect(openApiDecoder('GET /badge/catalog').decode({}).ok).toBe(false)
        expect(openApiDecoder('GET /fx/rates').decode({}).ok).toBe(false)
    })
})

describe('decodeApiResponse & decodeApiResponseOrThrow', () => {
    it('returns invalid_shape and reports via reportApiContractError with route + JSON pointer', async () => {
        const decoder = openApiDecoder('GET /badge/catalog')
        const result = await decodeApiResponse(makeResponse({ ok: true, body: {} }), decoder, {
            route: '/badge/catalog',
            method: 'GET',
            fallbackMessage: 'Failed to load badges',
        })

        expect(result).toEqual({
            ok: false,
            kind: 'invalid_shape',
            status: 200,
            error: 'Failed to load badges',
            pointer: '/badges',
            reason: '/badges: missing required property',
        })
        expect(mockReportApiContractError).toHaveBeenCalledWith(
            '/badge/catalog',
            'GET',
            '/badges: missing required property',
            200
        )
    })

    it('returns invalid_json and reports via reportApiContractError when 200 response is not JSON', async () => {
        const decoder = customDecoder('test', (v) => (typeof v === 'string' ? v : null))
        const result = await decodeApiResponse(makeResponse({ ok: true, jsonThrows: true }), decoder, {
            route: '/test',
            method: 'GET',
            fallbackMessage: 'Could not read response',
        })

        expect(result).toEqual({
            ok: false,
            kind: 'invalid_json',
            status: 200,
            error: 'Could not read response',
        })
        expect(mockReportApiContractError).toHaveBeenCalledWith('/test', 'GET', 'invalid_json:/', 200)
    })

    it.each([
        ['an aborted body read', new DOMException('The operation was aborted.', 'AbortError')],
        ['a connection dropped mid-body', new TypeError('network error')],
    ])('fails a read and a mutation without a contract report on %s', async (_, error) => {
        const decoder = customDecoder('test', (v) => (typeof v === 'string' ? v : null))
        for (const method of ['GET', 'POST']) {
            const response = { ok: true, status: 200, json: () => Promise.reject(error) } as unknown as Response
            const result = await decodeApiResponse(response, decoder, {
                route: '/test',
                method,
                fallbackMessage: 'Could not read response',
            })

            expect(result).toEqual({ ok: false, kind: 'invalid_json', status: 200, error: 'Could not read response' })
        }
        expect(mockReportApiContractError).not.toHaveBeenCalled()
    })

    it('reports a body that is not JSON when the engine throws it as a DOMException', async () => {
        const decoder = customDecoder('test', (v) => (typeof v === 'string' ? v : null))
        const error = new DOMException('The string did not match the expected pattern.', 'SyntaxError')
        const response = { ok: true, status: 200, json: () => Promise.reject(error) } as unknown as Response

        await decodeApiResponse(response, decoder, { route: '/test', fallbackMessage: 'Could not read response' })

        expect(mockReportApiContractError).toHaveBeenCalledWith('/test', 'GET', 'invalid_json:/', 200)
    })

    it('returns http error without contract error report when response is non-2xx', async () => {
        const decoder = openApiDecoder('GET /badge/catalog')
        const result = await decodeApiResponse(
            makeResponse({ ok: false, status: 503, body: { error: 'Upstream unavailable' } }),
            decoder,
            { route: '/badge/catalog', method: 'GET', fallbackMessage: 'Fallback' }
        )

        expect(result).toEqual({
            ok: false,
            kind: 'http',
            status: 503,
            error: 'Upstream unavailable',
            body: { error: 'Upstream unavailable' },
        })
        expect(mockReportApiContractError).not.toHaveBeenCalled()
    })

    it('decodeApiResponseOrThrow throws ApiError(INVALID_RESPONSE_SHAPE) on malformed 200 body', async () => {
        const decoder = openApiDecoder('GET /badge/catalog')
        await expect(
            decodeApiResponseOrThrow(makeResponse({ ok: true, body: { badges: null } }), decoder, {
                route: '/badge/catalog',
                method: 'GET',
                fallbackMessage: 'Failed to load badge catalog',
            })
        ).rejects.toMatchObject({
            name: 'ApiError',
            status: 200,
            code: INVALID_RESPONSE_SHAPE_CODE,
            message: 'Failed to load badge catalog',
        })
        expect(mockReportApiContractError).toHaveBeenCalledWith(
            '/badge/catalog',
            'GET',
            '/badges: expected array, got null',
            200
        )
    })

    it('decodeApiResponseOrThrow preserves backend ApiError code on non-2xx', async () => {
        const decoder = openApiDecoder('GET /badge/catalog')
        await expect(
            decodeApiResponseOrThrow(
                makeResponse({ ok: false, status: 409, body: { code: 'REQUEST_CLOSED', error: 'Closed' } }),
                decoder,
                { route: '/badge/catalog', method: 'GET', fallbackMessage: 'Fallback' }
            )
        ).rejects.toBeInstanceOf(ApiError)
        expect(mockReportApiContractError).not.toHaveBeenCalled()
    })

    it('apiFetchJson fetches and decodes in one call', async () => {
        mockApiFetch.mockResolvedValue(makeResponse({ ok: true, body: { badges: [] } }))
        const res = await apiFetchJson('/badge/catalog', openApiDecoder('GET /badge/catalog'), {
            method: 'GET',
            fallbackMessage: 'Failed',
        })
        expect(res).toEqual({ ok: true, status: 200, data: { badges: [] } })
        expect(mockApiFetch).toHaveBeenCalledWith('/badge/catalog', { method: 'GET' })
    })
})
