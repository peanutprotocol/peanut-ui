import type { UsdPayoutRailFees } from './services.types'

type UsdPayoutRail = UsdPayoutRailFees['rails'][number]['rail']

// A Record, so a rail the OpenAPI contract adds fails the build here until it is listed.
const KNOWN_RAILS: Record<UsdPayoutRail, true> = { ach: true, ach_same_day: true, wire: true }

const isKnownRail = (rail: string): rail is UsdPayoutRail => Object.hasOwn(KNOWN_RAILS, rail)

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The body of GET /bridge/offramp/rail-fees as the OpenAPI type, or null when
 * it does not have that shape. `response.json()` is untyped: without this
 * check a `{}` (the demo layer's answer for an unknown route) reached render
 * code typed as a full table (PEANUT-UI-V2F).
 *
 * A rail this build does not know is dropped, not rejected: a newer backend
 * then still offers the rails the app can show.
 */
export function parseUsdPayoutRailFees(value: unknown): UsdPayoutRailFees | null {
    if (!isRecord(value) || value.currency !== 'USD' || typeof value.minimumAfterFeeUsd !== 'string') return null
    if (!Array.isArray(value.rails)) return null
    const rails: UsdPayoutRailFees['rails'] = []
    for (const entry of value.rails) {
        if (!isRecord(entry) || typeof entry.rail !== 'string' || typeof entry.feeUsd !== 'string') return null
        if (isKnownRail(entry.rail)) rails.push({ rail: entry.rail, feeUsd: entry.feeUsd })
    }
    return { currency: 'USD', minimumAfterFeeUsd: value.minimumAfterFeeUsd, rails }
}
