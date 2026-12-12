import { isSpendWarmupUsable, SPEND_WARMUP_MAX_AGE_MS, type SpendWarmup } from '../spendWarmup'

const client = {}
const warmup = (startedAt: number, made: object = client): SpendWarmup => ({
    client: made,
    startedAt,
    smartBalance: Promise.resolve(5_000_000n),
    nonce: Promise.resolve(7n),
})

describe('isSpendWarmupUsable', () => {
    it('a warm-up for this client, made within the last 10 s, may be used', () => {
        expect(isSpendWarmupUsable(warmup(1_000), client, 1_000)).toBe(true)
        expect(isSpendWarmupUsable(warmup(1_000), client, 1_000 + SPEND_WARMUP_MAX_AGE_MS)).toBe(true)
    })

    it('a warm-up older than 10 s is read again: the user may have waited on a notice', () => {
        expect(SPEND_WARMUP_MAX_AGE_MS).toBe(10_000)
        expect(isSpendWarmupUsable(warmup(1_000), client, 1_001 + SPEND_WARMUP_MAX_AGE_MS)).toBe(false)
    })

    it('a warm-up made for another client object is never used: a rebuilt client is another signer', () => {
        expect(isSpendWarmupUsable(warmup(1_000, {}), client, 1_000)).toBe(false)
    })

    it('no warm-up, or a clock that went back, reads as before', () => {
        expect(isSpendWarmupUsable(null, client, 1_000)).toBe(false)
        expect(isSpendWarmupUsable(undefined, client, 1_000)).toBe(false)
        expect(isSpendWarmupUsable(warmup(1_000), client, 999)).toBe(false)
    })
})
