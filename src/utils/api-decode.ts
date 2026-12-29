/**
 * Typed HTTP JSON decoding boundary for peanut-api-ts responses.
 *
 * Every fetch/API response must cross this module (or a typed parser called through it)
 * so malformed wire bodies (`{}`, missing arrays, wrong field types, non-JSON error pages)
 * become handled errors with structured contract telemetry instead of crashing render code.
 *
 * - Prefer `openApiDecoder('GET /path')` for the 172+ operations with an OpenAPI 200/201
 *   schema in `src/types/api.openapi.json` (types + runtime validators generated together
 *   by `pnpm gen:api` and drift-checked in CI by `pnpm check:api`).
 * - Use `customDecoder(name, parse)` for legacy endpoints that do not publish an OpenAPI
 *   200 schema yet.
 * - Reports decode failures through the single existing `reportApiContractError` reporter
 *   (`src/utils/api-contracts.ts`) with route + RFC 6901 JSON Pointer only — never raw values.
 *
 * NOTE for mutations (POST/PUT/PATCH/DELETE that move money): a decode failure on a 2xx
 * mutation response must be treated as "outcome unknown" (like `MutationResponseTimeoutError`),
 * never a plain retryable error, because funds may already have moved.
 */

import { ApiError, apiErrorFromResponse } from '@/services/api-error'
import { reportApiContractError } from '@/utils/api-contracts'
import { apiFetch } from '@/utils/api-fetch'
import {
    OPENAPI_COMPONENT_SCHEMAS,
    OPENAPI_RESPONSE_SCHEMAS,
    type JsonSchemaNode,
    type OpenApiResponseMap,
    type OpenApiValidatedOperation,
} from '@/types/api-validators.generated'

export type { JsonSchemaNode, OpenApiResponseMap, OpenApiValidatedOperation }

export type OpenApiOperationResponse<Op extends OpenApiValidatedOperation> = OpenApiResponseMap[Op]

export type SchemaValidationResult = { ok: true } | { ok: false; pointer: string; reason: string }

export interface ApiDecoder<T> {
    readonly name: string
    decode(body: unknown): { ok: true; data: T } | { ok: false; pointer: string; reason: string }
}

export type DecodeApiResult<T> =
    | { ok: true; data: T; status: number }
    | { ok: false; kind: 'http'; status: number; error: string; body?: unknown }
    | { ok: false; kind: 'invalid_json'; status: number; error: string }
    | { ok: false; kind: 'invalid_shape'; status: number; error: string; pointer: string; reason: string }

export interface DecodeApiMeta {
    /** Route template or OpenAPI path for contract telemetry (never raw PII). */
    route: string
    method?: string
    /** User-facing fallback message when the HTTP error body has no message or decoding fails. */
    fallbackMessage: string
    /** Optional user-facing message specifically for malformed 2xx payloads. */
    invalidShapeMessage?: string
}

export const INVALID_RESPONSE_SHAPE_CODE = 'INVALID_RESPONSE_SHAPE'

const REF_PREFIX = '#/components/schemas/'

