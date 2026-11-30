const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/** A fixture override on top of a base answer. Objects merge key by key; arrays and primitives replace, so `[]` empties a list. */
export function mergeFixtureAnswer(base: unknown, patch: unknown): unknown {
    if (!isPlainObject(base) || !isPlainObject(patch)) return patch
    const out: Record<string, unknown> = { ...base }
    for (const [key, value] of Object.entries(patch)) out[key] = mergeFixtureAnswer(out[key], value)
    return out
}
