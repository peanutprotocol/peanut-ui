import { act, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useHistoryEntry } from '@/hooks/useHistoryEntry'
import { apiFetch } from '@/utils/api-fetch'
import { isSettling, type HistoryEntry, type RewardsPaidBackView } from '@/utils/history.utils'
import { RewardsPaidBackRow } from '@/components/TransactionDetails/RewardsPaidBackRow'
import { renderWithIntl } from '@/test-utils/intl'

jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())
jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn() }))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '', PIX: '' }))

const mockApiFetch = apiFetch as jest.Mock

const NOW = Date.parse('2026-10-22T12:00:00.000Z')
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

const entry = (
    status: string,
    completedAt?: string,
    networkFeeStatus?: 'pending' | 'settled' | 'unknown'
): Pick<HistoryEntry, 'status' | 'completedAt' | 'extraData'> =>
    ({
        status,
        completedAt,
        extraData: { kind: 'CRYPTO_WITHDRAW', networkFeeStatus },
    }) as Pick<HistoryEntry, 'status' | 'completedAt' | 'extraData'>

describe('isSettling', () => {
    it.each([
        ['a pending row', entry('PENDING'), true],
        ['a processing row', entry('PROCESSING', undefined, 'pending'), true],
        ['a completed row with a settled fee', entry('COMPLETED', minutesAgo(1), 'settled'), false],
        ['a completed row with an unknown fee', entry('COMPLETED', minutesAgo(1), 'unknown'), false],
        ['a completed row of another kind (no fee status)', entry('COMPLETED', minutesAgo(1)), false],
        ['a completed row whose fee is pending, 1 minute in', entry('COMPLETED', minutesAgo(1), 'pending'), true],
        ['a completed row whose fee is pending, 9 minutes in', entry('COMPLETED', minutesAgo(9), 'pending'), true],
        // some legacy routes never report the delivery: stop asking
        ['a completed row whose fee is pending, 10 minutes in', entry('COMPLETED', minutesAgo(10), 'pending'), false],
        ['a completed row whose fee is pending, no completion date', entry('COMPLETED', undefined, 'pending'), false],
        ['a completed row whose fee is pending, unreadable date', entry('COMPLETED', 'not-a-date', 'pending'), false],
    ])('%s → %s', (_name, value, expected) => {
        expect(isSettling(value, NOW)).toBe(expected)
    })
})

