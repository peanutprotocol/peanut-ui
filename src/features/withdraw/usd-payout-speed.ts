/**
 * The speeds a USD bank withdrawal can take (TASK-23054).
 *
 * Standard ACH is the default; same-day ACH is an opt-in on it, with a fee of
 * its own while the backend charges one. The backend sets and charges every fee
 * (GET /bridge/offramp/rail-fees): the wire's, same-day ACH's and the payout fee
 * (TASK-26216). The app never holds a number of its own. The provider withholds
 * the fee from the payout, so the bank receives the amount less the fee.
 */

export const USD_PAYOUT_SPEEDS = ['ach', 'ach_same_day', 'wire'] as const
export type UsdPayoutSpeed = (typeof USD_PAYOUT_SPEEDS)[number]
export const DEFAULT_USD_PAYOUT_SPEED: UsdPayoutSpeed = 'ach'

/** Why a speed cannot be picked for this withdrawal. */
export type UsdPayoutSpeedBlock = 'belowMinimum' | 'accountCannotTake'

export interface UsdPayoutFeeParts {
    percent: number
    /** The rest of the fee: what the rail or same day adds. */
    fixedUsd: number
}

export interface UsdPayoutSpeedOption {
    speed: UsdPayoutSpeed
    /** Total fee in USD for this amount, two decimals; null when the fee table does not say. */
    feeUsd: string | null
    /** What reaches the bank, when the backend priced this amount. Only then is `feeUsd` a quote to send back. */
    bankReceivesUsd?: string
    /** The least this speed can send: the fee plus the provider's minimum. */
    minimumUsd: string
    /** The payout fee is part of `feeUsd`: more than the wire's own fee, which predates it. */
    hasPayoutFee: boolean
    /** What `feeUsd` is made of; absent while no percentage is part of it. */
    feeParts?: UsdPayoutFeeParts
    block: UsdPayoutSpeedBlock | null
}

export interface UsdRailFees {
    minimumAfterFeeUsd: string
    rails: { rail: string; feeUsd: string; bankReceivesUsd?: string }[]
    schedule?: UsdPayoutSchedule
    /** One fee here comes from a refused create, which answers with the total alone. */
    isFromRefusal?: boolean
}

/** The payout fee: `flatUsd` plus `bps` on what is above the free part of the month. */
interface UsdPayoutSchedule {
    active: boolean
    bps: number
    flatUsd: string
    freeRemainingUsd: string
}

const cents = (usd: number | string) => Math.round(Number(usd) * 100)

function payoutFeeCents(amountCents: number, schedule: UsdPayoutSchedule | undefined): number {
    const chargedCents = schedule?.active ? amountCents - cents(schedule.freeRemainingUsd) : 0
    if (!schedule || !(chargedCents > 0)) return 0
    return cents(schedule.flatUsd) + Math.round((chargedCents * schedule.bps) / 10_000)
}

/**
 * The least a rail can send. A percentage fee grows with the amount, so the fee
 * quoted for a smaller amount is too low for the minimum: add what is short
 * until the bank gets the provider's minimum. The fee never falls as the amount
 * grows, so this never passes the least amount.
 */
function minimumCents(
    feeUsd: string,
    amountUsd: number,
    minimumAfterFeeUsd: number,
    schedule?: UsdPayoutSchedule,
    fromCents = 0
) {
    // what the rail itself costs (the wire's $20), the same at any amount
    const railCents = cents(feeUsd) - payoutFeeCents(cents(amountUsd), schedule)
    const start = railCents + cents(minimumAfterFeeUsd)
    let amount = Math.max(start, fromCents)
    // the bound only stops a broken schedule: a real one settles within a few steps
    for (let step = 0; step < 100; step++) {
        const shortCents = start - (amount - payoutFeeCents(amount, schedule))
        if (shortCents <= 0) break
        amount += shortCents
    }
    return amount
}

function payoutFeeParts(
    feeUsd: string,
    amountUsd: number,
    schedule: UsdPayoutSchedule | undefined
): UsdPayoutFeeParts | undefined {
    const percentCents = schedule ? payoutFeeCents(cents(amountUsd), { ...schedule, flatUsd: '0' }) : 0
    if (!schedule || !(percentCents > 0)) return undefined
    return { percent: schedule.bps / 100, fixedUsd: Math.max(0, cents(feeUsd) - percentCents) / 100 }
}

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
        const lowest = minimumCents(knownFeeUsd, amountUsd, minimumAfterFee, fees?.schedule)
        // a fixed part that starts above the free month can leave too little on an amount past `lowest`
        const short = listed?.bankReceivesUsd !== undefined && Number(listed.bankReceivesUsd) < minimumAfterFee
        const minimum =
            (short && cents(amountUsd) >= lowest
                ? minimumCents(knownFeeUsd, amountUsd, minimumAfterFee, fees?.schedule, cents(amountUsd))
                : lowest) / 100
        // Only a wire can be refused by the account. Same-day ACH goes out next-day
        // where the bank cannot take same-day (apidocs, processing windows). Any
        // speed with a fee needs an amount that covers it.
        const block: UsdPayoutSpeedBlock | null =
            speed === 'wire' && supportedRails && !supportedRails.includes(speed)
                ? 'accountCannotTake'
                : Number(knownFeeUsd) > 0 && !(amountUsd >= minimum)
                  ? 'belowMinimum'
                  : null
        // a wire has a fee of its own; until the table is read again, a refused quote says that the fee changed
        const hasPayoutFee =
            Number(knownFeeUsd) > 0 &&
            (speed !== 'wire' || !!fees?.isFromRefusal || payoutFeeCents(cents(amountUsd), fees?.schedule) > 0)
        return [
            {
                speed,
                feeUsd,
                bankReceivesUsd: listed?.bankReceivesUsd,
                minimumUsd: minimum.toFixed(2),
                hasPayoutFee,
                block,
                feeParts: payoutFeeParts(knownFeeUsd, amountUsd, fees?.schedule),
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

/**
 * The amount to withdraw so that the bank gets `receivedUsd` by this speed, from the fee table read
 * for `amountUsd`; null when the table does not list the speed. Only what to ask the API for: the
 * review shows and sends the API's own quote for it.
 */
export function usdAmountToReceive({
    fees,
    speed,
    amountUsd,
    receivedUsd,
}: {
    fees: UsdRailFees | null | undefined
    speed: UsdPayoutSpeed
    amountUsd: number
    receivedUsd: number
}): string | null {
    const listed = fees?.rails.find(({ rail }) => rail === speed)
    if (!listed || !(receivedUsd > 0)) return null
    return String(minimumCents(listed.feeUsd, amountUsd, receivedUsd, fees?.schedule) / 100)
}

/** What reaches the bank: the amount sent less the fee, in cents. */
export function usdAmountReceived(amountUsd: number, feeUsd: string): string {
    const cents = Math.round(amountUsd * 100) - Math.round(Number(feeUsd) * 100)
    return (Math.max(cents, 0) / 100).toFixed(2)
}
