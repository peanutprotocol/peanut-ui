#!/usr/bin/env node
/**
 * Writes src/types/api-validators.generated.ts from the 200/201 JSON response schemas
 * in src/types/api.openapi.json.
 *
 * Types (src/types/api.generated.ts), enums (src/constants/api-enums.generated.ts),
 * and runtime validators (src/types/api-validators.generated.ts) all derive from the
 * same OpenAPI snapshot via `pnpm gen:api`; `pnpm check:api` fails in CI on drift.
 *
 * Deliberately strips prose metadata (`description`, `title`, `example`, `examples`)
 * and `additionalProperties: false` so rolling deploys where the API adds new fields
 * ahead of an older UI bundle continue to decode cleanly while still enforcing every
 * declared field type, required key, array item, enum value, and union branch.
 *
 *   node scripts/generate-api-validators.mjs           write the file
 *   node scripts/generate-api-validators.mjs --print   print to stdout
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SNAPSHOT = resolve(ROOT, 'src/types/api.openapi.json')
const OUTPUT = resolve(ROOT, 'src/types/api-validators.generated.ts')
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete']

const KNOWN_STRUCTURAL_KEYS = new Set([
    '$ref',
    'type',
    'nullable',
    'const',
    'enum',
    'required',
    'properties',
    'items',
    'additionalProperties',
    'anyOf',
    'oneOf',
    'allOf',
])

// Prose metadata and scalar-constraint hints not enforced as structural shape checks.
const IGNORED_SCHEMA_KEYS = new Set([
    'description',
    'title',
    'summary',
    'example',
    'examples',
    'default',
    'deprecated',
    'readOnly',
    'writeOnly',
    'format',
    'pattern',
    'minLength',
    'maxLength',
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'multipleOf',
    'minItems',
    'maxItems',
    'uniqueItems',
    'minProperties',
    'maxProperties',
    'patternProperties',
])

/** Recursively keep only structural runtime-validation JSON Schema keywords; fail on unknown ones. */
export function compactSchema(node, where = '$') {
    if (node === null || typeof node !== 'object') return {}
    if (Array.isArray(node)) return node.map((item, i) => compactSchema(item, `${where}[${i}]`))

    for (const key of Object.keys(node)) {
        if (!KNOWN_STRUCTURAL_KEYS.has(key) && !IGNORED_SCHEMA_KEYS.has(key)) {
            throw new Error(`Unsupported OpenAPI schema keyword "${key}" at ${where}`)
        }
    }

    const out = {}
    if (typeof node.$ref === 'string') out.$ref = node.$ref
    if (typeof node.type === 'string' || Array.isArray(node.type)) out.type = node.type
    if (node.nullable === true) out.nullable = true
    if ('const' in node) out.const = node.const
    if (Array.isArray(node.enum)) out.enum = node.enum
    if (Array.isArray(node.required) && node.required.length > 0) out.required = [...node.required]
    if (node.properties && typeof node.properties === 'object' && !Array.isArray(node.properties)) {
        const props = {}
        for (const [k, v] of Object.entries(node.properties)) {
            props[k] = compactSchema(v, `${where}.${k}`)
        }
        out.properties = props
    }
    if (node.items && typeof node.items === 'object') {
        out.items = compactSchema(node.items, `${where}[]`)
    }
    if (node.additionalProperties && typeof node.additionalProperties === 'object') {
        out.additionalProperties = compactSchema(node.additionalProperties, `${where}.*`)
    }
    if (Array.isArray(node.anyOf) && node.anyOf.length > 0)
        out.anyOf = node.anyOf.map((branch, i) => compactSchema(branch, `${where}.anyOf[${i}]`))
    if (Array.isArray(node.oneOf) && node.oneOf.length > 0)
        out.oneOf = node.oneOf.map((branch, i) => compactSchema(branch, `${where}.oneOf[${i}]`))
    if (Array.isArray(node.allOf) && node.allOf.length > 0)
        out.allOf = node.allOf.map((branch, i) => compactSchema(branch, `${where}.allOf[${i}]`))
    return out
}