function wrapper({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('useHistoryEntry', () => {
    beforeEach(() => {
        mockApiFetch.mockReset()
        mockApiFetch.mockResolvedValue({
            ok: true,
            json: () =>
                Promise.resolve({
                    uuid: 'intent-1',
                    type: 'TRANSACTION_INTENT',
                    timestamp: '2026-10-22T11:59:00.000Z',
                    amount: '64.5',
                    status: 'COMPLETED',
                    userRole: 'SENDER',
                    extraData: { kind: 'CRYPTO_WITHDRAW', networkFeeStatus: 'settled', networkFeeUsd: 1.43 },
                }),
        })
    })

    it('reads the entry by id and kind', async () => {
        const { result } = renderHook(() => useHistoryEntry('intent-1', 'CRYPTO_WITHDRAW'), { wrapper })

        await waitFor(() => expect(result.current.data).toBeDefined())
        expect(mockApiFetch).toHaveBeenCalledWith('/history/intent-1?kind=CRYPTO_WITHDRAW')
        expect(result.current.data?.extraData?.networkFeeUsd).toBe(1.43)
    })

    it('does not read when disabled, or without an id or a kind', () => {
        renderHook(() => useHistoryEntry('intent-1', 'CRYPTO_WITHDRAW', { enabled: false }), { wrapper })
        renderHook(() => useHistoryEntry(undefined, 'CRYPTO_WITHDRAW'), { wrapper })
        renderHook(() => useHistoryEntry('intent-1', undefined), { wrapper })

        expect(mockApiFetch).not.toHaveBeenCalled()
    })

    it('fails closed when a 200 response is missing required history fields', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: () => Promise.resolve({}),
        })

        const { result } = renderHook(() => useHistoryEntry('intent-1', 'CRYPTO_WITHDRAW'), { wrapper })

        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(result.current.data).toBeUndefined()
    })

    it('fails closed when a 200 response has a malformed recipientAccount object', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: () =>
                Promise.resolve({
                    uuid: 'intent-1',
                    type: 'TRANSACTION_INTENT',
                    timestamp: '2026-10-22T11:59:00.000Z',
                    amount: '64.5',
                    status: 'COMPLETED',
                    userRole: 'SENDER',
                    extraData: { kind: 'DIRECT_TRANSFER' },
                    recipientAccount: {},
                }),
        })

        const { result } = renderHook(() => useHistoryEntry('intent-1', 'DIRECT_TRANSFER'), { wrapper })

        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(result.current.data).toBeUndefined()
    })

    it('fails closed when a 200 response is missing extraData.kind', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: () =>
                Promise.resolve({
                    uuid: 'intent-1',
                    type: 'TRANSACTION_INTENT',
                    timestamp: '2026-10-22T11:59:00.000Z',
                    amount: '64.5',
                    status: 'COMPLETED',
                    userRole: 'RECIPIENT',
                    extraData: {},
                }),
        })

        const { result } = renderHook(() => useHistoryEntry('intent-1', 'CRYPTO_DEPOSIT'), { wrapper })

        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(result.current.data).toBeUndefined()
    })

    it('fails closed when a 200 response is missing or has an invalid userRole', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: () =>
                Promise.resolve({
                    uuid: 'intent-1',
                    type: 'TRANSACTION_INTENT',
                    timestamp: '2026-10-22T11:59:00.000Z',
                    amount: '64.5',
                    status: 'COMPLETED',
                    extraData: { kind: 'CRYPTO_WITHDRAW' },
                }),
        })

        const { result } = renderHook(() => useHistoryEntry('intent-1', 'CRYPTO_WITHDRAW'), { wrapper })

        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(result.current.data).toBeUndefined()
    })

    it('fails closed when a 200 response has a nonnumeric amount', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: () =>
                Promise.resolve({
                    uuid: 'intent-1',
                    type: 'TRANSACTION_INTENT',
                    timestamp: '2026-10-22T11:59:00.000Z',
                    amount: 'oops',
                    status: 'COMPLETED',
                    userRole: 'SENDER',
                    extraData: { kind: 'CRYPTO_WITHDRAW' },
                }),
        })

        const { result } = renderHook(() => useHistoryEntry('intent-1', 'CRYPTO_WITHDRAW'), { wrapper })

        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(result.current.data).toBeUndefined()
    })

    it('fails closed when a 200 response has an unsupported status', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: () =>
                Promise.resolve({
                    uuid: 'intent-1',
                    type: 'TRANSACTION_INTENT',
                    timestamp: '2026-10-22T11:59:00.000Z',
                    amount: '64.5',
                    status: 'NOT_REAL',
                    userRole: 'SENDER',
                    extraData: { kind: 'CRYPTO_WITHDRAW' },
                }),
        })

        const { result } = renderHook(() => useHistoryEntry('intent-1', 'CRYPTO_WITHDRAW'), { wrapper })

        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(result.current.data).toBeUndefined()
    })
})

describe('useHistoryEntry: how often it reads an entry that is still open', () => {
    const offramp = (status: string) => ({
        ok: true,
        json: () =>
            Promise.resolve({
                uuid: 'w1',
                type: 'TRANSACTION_INTENT',
                timestamp: '2026-12-07T10:00:00.000Z',
                amount: '92.5',
                status,
                userRole: 'SENDER',
                extraData: { kind: 'OFFRAMP', intentStatus: status === 'PENDING' ? 'PROCESSING' : status },
            }),
    })
    const failed = { ok: false, status: 503, json: () => Promise.resolve({}) }
    const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms))

    beforeEach(() => {
        jest.useFakeTimers()
        mockApiFetch.mockReset()
    })
    afterEach(() => jest.useRealTimers())

    it('reads a pending entry every 15 s for a caller that names no interval', async () => {
        mockApiFetch.mockResolvedValue(offramp('PENDING'))
        renderHook(() => useHistoryEntry('w1', 'OFFRAMP'), { wrapper })
        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))

        await advance(14_999)
        expect(mockApiFetch).toHaveBeenCalledTimes(1)
        await advance(1)
        expect(mockApiFetch).toHaveBeenCalledTimes(2)
    })

    it('reads every 15 s when the caller returns no interval', async () => {
        mockApiFetch.mockResolvedValue(offramp('PENDING'))
        renderHook(() => useHistoryEntry('w1', 'OFFRAMP', { pollMs: () => undefined }), { wrapper })
        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))

        await advance(14_999)
        expect(mockApiFetch).toHaveBeenCalledTimes(1)
        await advance(1)
        expect(mockApiFetch).toHaveBeenCalledTimes(2)
    })

    it("reads at the caller's interval while the entry is open, and stops once it completes", async () => {
        mockApiFetch
            .mockResolvedValueOnce(offramp('PENDING'))
            .mockResolvedValueOnce(offramp('PENDING'))
            .mockResolvedValue(offramp('COMPLETED'))
        const { result } = renderHook(() => useHistoryEntry('w1', 'OFFRAMP', { pollMs: () => 3_000 }), { wrapper })
        await waitFor(() => expect(result.current.data?.status).toBe('PENDING'))

        await advance(3_000)
        expect(mockApiFetch).toHaveBeenCalledTimes(2)
        await advance(3_000)
        expect(mockApiFetch).toHaveBeenCalledTimes(3)
        expect(result.current.data?.status).toBe('COMPLETED')

        // a completed entry is final, whatever the caller asks
        await advance(60_000)
        expect(mockApiFetch).toHaveBeenCalledTimes(3)
    })

    it('gives up after a failed first read for a caller that names no interval', async () => {
        mockApiFetch.mockResolvedValue(failed)
        const { result } = renderHook(() => useHistoryEntry('w1', 'OFFRAMP'), { wrapper })
        await waitFor(() => expect(result.current.isError).toBe(true))

        await advance(60_000)
        expect(mockApiFetch).toHaveBeenCalledTimes(1)
    })

    it("tries a failed first read again at the caller's interval, and shows the entry once a read succeeds", async () => {
        mockApiFetch.mockResolvedValueOnce(failed).mockResolvedValueOnce(failed).mockResolvedValue(offramp('COMPLETED'))
        const { result } = renderHook(() => useHistoryEntry('w1', 'OFFRAMP', { pollMs: () => 3_000 }), { wrapper })
        await waitFor(() => expect(result.current.isError).toBe(true))

        await advance(6_000)
        expect(mockApiFetch).toHaveBeenCalledTimes(3)
        expect(result.current.data?.status).toBe('COMPLETED')
    })

    it('stops trying a failed first read after ten failures', async () => {
        mockApiFetch.mockResolvedValue(failed)
        renderHook(() => useHistoryEntry('w1', 'OFFRAMP', { pollMs: () => 3_000 }), { wrapper })
        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))

        await advance(10 * 60_000)
        expect(mockApiFetch).toHaveBeenCalledTimes(10)
    })
})

