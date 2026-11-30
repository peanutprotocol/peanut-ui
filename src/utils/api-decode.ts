/**
 * Typed HTTP JSON decoding boundary for peanut-api-ts responses.
 *
 * Every fetch/API response must cross this module (or a typed parser called through it)
 * so malformed wire bodies (`{}`, missing arrays, wrong field types, non-JSON error pages)
 * become handled errors with structured Sentry telemetry instead of crashing render code.
 *
 * - Prefer `openApiDecoder('GET /path')` for the 172+ operations with an OpenAPI 200/201
 *   schema in `src/types/api.openapi.json` (types + runtime validators generated together
 *   by `pnpm gen:api` and drift-checked in CI by `pnpm check:api`).
 * - Use `customDecoder(name, parse)` for legacy endpoints that do not publish an OpenAPI
 *   200 schema yet.
 */

import { ApiError, apiErrorFromResponse } from '@/services/api-error'
import { apiFetch } from '@/utils/api-fetch'
import * as Sentry from '@/utils/sentry-lazy'
import {
    OPENAPI_COMPONENT_SCHEMAS,
    OPENAPI_RESPONSE_SCHEMAS,
    type JsonSchemaNode,
    type OpenApiResponseMap,
    type OpenApiValidatedOperation,
} from '@/types/api-validators.generated'

export type { JsonSchemaNode, OpenApiResponseMap, OpenApiValidatedOperation }

export type OpenApiOperationResponse<Op extends OpenApiValidatedOperation> = OpenApiResponseMap[Op]

export type SchemaValidationResult = { ok: true } | { ok: false; reason: string }

export interface ApiDecoder<T> {
    readonly name: string
    decode(body: unknown): { ok: true; data: T } | { ok: false; reason: string }
}

export type DecodeApiResult<T> =
    | { ok: true; data: T; status: number }
    | { ok: false; kind: 'http'; status: number; error: string; body?: unknown }
    | { ok: false; kind: 'invalid_json'; status: number; error: string }
    | { ok: false; kind: 'invalid_shape'; status: number; error: string; reason: string }

export interface DecodeApiMeta {
    /** Route template or OpenAPI operation key for Sentry diagnostics (never raw PII). */
    route: string
    method?: string
    /** User-facing fallback message when the HTTP error body has no message or decoding fails. */
    fallbackMessage: string
    /** Optional user-facing message specifically for malformed 2xx payloads. */
    invalidShapeMessage?: string
}

export const INVALID_RESPONSE_SHAPE_CODE = 'INVALID_RESPONSE_SHAPE'

const REF_PREFIX = '#/components/schemas/'

function describeType(value: unknown): string {
    if (value === null) return 'null'
    if (Array.isArray(value)) return 'array'
    if (typeof value === 'number' && !Number.isFinite(value)) return 'non-finite number'
    return typeof value
}

function matchesSingleType(typeName: string, value: unknown): boolean {
    switch (typeName) {
        case 'null':
            return value === null
        case 'boolean':
            return typeof value === 'boolean'
        case 'string':
            return typeof value === 'string'
        case 'number':
            return typeof value === 'number' && Number.isFinite(value)
        case 'integer':
            return typeof value === 'number' && Number.isInteger(value)
        case 'array':
            return Array.isArray(value)
        case 'object':
            return typeof value === 'object' && value !== null && !Array.isArray(value)
        default:
            return true
    }
}

function resolveRef(ref: string, components: Readonly<Record<string, JsonSchemaNode>>): JsonSchemaNode | undefined {
    if (!ref.startsWith(REF_PREFIX)) return undefined
    return components[ref.slice(REF_PREFIX.length)]
}

/**
 * Validate a parsed JSON value against a compact OpenAPI JSON Schema node.
 * Returns `{ ok: true }` or `{ ok: false, reason }` naming the first failing path.
 */
