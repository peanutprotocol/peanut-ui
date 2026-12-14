import { isSpendWarmupUsable, SPEND_WARMUP_MAX_AGE_MS, takeWarmRead, type SpendWarmup } from '../spendWarmup'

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

describe('takeWarmRead', () => {
    let now = 0
    beforeEach(() => {
        now = 1_000
        jest.spyOn(Date, 'now').mockImplementation(() => now)
    })
    afterEach(() => jest.restoreAllMocks())

    // a read the test settles by hand, after moving the clock
    const pendingRead = () => {
        let settle!: (value: bigint | undefined) => void
        const read = new Promise<bigint | undefined>((resolve) => (settle = resolve))
        return { read, settle }
    }
    const warmWith = (nonce: Promise<bigint | undefined>, made: object = client): SpendWarmup => ({
        client: made,
        startedAt: 1_000,
        smartBalance: Promise.resolve(5_000_000n),
        nonce,
    })

    it('a read that settles within the 10 s is used', async () => {
        const { read, settle } = pendingRead()
        const taken = takeWarmRead(warmWith(read), client, 'nonce')
        now = 1_000 + SPEND_WARMUP_MAX_AGE_MS
        settle(7n)
        await expect(taken).resolves.toBe(7n)
    })

    it('a read that settles after the 10 s is not used: the account may have changed while it was awaited', async () => {
        const { read, settle } = pendingRead()
        const taken = takeWarmRead(warmWith(read), client, 'nonce')
        now = 1_001 + SPEND_WARMUP_MAX_AGE_MS
        settle(7n)
        await expect(taken).resolves.toBeUndefined()
    })

    it.each([
        ['already older than 10 s', 1_001 + SPEND_WARMUP_MAX_AGE_MS, client],
        ['made for another client', 1_000, {}],
    ])('a warm-up %s is not used, and its read is not awaited', async (_label, at, made) => {
        now = at
        // a read that never settles: awaiting it would lose the race below
        const taken = takeWarmRead(warmWith(pendingRead().read, made), client, 'nonce')
        const notAwaited = new Promise((resolve) => setTimeout(() => resolve('awaited'), 0))
        await expect(Promise.race([taken, notAwaited])).resolves.toBeUndefined()
    })

    it('a read that failed is not used', async () => {
        await expect(takeWarmRead(warmWith(Promise.resolve(undefined)), client, 'nonce')).resolves.toBeUndefined()
    })

    it('takes the warm balance the same way', async () => {
        await expect(takeWarmRead(warmWith(Promise.resolve(7n)), client, 'smartBalance')).resolves.toBe(5_000_000n)
    })
})
