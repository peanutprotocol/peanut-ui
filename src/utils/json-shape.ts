import { isRecord } from '@/utils/is-record'

/**
 * Checks an untyped API body against the fields its screens read. A check
 * returns null when the value fits, or the JSON pointer (RFC 6901) of the
 * first field that does not, relative to the value. The pointer is what goes
 * to telemetry: it names the field, never its value.
 */
export type ShapeCheck = (value: unknown) => string | null

/** A body narrowed to its type, or where it stops fitting. */
export type Narrowed<T> = { ok: true; value: T } | { ok: false; pointer: string }

const fits =
    (test: (value: unknown) => boolean): ShapeCheck =>
    (value) =>
        test(value) ? null : ''

export const text = fits((value) => typeof value === 'string')
export const finite = fits((value) => typeof value === 'number' && Number.isFinite(value))
export const bool = fits((value) => typeof value === 'boolean')
export const anyRecord = fits(isRecord)

/** A string from a closed set: a Record, so a value the contract adds fails the build until it is listed. */
export const oneOf = (values: Record<string, true>) =>
    fits((value) => typeof value === 'string' && Object.hasOwn(values, value))

export const optional =
    (check: ShapeCheck): ShapeCheck =>
    (value) =>
        value === undefined ? null : check(value)

export const nullable =
    (check: ShapeCheck): ShapeCheck =>
    (value) =>
        value === null ? null : check(value)

export const list =
    (entry: ShapeCheck): ShapeCheck =>
    (value) => {
        if (!Array.isArray(value)) return ''
        for (let index = 0; index < value.length; index++) {
            const pointer = entry(value[index])
            if (pointer !== null) return `/${index}${pointer}`
        }
        return null
    }

export const record =
    (fields: Record<string, ShapeCheck>): ShapeCheck =>
    (value) => {
        if (!isRecord(value)) return ''
        for (const [key, check] of Object.entries(fields)) {
            const pointer = check(value[key])
            if (pointer !== null) return `/${key.replace(/~/g, '~0').replace(/\//g, '~1')}${pointer}`
        }
        return null
    }

/**
 * The body as its type once `check` passes. The body itself is returned, so a
 * field the check does not list still reaches its reader.
 */
export function narrow<T>(value: unknown, check: ShapeCheck): Narrowed<T> {
    const pointer = check(value)
    return pointer === null ? { ok: true, value: value as T } : { ok: false, pointer }
}

/** The pointer as a URI fragment (RFC 6901 section 6): `#` for the whole body, `#/cards/0/id` for a field. */
export const pointerFragment = (pointer: string) => `#${pointer}`