export function extractOpenApiValidators(snapshotPath = SNAPSHOT) {
    const spec = JSON.parse(readFileSync(snapshotPath, 'utf8'))
    const componentSchemas = {}
    for (const [name, schema] of Object.entries(spec.components?.schemas ?? {}).sort(([a], [b]) =>
        a.localeCompare(b)
    )) {
        componentSchemas[name] = compactSchema(schema)
    }

    const operations = []
    for (const [pathKey, pathItem] of Object.entries(spec.paths ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
        if (!pathItem || typeof pathItem !== 'object') continue
        for (const method of HTTP_METHODS) {
            const op = pathItem[method]
            if (!op || typeof op !== 'object') continue
            const resp200 = op.responses?.['200']?.content?.['application/json']?.schema
            const resp201 = op.responses?.['201']?.content?.['application/json']?.schema
            const status = resp200 ? '200' : resp201 ? '201' : null
            const rawSchema = resp200 ?? resp201
            if (!status || !rawSchema) continue
            const opKey = `${method.toUpperCase()} ${pathKey}`
            operations.push({
                opKey,
                method,
                pathKey,
                status,
                schema: compactSchema(rawSchema),
            })
        }
    }

    return { componentSchemas, operations }
}

export function renderApiValidators({ componentSchemas, operations }) {
    const mapEntries = operations.map(
        ({ opKey, method, pathKey, status }) =>
            `    ${JSON.stringify(opKey)}: JsonResponseBody<paths[${JSON.stringify(pathKey)}][${JSON.stringify(method)}]['responses'][${status}]>`
    )

    const schemaEntries = operations.map(
        ({ opKey, schema }) => `    ${JSON.stringify(opKey)}: ${JSON.stringify(schema)},`
    )

    const componentEntries = Object.entries(componentSchemas).map(
        ([name, schema]) => `    ${JSON.stringify(name)}: ${JSON.stringify(schema)},`
    )

    return [
        '// Generated by scripts/generate-api-validators.mjs from src/types/api.openapi.json. Do not edit.',
        '// Regenerate with `pnpm gen:api`; verified in CI by `pnpm check:api`.',
        "import type { paths } from './api.generated'",
        '',
        'export interface JsonSchemaNode {',
        '    $ref?: string',
        '    type?: string | readonly string[]',
        '    nullable?: boolean',
        '    const?: unknown',
        '    enum?: readonly unknown[]',
        '    required?: readonly string[]',
        '    properties?: Readonly<Record<string, JsonSchemaNode>>',
        '    items?: JsonSchemaNode | readonly JsonSchemaNode[]',
        '    additionalProperties?: JsonSchemaNode',
        '    anyOf?: readonly JsonSchemaNode[]',
        '    oneOf?: readonly JsonSchemaNode[]',
        '    allOf?: readonly JsonSchemaNode[]',
        '}',
        '',
        "type JsonResponseBody<R> = R extends { content: { 'application/json': infer Body } } ? Body : never",
        '',
        'export interface OpenApiResponseMap {',
        ...mapEntries,
        '}',
        '',
        'export type OpenApiValidatedOperation = keyof OpenApiResponseMap',
        '',
        'export const OPENAPI_COMPONENT_SCHEMAS: Readonly<Record<string, JsonSchemaNode>> = {',
        ...componentEntries,
        '}',
        '',
        'export const OPENAPI_RESPONSE_SCHEMAS: Readonly<Record<OpenApiValidatedOperation, JsonSchemaNode>> = {',
        ...schemaEntries,
        '}',
        '',
    ].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const text = renderApiValidators(extractOpenApiValidators())
    if (process.argv.includes('--print')) process.stdout.write(text)
    else writeFileSync(OUTPUT, text)
}
