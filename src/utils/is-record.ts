/** A plain JSON object, as an API body or one of its entries must be before its fields are read. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