export function validateJsonSchema(
    schema: JsonSchemaNode,
    value: unknown,
    components: Readonly<Record<string, JsonSchemaNode>> = OPENAPI_COMPONENT_SCHEMAS,
    path = '$'
): SchemaValidationResult {
    if (schema.$ref) {
        const target = resolveRef(schema.$ref, components)
        if (!target) return { ok: false, reason: `${path}: unresolved schema ref ${schema.$ref}` }
        return validateJsonSchema(target, value, components, path)
    }

    if (value === null && schema.nullable) return { ok: true }

    if ('const' in schema && !Object.is(value, schema.const)) {
        return { ok: false, reason: `${path}: expected ${JSON.stringify(schema.const)}, got ${describeType(value)}` }
    }

    if (schema.enum && !schema.enum.some((allowed) => Object.is(value, allowed))) {
        return { ok: false, reason: `${path}: value is not in allowed enum` }
    }

    if (schema.allOf) {
        for (const sub of schema.allOf) {
            const res = validateJsonSchema(sub, value, components, path)
            if (!res.ok) return res
        }
    }

    if (schema.anyOf) {
        const reasons: string[] = []
        let matched = false
        for (const branch of schema.anyOf) {
            const res = validateJsonSchema(branch, value, components, path)
            if (res.ok) {
                matched = true
                break
            }
            reasons.push(res.reason)
        }
        if (!matched) return { ok: false, reason: `${path}: matched none of anyOf (${reasons[0] ?? 'mismatch'})` }
    }

    if (schema.oneOf) {
        const reasons: string[] = []
        let matched = false
        for (const branch of schema.oneOf) {
            const res = validateJsonSchema(branch, value, components, path)
            if (res.ok) {
                matched = true
                break
            }
            reasons.push(res.reason)
        }
        if (!matched) return { ok: false, reason: `${path}: matched none of oneOf (${reasons[0] ?? 'mismatch'})` }
    }

    if (schema.type !== undefined) {
        const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type]
        if (!allowedTypes.some((t) => matchesSingleType(t, value))) {
            return {
                ok: false,
                reason: `${path}: expected ${allowedTypes.join('|')}, got ${describeType(value)}`,
            }
        }
    }

    if (Array.isArray(value) && schema.items) {
        if (Array.isArray(schema.items)) {
            for (let i = 0; i < schema.items.length; i++) {
                const res = validateJsonSchema(schema.items[i], value[i], components, `${path}[${i}]`)
                if (!res.ok) return res
            }
        } else {
            for (let i = 0; i < value.length; i++) {
                const res = validateJsonSchema(schema.items, value[i], components, `${path}[${i}]`)
                if (!res.ok) return res
            }
        }
    }

    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        const record = value as Record<string, unknown>
        if (schema.required) {
            for (const key of schema.required) {
                if (!(key in record) || record[key] === undefined) {
                    return { ok: false, reason: `${path}.${key}: missing required property` }
                }
            }
        }
        if (schema.properties) {
            for (const [key, propSchema] of Object.entries(schema.properties)) {
                if (!(key in record) || record[key] === undefined) continue
                const res = validateJsonSchema(propSchema, record[key], components, `${path}.${key}`)
                if (!res.ok) return res
            }
        }
        if (schema.additionalProperties) {
            const declared = schema.properties ? new Set(Object.keys(schema.properties)) : null
            for (const [key, propValue] of Object.entries(record)) {
                if (declared?.has(key) || propValue === undefined) continue
                const res = validateJsonSchema(schema.additionalProperties, propValue, components, `${path}.${key}`)
                if (!res.ok) return res
            }
        }
    }

    return { ok: true }
}

/**
 * Build a typed runtime decoder backed directly by the generated OpenAPI response schema.
 * Compile-time return type and runtime validator come from the same `api.openapi.json` snapshot.
 */
export function openApiDecoder<Op extends OpenApiValidatedOperation>(
    operation: Op
): ApiDecoder<OpenApiOperationResponse<Op>> {
    const schema = OPENAPI_RESPONSE_SCHEMAS[operation]
    return {
        name: operation,
        decode(body: unknown) {
            const result = validateJsonSchema(schema, body, OPENAPI_COMPONENT_SCHEMAS)
            if (!result.ok) return result
            return { ok: true, data: body as OpenApiOperationResponse<Op> }
        },
    }
}

/**
 * Wrap an explicit runtime parser function for endpoints that do not yet publish an
 * OpenAPI 200/201 schema.
 */
