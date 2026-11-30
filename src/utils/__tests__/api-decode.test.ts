const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn() }))

import * as Sentry from '@/utils/sentry-lazy'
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
    return {
        ok: opts.ok,
        status,
        json,
        clone: () => ({ json }),
    } as unknown as Response
}

beforeEach(() => {
    jest.clearAllMocks()
})

describe('validateJsonSchema', () => {
    it('enforces required properties, nested types, arrays, enums, nullable, and finite numbers', () => {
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
            reason: '$.id: missing required property',
        })
        expect(validateJsonSchema(schema, { id: '1', items: 'not-array', count: 1 })).toEqual({
            ok: false,
            reason: '$.items: expected array, got string',
        })
        expect(validateJsonSchema(schema, { id: '1', items: [123], count: 1 })).toEqual({
            ok: false,
            reason: '$.items[0]: expected string, got number',
        })
        expect(validateJsonSchema(schema, { id: '1', items: [], count: Number.NaN })).toEqual({
            ok: false,
            reason: '$.count: expected number, got non-finite number',
        })
        expect(validateJsonSchema(schema, { id: '1', items: [], count: 1, status: 'BOGUS' })).toEqual({
            ok: false,
            reason: '$.status: value is not in allowed enum',
        })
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
                rails: [{ rail: 'ach', feeUsd: '0.00' }],
            })
        ).toEqual({
            ok: true,
            data: {
                currency: 'USD',
                minimumAfterFeeUsd: '1.00',
                rails: [{ rail: 'ach', feeUsd: '0.00' }],
            },
        })
    })

    it('rejects empty {} on GET /badge/catalog and GET /fx/rates', () => {
        expect(openApiDecoder('GET /badge/catalog').decode({}).ok).toBe(false)
        expect(openApiDecoder('GET /fx/rates').decode({}).ok).toBe(false)
    })
})

describe('decodeApiResponse & decodeApiResponseOrThrow', () => {
    it('returns invalid_shape and logs Sentry warning on malformed 200 body', async () => {
        const decoder = openApiDecoder('GET /badge/catalog')
        const result = await decodeApiResponse(makeResponse({ ok: true, body: {} }), decoder, {
            route: '/badge/catalog',
            method: 'GET',
            fallbackMessage: 'Failed to load badges',
        })

        expect(result).toMatchObject({
            ok: false,
            kind: 'invalid_shape',
            status: 200,
            error: 'Failed to load badges',
        })
        expect(Sentry.captureMessage).toHaveBeenCalledWith(
            'API response invalid_shape: /badge/catalog',
            expect.objectContaining({
                level: 'warning',
                extra: expect.objectContaining({
                    route: '/badge/catalog',
                    method: 'GET',
                    kind: 'invalid_shape',
                    status: 200,
                }),
            })
        )
    })

    it('returns invalid_json and logs Sentry warning when 200 response is not JSON', async () => {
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
        expect(Sentry.captureMessage).toHaveBeenCalledWith(
            'API response invalid_json: /test',
            expect.objectContaining({ level: 'warning' })
        )
    })

    it('returns http error without Sentry shape warning when response is non-2xx', async () => {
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
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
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
