import { list, narrow, nullable, oneOf, optional, pointerFragment, record, text } from '../json-shape'

const SHAPE = record({
    id: text,
    'a/b~c': optional(text),
    kind: oneOf({ one: true, two: true }),
    rows: list(record({ name: text })),
    note: nullable(text),
})
const BODY = { id: 'x', kind: 'one', rows: [{ name: 'a' }], note: null, extra: 1 }

describe('json-shape', () => {
    it('returns the body itself, extra fields included', () => {
        const narrowed = narrow(BODY, SHAPE)
        expect(narrowed).toEqual({ ok: true, value: BODY })
        expect(narrowed.ok && narrowed.value).toBe(BODY)
    })

    it.each([
        ['the whole body', 'abc', ''],
        ['a missing field', { ...BODY, id: undefined }, '/id'],
        ['a value outside the closed set', { ...BODY, kind: 'three' }, '/kind'],
        ['a list entry', { ...BODY, rows: [{ name: 'a' }, { name: 2 }] }, '/rows/1/name'],
        ['a null where none is allowed', { ...BODY, id: null }, '/id'],
        ['a key that needs escaping', { ...BODY, 'a/b~c': 5 }, '/a~1b~0c'],
    ])('points at %s', (_, body, pointer) => {
        expect(narrow(body, SHAPE)).toEqual({ ok: false, pointer })
    })

    it('writes the pointer as a URI fragment', () => {
        expect(pointerFragment('')).toBe('#')
        expect(pointerFragment('/rows/1/name')).toBe('#/rows/1/name')
    })
})