export function customDecoder<T>(name: string, parse: (body: unknown) => T | null): ApiDecoder<T> {
    return {
        name,
        decode(body: unknown) {
            const parsed = parse(body)
            if (parsed === null) return { ok: false, reason: `${name}: body failed parser` }
            return { ok: true, data: parsed }
        },
    }
}

function extractHttpErrorMessage(body: unknown, fallbackMessage: string): string {
    if (body && typeof body === 'object' && !Array.isArray(body)) {
        const record = body as Record<string, unknown>
        for (const field of ['userMessage', 'error', 'message']) {
            if (typeof record[field] === 'string' && record[field].trim().length > 0) {
                return record[field]
            }
        }
    }
    return fallbackMessage
}

function reportInvalidResponse(
    meta: DecodeApiMeta,
    decoderName: string,
    kind: 'invalid_json' | 'invalid_shape',
    status: number,
    reason: string
): void {
    Sentry.captureMessage(`API response ${kind}: ${meta.route}`, {
        level: 'warning',
        extra: {
            route: meta.route,
            method: meta.method,
            decoder: decoderName,
            kind,
            status,
            reason,
        },
    })
}

/**
 * Decode an HTTP `Response` through a runtime validator. Never casts unchecked JSON.
 */
export async function decodeApiResponse<T>(
    response: Response,
    decoder: ApiDecoder<T>,
    meta: DecodeApiMeta
): Promise<DecodeApiResult<T>> {
    let parsed: unknown
    let jsonValid = true
    try {
        parsed = await response.json()
    } catch {
        jsonValid = false
    }

    if (!response.ok) {
        return {
            ok: false,
            kind: 'http',
            status: response.status,
            error: extractHttpErrorMessage(parsed, meta.fallbackMessage),
            body: parsed,
        }
    }

    if (!jsonValid) {
        reportInvalidResponse(meta, decoder.name, 'invalid_json', response.status, 'Response body is not valid JSON')
        return {
            ok: false,
            kind: 'invalid_json',
            status: response.status,
            error: meta.invalidShapeMessage ?? meta.fallbackMessage,
        }
    }

    const decoded = decoder.decode(parsed)
    if (!decoded.ok) {
        reportInvalidResponse(meta, decoder.name, 'invalid_shape', response.status, decoded.reason)
        return {
            ok: false,
            kind: 'invalid_shape',
            status: response.status,
            error: meta.invalidShapeMessage ?? meta.fallbackMessage,
            reason: decoded.reason,
        }
    }

    return { ok: true, data: decoded.data, status: response.status }
}

/**
 * Throw-style wrapper around `decodeApiResponse` for service modules that throw `ApiError`.
 * Non-2xx responses preserve `apiErrorFromResponse` (including `code`, `retryAfterSec`, `minimum`, `intentId`).
 * Malformed 2xx responses log a structured Sentry warning and throw `ApiError` with code `INVALID_RESPONSE_SHAPE`.
 */
export async function decodeApiResponseOrThrow<T>(
    response: Response,
    decoder: ApiDecoder<T>,
    meta: DecodeApiMeta
): Promise<T> {
    if (!response.ok) {
        throw await apiErrorFromResponse(response, meta.fallbackMessage)
    }

    const result = await decodeApiResponse(response, decoder, meta)
    if (!result.ok) {
        throw new ApiError(result.error, {
            status: result.status,
            code: INVALID_RESPONSE_SHAPE_CODE,
            reason: result.kind === 'invalid_shape' ? result.reason : result.kind,
        })
    }
    return result.data
}

/**
 * Fetch and runtime-decode a peanut-api-ts endpoint in one step.
 */
export async function apiFetchJson<T>(
    path: string,
    decoder: ApiDecoder<T>,
    options: (NonNullable<Parameters<typeof apiFetch>[1]> & Partial<DecodeApiMeta>) & {
        fallbackMessage: string
    }
): Promise<DecodeApiResult<T>> {
    const { route, fallbackMessage, invalidShapeMessage, ...fetchInit } = options
    const response = await apiFetch(path, fetchInit)
    return decodeApiResponse(response, decoder, {
        route: route ?? decoder.name,
        method: fetchInit.method ?? 'GET',
        fallbackMessage,
        invalidShapeMessage,
    })
}