describe('useHistoryEntry: a Rewards payback that lands after the payment completed', () => {
    const qrPayment = (rewardsPaidBack?: RewardsPaidBackView) => ({
        ok: true,
        json: () =>
            Promise.resolve({
                uuid: 'qr-payment-1',
                type: 'TRANSACTION_INTENT',
                timestamp: '2026-12-14T21:00:00.000Z',
                amount: '8.06',
                status: 'COMPLETED',
                userRole: 'SENDER',
                extraData: { kind: 'QR_PAY', ...(rewardsPaidBack ? { rewardsPaidBack } : {}) },
            }),
    })

    function Receipt() {
        const { data } = useHistoryEntry('qr-payment-1', 'QR_PAY')
        const paidBack = data?.extraData?.rewardsPaidBack
        return data && paidBack ? <RewardsPaidBackRow paidBack={paidBack} /> : null
    }

    beforeEach(() => {
        jest.useFakeTimers()
        mockApiFetch.mockReset()
    })
    afterEach(() => jest.useRealTimers())

    it('polls a completed payment while its payback is PENDING, until the row reads PAID', async () => {
        mockApiFetch
            .mockResolvedValueOnce(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))
            .mockResolvedValue(qrPayment({ amountUsd: 2.5, state: 'PAID' }))
        renderWithIntl(wrapper({ children: <Receipt /> }))

        await waitFor(() => expect(screen.getByText('Pending')).toBeInTheDocument())
        await act(() => jest.advanceTimersByTimeAsync(15_000))
        await waitFor(() => expect(screen.queryByText('Pending')).not.toBeInTheDocument())
        expect(screen.getByText('+$2.50')).toBeInTheDocument()
        expect(mockApiFetch).toHaveBeenCalledTimes(2)

        // PAID is final: no more reads
        await act(() => jest.advanceTimersByTimeAsync(60_000))
        expect(mockApiFetch).toHaveBeenCalledTimes(2)
    })

    it('stops polling a PENDING payback after ten minutes of reads', async () => {
        mockApiFetch.mockResolvedValue(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))
        renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY'), { wrapper })

        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))
        await act(() => jest.advanceTimersByTimeAsync(20 * 60_000))
        expect(mockApiFetch).toHaveBeenCalledTimes(40)
    })

    it('keeps the exhausted polling budget when reopening a cached pending-payback receipt', async () => {
        const client = new QueryClient({
            defaultOptions: { queries: { retry: false, staleTime: 60 * 60_000, gcTime: 60 * 60_000 } },
        })
        const sharedWrapper = ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
        )
        mockApiFetch.mockResolvedValue(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))

        const first = renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY'), { wrapper: sharedWrapper })
        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))
        await act(() => jest.advanceTimersByTimeAsync(20 * 60_000))
        expect(mockApiFetch).toHaveBeenCalledTimes(40)

        first.unmount()
        const reopened = renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY'), { wrapper: sharedWrapper })
        await act(() => jest.advanceTimersByTimeAsync(20 * 60_000))
        expect(mockApiFetch).toHaveBeenCalledTimes(40)
        reopened.unmount()
    })

    // TASK-25833: the payment's success screen waits a short while for a payback that lands after it
    describe('awaitPayback', () => {
        it('reads every 2.5 s while the entry carries no payback, and shows it once the API reports one', async () => {
            mockApiFetch
                .mockResolvedValueOnce(qrPayment())
                .mockResolvedValueOnce(qrPayment())
                .mockResolvedValue(qrPayment({ amountUsd: 0.89, state: 'PENDING' }))
            const { result } = renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY', { awaitPayback: true }), {
                wrapper,
            })
            await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))
            expect(result.current.data?.extraData?.rewardsPaidBack).toBeUndefined()

            await act(() => jest.advanceTimersByTimeAsync(2_500))
            expect(mockApiFetch).toHaveBeenCalledTimes(2)
            expect(result.current.data?.extraData?.rewardsPaidBack).toBeUndefined()
            await act(() => jest.advanceTimersByTimeAsync(2_500))
            expect(mockApiFetch).toHaveBeenCalledTimes(3)
            await waitFor(() =>
                expect(result.current.data?.extraData?.rewardsPaidBack).toEqual({ amountUsd: 0.89, state: 'PENDING' })
            )

            // from here the PENDING payback is read at the receipt's own 15 s, not every 2.5 s:
            // 10 s more hold at most one read (waitFor above may have moved the clock)
            const reads = mockApiFetch.mock.calls.length
            await act(() => jest.advanceTimersByTimeAsync(10_000))
            expect(mockApiFetch.mock.calls.length - reads).toBeLessThanOrEqual(1)
        })

        it('stops after 15 s when no payback comes', async () => {
            mockApiFetch.mockResolvedValue(qrPayment())
            renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY', { awaitPayback: true }), { wrapper })
            await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))

            await act(() => jest.advanceTimersByTimeAsync(10 * 60_000))
            // the first read, then one every 2.5 s inside the 15 s window
            expect(mockApiFetch).toHaveBeenCalledTimes(7)
        })

        it('does not wait at all without the option', async () => {
            mockApiFetch.mockResolvedValue(qrPayment())
            renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY'), { wrapper })
            await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))

            await act(() => jest.advanceTimersByTimeAsync(60_000))
            expect(mockApiFetch).toHaveBeenCalledTimes(1)
        })
    })

    it('starts the payback budget at the first PENDING read, so 39 settling reads before it do not spend it', async () => {
        const settling = {
            ...qrPayment(),
            json: () =>
                qrPayment()
                    .json()
                    .then((e) => ({ ...e, status: 'PENDING' })),
        }
        for (let read = 0; read < 39; read++) mockApiFetch.mockResolvedValueOnce(settling)
        mockApiFetch
            .mockResolvedValueOnce(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))
            .mockResolvedValueOnce(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))
            .mockResolvedValue(qrPayment({ amountUsd: 2.5, state: 'PAID' }))
        const { result } = renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY'), { wrapper })

        // PAID is final, so the extra minute adds no read
        await act(() => jest.advanceTimersByTimeAsync(41 * 15_000 + 60_000))
        expect(result.current.data?.extraData?.rewardsPaidBack?.state).toBe('PAID')
        expect(mockApiFetch).toHaveBeenCalledTimes(42)
    })

    it('still stops a PENDING payback after ten minutes of reads when settling reads came first', async () => {
        const settling = {
            ...qrPayment(),
            json: () =>
                qrPayment()
                    .json()
                    .then((e) => ({ ...e, status: 'PENDING' })),
        }
        for (let read = 0; read < 39; read++) mockApiFetch.mockResolvedValueOnce(settling)
        mockApiFetch.mockResolvedValue(qrPayment({ amountUsd: 2.5, state: 'PENDING' }))
        renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY'), { wrapper })

        await act(() => jest.advanceTimersByTimeAsync(40 * 60_000))
        expect(mockApiFetch).toHaveBeenCalledTimes(39 + 40)
    })

    it.each([
        ['a PAID payback', qrPayment({ amountUsd: 2.5, state: 'PAID' })],
        ['no payback', qrPayment()],
    ])('does not poll a completed payment with %s', async (_name, response) => {
        mockApiFetch.mockResolvedValue(response)
        const { result } = renderHook(() => useHistoryEntry('qr-payment-1', 'QR_PAY'), { wrapper })

        await waitFor(() => expect(result.current.data).toBeDefined())
        await act(() => jest.advanceTimersByTimeAsync(60_000))
        expect(mockApiFetch).toHaveBeenCalledTimes(1)
    })
})
