import { resolveSpendableBalanceState, type SpendableBalanceInputs } from '../spendableBalanceState'

const usd = (amount: number) => BigInt(Math.round(amount * 1e6))

const base = (overrides: Partial<SpendableBalanceInputs> = {}): SpendableBalanceInputs => ({
    demoMode: false,
    liveTotal: undefined,
    isRainKnown: false,
    hasReadError: false,
    stableTotal: undefined,
    lastKnownTotal: undefined,
    isRetrying: false,
    ...overrides,
})

describe('resolveSpendableBalanceState', () => {
    it('returns ready on a healthy live read', () => {
        expect(resolveSpendableBalanceState(base({ liveTotal: usd(412.5), isRainKnown: true }))).toEqual({
            status: 'ready',
            amount: usd(412.5),
        })
    })

    it('holds the last settled total during a healthy background refetch to avoid mid-move skew', () => {
        expect(
            resolveSpendableBalanceState(
                base({
                    liveTotal: usd(500),
                    isRainKnown: true,
                    stableTotal: usd(400),
                    isRetrying: true,
                })
            )
        ).toEqual({
            status: 'ready',
            amount: usd(400),
        })
    })

    it('returns loading while initial reads are pending with no previous value', () => {
        expect(resolveSpendableBalanceState(base({ isRetrying: true }))).toEqual({ status: 'loading' })
        expect(resolveSpendableBalanceState(base({ liveTotal: 0n, isRainKnown: false, isRetrying: true }))).toEqual({
            status: 'loading',
        })
    })

    it('returns unavailable (never 0) when a read fails and no previous value exists', () => {
        expect(
            resolveSpendableBalanceState(base({ isRainKnown: true, hasReadError: true, isRetrying: false }))
        ).toEqual({ status: 'unavailable', isRetrying: false })

        expect(
            resolveSpendableBalanceState(
                base({ liveTotal: 0n, isRainKnown: false, hasReadError: true, isRetrying: true })
            )
        ).toEqual({ status: 'unavailable', isRetrying: true })
    })

    it('returns stale with the persisted cache when wallet RPC fails after Rain answered', () => {
        expect(
            resolveSpendableBalanceState(
                base({
                    liveTotal: undefined,
                    isRainKnown: true,
                    hasReadError: true,
                    lastKnownTotal: usd(420),
                    isRetrying: false,
                })
            )
        ).toEqual({
            status: 'stale',
            amount: usd(420),
            failed: true,
            isRetrying: false,
        })
    })

    it('flags a cached 0n as stale instead of treating 0n as falsy', () => {
        expect(
            resolveSpendableBalanceState(
                base({
                    liveTotal: undefined,
                    isRainKnown: true,
                    hasReadError: false,
                    lastKnownTotal: 0n,
                    isRetrying: true,
                })
            )
        ).toEqual({
            status: 'stale',
            amount: 0n,
            failed: false,
            isRetrying: true,
        })
    })

    it('holds the session-settled balance as stale when a subsequent refetch fails', () => {
        expect(
            resolveSpendableBalanceState(
                base({
                    liveTotal: usd(400),
                    isRainKnown: true,
                    hasReadError: true,
                    stableTotal: usd(400),
                    lastKnownTotal: usd(350),
                    isRetrying: false,
                })
            )
        ).toEqual({
            status: 'stale',
            amount: usd(400),
            failed: true,
            isRetrying: false,
        })
    })

    it('prefers a backend-served stale balance over an older localStorage cache on cold start', () => {
        expect(
            resolveSpendableBalanceState(
                base({
                    liveTotal: usd(35),
                    isRainKnown: true,
                    hasReadError: true,
                    lastKnownTotal: usd(80),
                })
            )
        ).toEqual({
            status: 'stale',
            amount: usd(35),
            failed: true,
            isRetrying: false,
        })
    })

    it('returns ready immediately in demo mode', () => {
        expect(resolveSpendableBalanceState(base({ demoMode: true, liveTotal: usd(42) }))).toEqual({
            status: 'ready',
            amount: usd(42),
        })
    })
})
