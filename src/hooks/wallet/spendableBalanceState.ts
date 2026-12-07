/**
 * Explicit display state for the user's spendable balance (smart wallet + Rain
 * card collateral).
 *
 * Unknown is its own state, never 0:
 *  - `loading`     — first read in flight, no cached value yet
 *  - `ready`       — both live legs answered cleanly
 *  - `stale`       — showing the last known balance while refreshing or after a
 *                    read error (never overwritten with 0)
 *  - `unavailable` — a read failed and there is no previous balance to show
 */
export type SpendableBalanceState =
    | { status: 'loading' }
    | { status: 'ready'; amount: bigint }
    | { status: 'stale'; amount: bigint; failed: boolean; isRetrying: boolean }
    | { status: 'unavailable'; isRetrying: boolean }

export interface SpendableBalanceInputs {
    demoMode: boolean
    /** Live smart-account + Rain total when smart-account balance is known (or demo balance in demoMode). */
    liveTotal: bigint | undefined
    /** True when the Rain leg has an answer (including no card, or a served-stale Rain figure). */
    isRainKnown: boolean
    /** True when either the wallet balance read or Rain overview read failed (or backend flagged balanceUnavailable). */
    hasReadError: boolean
    /** Last both-settled total from this session (user-scoped). */
    stableTotal: bigint | undefined
    /** Last persisted total from localStorage (user-scoped, max age enforced by reader). */
    lastKnownTotal: bigint | undefined
    /** True while either query is actively fetching or retrying. */
    isRetrying: boolean
}

export function resolveSpendableBalanceState(input: SpendableBalanceInputs): SpendableBalanceState {
    const { demoMode, liveTotal, isRainKnown, hasReadError, stableTotal, lastKnownTotal, isRetrying } = input

    if (demoMode) {
        return liveTotal === undefined ? { status: 'loading' } : { status: 'ready', amount: liveTotal }
    }

    // Both live legs are healthy and have answers. During a normal background
    // refetch hold the last both-settled sum (`stableTotal`) so a smart↔card
    // move cannot briefly count the same funds twice.
    if (!hasReadError && isRainKnown && liveTotal !== undefined) {
        const amount = stableTotal !== undefined && isRetrying ? stableTotal : liveTotal
        return { status: 'ready', amount }
    }

    // At least one leg is still pending or failed. Prefer the most recent
    // known total: session-settled first (avoids mid-move skew), then a live +
    // backend-stale sum when Rain gave a fallback figure, then the persisted
    // last-known total from localStorage.
    const fallbackAmount = stableTotal ?? (isRainKnown ? liveTotal : undefined) ?? lastKnownTotal
    if (fallbackAmount !== undefined) {
        return { status: 'stale', amount: fallbackAmount, failed: hasReadError, isRetrying }
    }

    if (hasReadError) {
        return { status: 'unavailable', isRetrying }
    }

    return { status: 'loading' }
}
