/**
 * The speeds a USD bank withdrawal can take (TASK-23054).
 *
 * Standard ACH is the free default; same-day ACH is an opt-in on it. The backend
 * sets and charges every fee (GET /bridge/offramp/rail-fees): the wire's, and
 * same-day ACH's while it is switched on (TASK-26216). The app never holds a
 * number of its own. The provider withholds the fee from the payout, so the
 * bank receives the amount less the fee.
 */

export const USD_PAYOUT_SPEEDS = ['ach', 'ach_same_day', 'wire'] as const
export type UsdPayoutSpeed = (typeof USD_PAYOUT_SPEEDS)[number]
export const DEFAULT_USD_PAYOUT_SPEED: UsdPayoutSpeed = 'ach'

/** Why a speed cannot be picked for this withdrawal. */
export type UsdPayoutSpeedBlock = 'belowMinimum' | 'accountCannotTake'

export interface UsdPayoutSpeedOption {
    speed: UsdPayoutSpeed
    /** Fee in USD, two decimals; null when the fee table does not say. */
    feeUsd: string | null
    /** What reaches the bank, when the backend priced this amount. Only then is `feeUsd` a quote to send back. */
    bankReceivesUsd?: string
    /** The least this speed can send: the fee plus the provider's minimum. */
    minimumUsd: string
    block: UsdPayoutSpeedBlock | null
}

export interface UsdRailFees {
    minimumAfterFeeUsd: string
    rails: { rail: string; feeUsd: string; bankReceivesUsd?: string }[]
}

const cents = (usd: number | string) => Math.round(Number(usd) * 100)

/**
 * The speeds to offer, in order, each with its fee and whether it can be
 * picked. A speed the fee table does not list is not offered, except standard
 * ACH: after a failed read it stays, at an unknown fee.
 *
 * `supportedRails` is the provider's own answer for this account
 * (`payment_rails.supported`); undefined means it did not say, and the
 * provider then decides at transfer time.
 */
export function usdPayoutSpeedOptions({
    fees,
    amountUsd,
    supportedRails,
}: {
    fees: UsdRailFees | null | undefined
    amountUsd: number
    supportedRails?: string[]
}): UsdPayoutSpeedOption[] {
    const minimumAfterFee = Number(fees?.minimumAfterFeeUsd ?? 1)
    return USD_PAYOUT_SPEEDS.flatMap((speed): UsdPayoutSpeedOption[] => {
        const listed = fees?.rails.find((rail) => rail.rail === speed)
        if (!listed && speed !== DEFAULT_USD_PAYOUT_SPEED) return []
        const feeUsd = listed?.feeUsd ?? null
        const knownFeeUsd = feeUsd ?? '0.00'
        const minimum = (cents(knownFeeUsd) + cents(minimumAfterFee)) / 100
        // Only a wire can be refused by the account. Same-day ACH goes out next-day
        // where the bank cannot take same-day (apidocs, processing windows). Any
        // speed with a fee needs an amount that covers it.
        const block: UsdPayoutSpeedBlock | null =
            speed === 'wire' && supportedRails && !supportedRails.includes(speed)
                ? 'accountCannotTake'
                : Number(knownFeeUsd) > 0 && !(amountUsd >= minimum)
                  ? 'belowMinimum'
                  : null
        return [{ speed, feeUsd, bankReceivesUsd: listed?.bankReceivesUsd, minimumUsd: minimum.toFixed(2), block }]
    })
}

/**
 * The speed the withdrawal goes out on: the one asked for when it can be
 * picked, else the default. A blocked wire never reaches the provider. The
 * default itself can be blocked by an amount under its fee: the caller checks.
 */
export function effectiveUsdPayoutSpeed(options: UsdPayoutSpeedOption[], asked: UsdPayoutSpeed): UsdPayoutSpeed {
    const option = options.find((candidate) => candidate.speed === asked)
    return option && !option.block ? asked : DEFAULT_USD_PAYOUT_SPEED
}

/** What reaches the bank: the amount sent less the fee, in cents. */
export function usdAmountReceived(amountUsd: number, feeUsd: string): string {
    const cents = Math.round(amountUsd * 100) - Math.round(Number(feeUsd) * 100)
    return (Math.max(cents, 0) / 100).toFixed(2)
}
