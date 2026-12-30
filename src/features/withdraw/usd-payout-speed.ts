/**
 * The speeds a USD bank withdrawal can take (TASK-23054).
 *
 * Standard ACH is the default; same-day ACH is an opt-in on it, with a fee of
 * its own while the backend charges one. The backend sets, counts and charges
 * every fee (GET /bridge/offramp/rail-fees): the wire's, same-day ACH's and the
 * payout fee (TASK-26216). The app never holds a number or a sum of its own.
 */

export const USD_PAYOUT_SPEEDS = ['ach', 'ach_same_day', 'wire'] as const
export type UsdPayoutSpeed = (typeof USD_PAYOUT_SPEEDS)[number]
export const DEFAULT_USD_PAYOUT_SPEED: UsdPayoutSpeed = 'ach'

/** Why a speed cannot be picked for this withdrawal. */
export type UsdPayoutSpeedBlock = 'belowMinimum' | 'accountCannotTake'

export interface UsdPayoutFeeParts {
    /** 0 when the fee has no percentage. */
    percent: number
    /** The rest of the fee: its flat part, the part of a small payout, and what the rail or same day adds. */
    fixedUsd: number
}

/** What a withdrawal costs by one speed. The three always add up: `totalUsd` is what the bank gets plus the fee. */
export interface UsdPayoutQuote {
    feeUsd: string
    bankReceivesUsd: string
    /** What leaves the balance. */
    totalUsd: string
}

export interface UsdPayoutSpeedOption {
    speed: UsdPayoutSpeed
    /** Absent while the backend has not priced this sum: nothing may be confirmed then. */
    quote?: UsdPayoutQuote
    /** What the rail itself costs, the same for any sum. */
    railFeeUsd: string
    /** The least total this speed can send. */
    minimumUsd: string
    /** The payout fee is part of the fee: more than the wire's own, which predates it. */
    hasPayoutFee: boolean
    /** What the fee is made of; absent while no payout fee is part of it. */
    feeParts?: UsdPayoutFeeParts
    block: UsdPayoutSpeedBlock | null
}

export interface UsdRailFees {
    minimumAfterFeeUsd: string
    rails: ({
        rail: string
        feeUsd: string
        railFeeUsd: string
        smallPayoutFeeUsd?: string
        minimumUsd: string
    } & Partial<UsdPayoutQuote>)[]
    schedule?: { active: boolean; bps: number; flatUsd: string }
}

const cents = (usd: number | string) => Math.round(Number(usd) * 100)

/**
 * The speeds to offer, in order, each with its quote and whether it can be
 * picked. A speed the fee table does not list is not offered, except standard
 * ACH: after a failed read it stays, with no quote.
 *
 * `supportedRails` is the provider's own answer for this account
 * (`payment_rails.supported`); undefined means it did not say, and the
 * provider then decides at transfer time.
 */
export function usdPayoutSpeedOptions({
    fees,
    supportedRails,
}: {
    fees: UsdRailFees | null | undefined
    supportedRails?: string[]
}): UsdPayoutSpeedOption[] {
    return USD_PAYOUT_SPEEDS.flatMap((speed): UsdPayoutSpeedOption[] => {
        const listed = fees?.rails.find((rail) => rail.rail === speed)
        if (!fees || !listed) {
            if (speed !== DEFAULT_USD_PAYOUT_SPEED) return []
            return [{ speed, railFeeUsd: '0.00', minimumUsd: '1.00', hasPayoutFee: false, block: null }]
        }
        const { feeUsd, railFeeUsd, smallPayoutFeeUsd = '0.00', minimumUsd, bankReceivesUsd, totalUsd } = listed
        // Only a wire can be refused by the account. Same-day ACH goes out next-day
        // where the bank cannot take same-day (apidocs, processing windows). Any
        // speed with a fee must leave the bank the provider's minimum.
        const isShort =
            cents(feeUsd) > 0 &&
            bankReceivesUsd !== undefined &&
            Number(bankReceivesUsd) < Number(fees.minimumAfterFeeUsd)
        const block: UsdPayoutSpeedBlock | null =
            speed === 'wire' && supportedRails && !supportedRails.includes(speed)
                ? 'accountCannotTake'
                : isShort
                  ? 'belowMinimum'
                  : null
        const payoutFeeCents = cents(feeUsd) - cents(railFeeUsd)
        const schedule = fees.schedule
        return [
            {
                speed,
                ...(bankReceivesUsd !== undefined && totalUsd !== undefined
                    ? { quote: { feeUsd, bankReceivesUsd, totalUsd } }
                    : {}),
                railFeeUsd,
                minimumUsd,
                hasPayoutFee: payoutFeeCents > 0 || (speed !== 'wire' && cents(railFeeUsd) > 0),
                block,
                ...(schedule?.active && payoutFeeCents > 0
                    ? {
                          feeParts: {
                              percent: schedule.bps / 100,
                              fixedUsd: (cents(schedule.flatUsd) + cents(railFeeUsd) + cents(smallPayoutFeeUsd)) / 100,
                          },
                      }
                    : {}),
            },
        ]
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
