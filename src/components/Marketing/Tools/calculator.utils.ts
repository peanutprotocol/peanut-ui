export interface TouristCalculatorInput {
    /** Local currency bill amount (e.g. ARS or BRL) or USD spend budget depending on `mode`. */
    amount: number
    /** 'usd' = user enters USD budget; 'local' = user enters local bill (ARS / BRL). */
    mode: 'usd' | 'local'
    /** Indicative local currency units per 1 USD on Peanut QR (e.g. 1200 ARS/USD or 5.75 BRL/USD). */
    peanutRate: number
    /** Foreign card issuer FX fee percentage (0 to 5, e.g. 3 for 3%). */
    cardFxFeePct: number
    /** Estimated card network exchange-rate gap vs Peanut QR rate in percent (0 to 25). Ignored when `liveCardRate` is set. */
    cardRateGapPct: number
    /** Live foreign-card tourist rate (local currency units per 1 USD before issuer fee). */
    liveCardRate?: number | null
}

export interface TouristCalculatorResult {
    valid: boolean
    peanutUsdCost: number
    peanutLocalAmount: number
    cardUsdCost: number
    cardLocalAmount: number
    /** Effective local currency per 1 USD on the foreign card after rate gap and FX fee. */
    cardEffectiveRate: number
    /** Positive when Peanut costs less USD (or delivers more local currency) than the foreign card. */
    usdDifference: number
    localDifference: number
    effectiveSavingsPct: number
}

export function clampNumber(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min
    return Math.min(max, Math.max(min, value))
}

/**
 * Pure comparison between paying a local merchant QR with Peanut (0% Peanut fee,
 * live indicative rate) vs a foreign credit/debit card (card network rate gap +
 * issuer foreign transaction fee).
 */
export function calculateTouristPaymentComparison(input: TouristCalculatorInput): TouristCalculatorResult {
    const amount = Number.isFinite(input.amount) && input.amount > 0 ? input.amount : 0
    const peanutRate = Number.isFinite(input.peanutRate) && input.peanutRate > 0 ? input.peanutRate : 0
    const cardFxFeePct = clampNumber(input.cardFxFeePct, 0, 10)
    const cardRateGapPct = clampNumber(input.cardRateGapPct, 0, 25)

    if (amount <= 0 || peanutRate <= 0) {
        return {
            valid: false,
            peanutUsdCost: 0,
            peanutLocalAmount: 0,
            cardUsdCost: 0,
            cardLocalAmount: 0,
            cardEffectiveRate: 0,
            usdDifference: 0,
            localDifference: 0,
            effectiveSavingsPct: 0,
        }
    }

    // When a live foreign-card rate is present, apply only the user's issuer FX fee on top of it.
    // Otherwise derive a hypothetical rate from Peanut's QR rate less the modeled card-network gap.
    const hasLiveCardRate =
        typeof input.liveCardRate === 'number' && Number.isFinite(input.liveCardRate) && input.liveCardRate > 0
    const cardBaseRate = hasLiveCardRate ? (input.liveCardRate as number) : peanutRate * (1 - cardRateGapPct / 100)
    const cardEffectiveRate = cardBaseRate / (1 + cardFxFeePct / 100)

    if (input.mode === 'usd') {
        const peanutUsdCost = amount
        const peanutLocalAmount = amount * peanutRate
        const cardUsdCost = amount
        const cardLocalAmount = amount * cardEffectiveRate
        const localDifference = peanutLocalAmount - cardLocalAmount
        // Extra USD a card would need to buy the exact same local currency amount.
        const cardUsdForSameLocal = cardEffectiveRate > 0 ? peanutLocalAmount / cardEffectiveRate : peanutUsdCost
        const usdDifference = cardUsdForSameLocal - peanutUsdCost
        const effectiveSavingsPct = cardUsdForSameLocal > 0 ? (usdDifference / cardUsdForSameLocal) * 100 : 0

        return {
            valid: true,
            peanutUsdCost,
            peanutLocalAmount,
            cardUsdCost,
            cardLocalAmount,
            cardEffectiveRate,
            usdDifference,
            localDifference,
            effectiveSavingsPct,
        }
    }

    // mode === 'local': user entered a bill in local currency (ARS or BRL)
    const peanutLocalAmount = amount
    const cardLocalAmount = amount
    const peanutUsdCost = amount / peanutRate
    const cardUsdCost = amount / cardEffectiveRate
    const usdDifference = cardUsdCost - peanutUsdCost
    const localDifference = usdDifference * peanutRate
    const effectiveSavingsPct = cardUsdCost > 0 ? (usdDifference / cardUsdCost) * 100 : 0

    return {
        valid: true,
        peanutUsdCost,
        peanutLocalAmount,
        cardUsdCost,
        cardLocalAmount,
        cardEffectiveRate,
        usdDifference,
        localDifference,
        effectiveSavingsPct,
    }
}
