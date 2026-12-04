import type {
    AveniaLimits,
    BridgeLimits,
    LimitsProvider,
    MantecaLimit,
    MonthlyRoom,
    UserLimitsResponse,
} from '@/interfaces/interfaces'
import { isRecord } from '@/utils/is-record'

// A Record, so a provider the type adds fails the build here until it is listed.
const KNOWN_UNAVAILABLE: Record<LimitsProvider, true> = { manteca: true, avenia: true }
const KNOWN_MANTECA_TYPES: Record<MantecaLimit['type'], true> = { EXCHANGE: true, REMITTANCE: true }

const isLimitsProvider = (value: unknown): value is LimitsProvider =>
    typeof value === 'string' && Object.hasOwn(KNOWN_UNAVAILABLE, value)

const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string'

const isMantecaType = (value: unknown): value is MantecaLimit['type'] =>
    typeof value === 'string' && Object.hasOwn(KNOWN_MANTECA_TYPES, value)

// Manteca's figures pass through the API as Manteca sent them: a finite number reads as its string.
const asAmount = (value: unknown): string | null =>
    typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : null

/** A Manteca limit row, `undefined` for a row of a type this build does not know, or null when malformed. */
function parseMantecaLimit(value: unknown): MantecaLimit | undefined | null {
    if (!isRecord(value) || typeof value.type !== 'string') return null
    const { exchangeCountry, asset } = value
    const yearlyLimit = asAmount(value.yearlyLimit)
    const availableYearlyLimit = asAmount(value.availableYearlyLimit)
    const monthlyLimit = asAmount(value.monthlyLimit)
    const availableMonthlyLimit = asAmount(value.availableMonthlyLimit)
    if (
        typeof exchangeCountry !== 'string' ||
        typeof asset !== 'string' ||
        yearlyLimit === null ||
        availableYearlyLimit === null ||
        monthlyLimit === null ||
        availableMonthlyLimit === null
    )
        return null
    if (!isMantecaType(value.type)) return undefined
    return {
        exchangeCountry,
        type: value.type,
        asset,
        yearlyLimit,
        availableYearlyLimit,
        monthlyLimit,
        availableMonthlyLimit,
    }
}

function parseBridgeLimits(value: unknown): BridgeLimits | null {
    if (!isRecord(value)) return null
    const { onRampPerTransaction, offRampPerTransaction, asset } = value
    if (typeof onRampPerTransaction !== 'string' || typeof offRampPerTransaction !== 'string') return null
    return typeof asset === 'string' ? { onRampPerTransaction, offRampPerTransaction, asset } : null
}

function parseMonthlyRoom(value: unknown): MonthlyRoom | null {
    if (!isRecord(value) || !isStringOrNull(value.brlLeft) || !isStringOrNull(value.usdLeft)) return null
    return typeof value.blocked === 'boolean'
        ? { brlLeft: value.brlLeft, usdLeft: value.usdLeft, blocked: value.blocked }
        : null
}

function parseAveniaLimits(value: unknown): AveniaLimits | null {
    if (!isRecord(value) || value.currency !== 'BRL') return null
    const deposit = parseMonthlyRoom(value.deposit)
    const payout = parseMonthlyRoom(value.payout)
    return deposit && payout ? { currency: 'BRL', deposit, payout } : null
}

/**
 * The body of GET /users/limits, or null when it does not have that shape.
 * `response.json()` is untyped: without this check an `unavailable` that was
 * not a list crashed the Manteca add-money screen on `unavailable.includes`
 * (PEANUT-UI-V2W).
 *
 * `avenia` and `unavailable` are absent on an API before M5: absent reads as
 * no Avenia account and nothing unavailable. A provider name this build does
 * not know is dropped from `unavailable`, and so is a Manteca row of an unknown type.
 */
export function parseUserLimits(value: unknown): UserLimitsResponse | null {
    // both providers are always named, null when the user holds none: `{}` is not an answer
    if (!isRecord(value) || value.manteca === undefined || value.bridge === undefined) return null

    let manteca: MantecaLimit[] | null = null
    if (value.manteca !== null) {
        if (!Array.isArray(value.manteca)) return null
        manteca = []
        for (const entry of value.manteca) {
            const limit = parseMantecaLimit(entry)
            if (limit === null) return null
            if (limit) manteca.push(limit)
        }
    }

    const bridge = value.bridge === null ? null : parseBridgeLimits(value.bridge)
    if (value.bridge !== null && !bridge) return null

    const avenia = value.avenia === undefined || value.avenia === null ? null : parseAveniaLimits(value.avenia)
    if (value.avenia != null && !avenia) return null

    if (value.unavailable !== undefined && !Array.isArray(value.unavailable)) return null
    const unavailable = ((value.unavailable as unknown[] | undefined) ?? []).filter(isLimitsProvider)

    return { manteca, bridge, avenia, unavailable }
}