function escapePointerSegment(segment: string | number): string {
    return String(segment).replace(/~/g, '~0').replace(/\//g, '~1')
}

function joinPointer(base: string, segment: string | number): string {
    return `${base}/${escapePointerSegment(segment)}`
}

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

function isSchemaTuple(items: JsonSchemaNode | readonly JsonSchemaNode[]): items is readonly JsonSchemaNode[] {
    return Array.isArray(items)
}

function resolveRef(ref: string, components: Readonly<Record<string, JsonSchemaNode>>): JsonSchemaNode | undefined {
    if (!ref.startsWith(REF_PREFIX)) return undefined
    return components[ref.slice(REF_PREFIX.length)]
}

/**
 * Validate a parsed JSON value against a compact OpenAPI JSON Schema node.
 * Unknown object keys are allowed (rolling deploys).
 * Returns `{ ok: true }` or `{ ok: false, pointer, reason }` using an RFC 6901 JSON Pointer
 * and never embedding raw payload values.
 */
export function validateJsonSchema(
    schema: JsonSchemaNode,
    value: unknown,
    components: Readonly<Record<string, JsonSchemaNode>> = OPENAPI_COMPONENT_SCHEMAS,
    pointer = ''
): SchemaValidationResult {
    if (schema.$ref) {
        const target = resolveRef(schema.$ref, components)
        if (!target) {
            return { ok: false, pointer, reason: `${pointer || '/'}: unresolved schema ref` }
        }
        return validateJsonSchema(target, value, components, pointer)
    }

    if (value === null && schema.nullable) return { ok: true }

    if ('const' in schema && !Object.is(value, schema.const)) {
        return {
            ok: false,
            pointer,
            reason: `${pointer || '/'}: const mismatch (got ${describeType(value)})`,
        }
    }

    if (schema.enum && !schema.enum.some((allowed) => Object.is(value, allowed))) {
        return {
            ok: false,
            pointer,
            reason: `${pointer || '/'}: value not in allowed enum (got ${describeType(value)})`,
        }
    }

    if (schema.allOf) {
        for (const sub of schema.allOf) {
            const res = validateJsonSchema(sub, value, components, pointer)
            if (!res.ok) return res
        }
    }

    if (schema.anyOf) {
        let firstFailure: { pointer: string; reason: string } | null = null
        let matched = false
        for (const branch of schema.anyOf) {
            const res = validateJsonSchema(branch, value, components, pointer)
            if (res.ok) {
                matched = true
                break
            }
            if (!firstFailure) firstFailure = { pointer: res.pointer, reason: res.reason }
        }
        if (!matched) {
            return {
                ok: false,
                pointer: firstFailure?.pointer ?? pointer,
                reason: `${pointer || '/'}: matched none of anyOf (${firstFailure?.reason ?? 'mismatch'})`,
            }
        }
    }

    if (schema.oneOf) {
        let firstFailure: { pointer: string; reason: string } | null = null
        let matched = false
        for (const branch of schema.oneOf) {
            const res = validateJsonSchema(branch, value, components, pointer)
            if (res.ok) {
                matched = true
                break
            }
            if (!firstFailure) firstFailure = { pointer: res.pointer, reason: res.reason }
        }
        if (!matched) {
            return {
                ok: false,
                pointer: firstFailure?.pointer ?? pointer,
                reason: `${pointer || '/'}: matched none of oneOf (${firstFailure?.reason ?? 'mismatch'})`,
            }
        }
    }

    if (schema.type !== undefined) {
        const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type]
        if (!allowedTypes.some((t) => matchesSingleType(t, value))) {
            return {
                ok: false,
                pointer,
                reason: `${pointer || '/'}: expected ${allowedTypes.join('|')}, got ${describeType(value)}`,
            }
        }
    }

    if (Array.isArray(value) && schema.items) {
        if (isSchemaTuple(schema.items)) {
            for (let i = 0; i < schema.items.length; i++) {
                const res = validateJsonSchema(schema.items[i], value[i], components, joinPointer(pointer, i))
                if (!res.ok) return res
            }
        } else {
            for (let i = 0; i < value.length; i++) {
                const res = validateJsonSchema(schema.items, value[i], components, joinPointer(pointer, i))
                if (!res.ok) return res
            }
        }
    }

    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        const record = value as Record<string, unknown>
        if (schema.required) {
            for (const key of schema.required) {
                if (!(key in record) || record[key] === undefined) {
                    const keyPointer = joinPointer(pointer, key)
                    return { ok: false, pointer: keyPointer, reason: `${keyPointer}: missing required property` }
                }
            }
        }
        if (schema.properties) {
            for (const [key, propSchema] of Object.entries(schema.properties)) {
                if (!(key in record) || record[key] === undefined) continue
                const res = validateJsonSchema(propSchema, record[key], components, joinPointer(pointer, key))
                if (!res.ok) return res
            }
        }
        if (schema.additionalProperties) {
            const declared = schema.properties ? new Set(Object.keys(schema.properties)) : null
            for (const [key, propValue] of Object.entries(record)) {
                if (declared?.has(key) || propValue === undefined) continue
                const res = validateJsonSchema(
                    schema.additionalProperties,
                    propValue,
                    components,
                    joinPointer(pointer, key)
                )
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
            if (parsed === null) return { ok: false, pointer: '', reason: `${name}: body failed parser` }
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

/**
 * Decode an HTTP `Response` through a runtime validator. Never casts unchecked JSON.
 * Reports failures through `reportApiContractError` (route + JSON pointer only, no values).
 */
export async function decodeApiResponse<T>(
    response: Response,
    decoder: ApiDecoder<T>,
    meta: DecodeApiMeta
): Promise<DecodeApiResult<T>> {
    let parsed: unknown
    let jsonValid = true
    // Only a SyntaxError says the body was read and is not JSON. An abort (our own timeout or an
    // unmount) or a dropped connection rejects too, and breaks no contract. Compared by name:
    // WebKit can throw a DOMException here.
    let notJson = false
    try {
        parsed = await response.json()
    } catch (error) {
        jsonValid = false
        notJson = (error as { name?: unknown } | null)?.name === 'SyntaxError'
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

    const method = (meta.method ?? 'GET').toUpperCase()

    if (!jsonValid) {
        if (notJson) reportApiContractError(meta.route, method, 'invalid_json:/', response.status)
        return {
            ok: false,
            kind: 'invalid_json',
            status: response.status,
            error: meta.invalidShapeMessage ?? meta.fallbackMessage,
        }
    }

    const decoded = decoder.decode(parsed)
    if (!decoded.ok) {
        reportApiContractError(meta.route, method, decoded.reason, response.status)
        return {
            ok: false,
            kind: 'invalid_shape',
            status: response.status,
            error: meta.invalidShapeMessage ?? meta.fallbackMessage,
            pointer: decoded.pointer,
            reason: decoded.reason,
        }
    }

    return { ok: true, data: decoded.data, status: response.status }
}

/**
 * Throw-style wrapper around `decodeApiResponse` for read (`GET`) service modules that throw `ApiError`.
 * Non-2xx responses preserve `apiErrorFromResponse` (including `code`, `retryAfterSec`, `minimum`, `intentId`).
 * Malformed 2xx responses report via `reportApiContractError` and throw `ApiError` with `INVALID_RESPONSE_SHAPE`.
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
