import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const mockGetFees = jest.fn()
const mockGetRails = jest.fn()
const mockServerFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ serverFetch: (...args: unknown[]) => mockServerFetch(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn() }))
jest.mock('@/app/actions/offramp', () => ({
    getUsdPayoutRailFees: (sum?: object) => mockGetFees(sum),
    getExternalAccountPaymentRails: (customerId: string, accountId: string) => mockGetRails(customerId, accountId),
}))

import { useUsdPayoutSpeeds } from '../useUsdPayoutSpeeds'
import { sameDayExtraText } from '../fee-text'

const FEES = {
    currency: 'USD',
    minimumAfterFeeUsd: '1.00',
    rails: [
        { rail: 'ach', feeUsd: '0.00', railFeeUsd: '0.00', minimumUsd: '1.00' },
        { rail: 'ach_same_day', feeUsd: '0.00', railFeeUsd: '0.00', minimumUsd: '1.00' },
        { rail: 'wire', feeUsd: '20.00', railFeeUsd: '20.00', minimumUsd: '21.00' },
    ].map((rail) => ({
        ...rail,
        bankReceivesUsd: '100.00',
        totalUsd: (100 + Number(rail.feeUsd)).toFixed(2),
    })),
}
const fresh = (feeUsd: string) => ({
    feeUsd,
    bankReceivesUsd: '100.00',
    totalUsd: (100 + Number(feeUsd)).toFixed(2),
})

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

const render = (props: Partial<Parameters<typeof useUsdPayoutSpeeds>[0]> = {}, client = newClient()) => {
    return renderHook(
        () =>
            useUsdPayoutSpeeds({
                enabled: true,
                customerId: 'cust-1',
                externalAccountId: 'ea-1',
                sum: { bankReceives: '100.00' },
                ...props,
            }),
        {
            wrapper: ({ children }: { children: React.ReactNode }) => (
                <QueryClientProvider client={client}>{children}</QueryClientProvider>
            ),
        }
    )
}

beforeEach(() => {
    jest.clearAllMocks()
    mockGetFees.mockResolvedValue({ data: FEES })
    mockGetRails.mockResolvedValue({ data: null })
})

describe('useUsdPayoutSpeeds', () => {
    it('is not ready until the fees and the account rails are read, then offers both speeds', async () => {
        const view = render()
        expect(view.result.current.isReady).toBe(false)

        await waitFor(() => expect(view.result.current.isReady).toBe(true))
        expect(view.result.current.options.map((option) => [option.speed, option.quote?.feeUsd, option.block])).toEqual(
            [
                ['ach', '0.00', null],
                ['ach_same_day', '0.00', null],
                ['wire', '20.00', null],
            ]
        )
        expect(mockGetRails).toHaveBeenCalledWith('cust-1', 'ea-1')
    })

    it('blocks a wire the provider says this account cannot take', async () => {
        mockGetRails.mockResolvedValue({ data: { supported: ['ach', 'ach_same_day'] } })
        const view = render()

        await waitFor(() => expect(view.result.current.isReady).toBe(true))
        expect(view.result.current.options[2]).toMatchObject({ speed: 'wire', block: 'accountCannotTake' })
    })

    it('a failed fee read leaves standard ACH alone with no quote, and can be read again', async () => {
        mockGetFees.mockResolvedValue({ error: 'Not found' })
        const view = render()

        // one retry after a second, then the answer is final
        await waitFor(() => expect(view.result.current.isReady).toBe(true), { timeout: 4000 })
        expect(view.result.current.options).toEqual([expect.objectContaining({ speed: 'ach' })])
        expect(view.result.current.options[0].quote).toBeUndefined()

        mockGetFees.mockResolvedValue({ data: FEES })
        act(() => view.result.current.refreshFees())
        await waitFor(() => expect(view.result.current.options[0].quote).toBeDefined())
    })

    it('a malformed fee answer leaves standard ACH alone, with no crash (PEANUT-UI-V2F)', async () => {
        // the real action over a `{}` body, as the demo layer answered before
        mockServerFetch.mockResolvedValue({ ok: true, json: async () => ({}) })
        const { getUsdPayoutRailFees } =
            jest.requireActual<typeof import('@/app/actions/offramp')>('@/app/actions/offramp')
        mockGetFees.mockImplementation(getUsdPayoutRailFees)
        const view = render()

        await waitFor(() => expect(view.result.current.isReady).toBe(true), { timeout: 4000 })
        expect(view.result.current.options.map((option) => option.speed)).toEqual(['ach'])
        expect(mockServerFetch).toHaveBeenCalledWith('/bridge/offramp/rail-fees?bankReceives=100.00', { method: 'GET' })
    })

    it.each([{ bankReceives: '50.10' }, { amountUsd: '50.10' }])(
        'asks for the price of exactly %j, the string that create sends',
        async (sum) => {
            const view = render({ sum })
            await waitFor(() => expect(view.result.current.isReady).toBe(true))
            expect(mockGetFees).toHaveBeenCalledWith(sum)
        }
    )

    it('shows the fee the backend answered with, and reads the other speeds again', async () => {
        const view = render()
        await waitFor(() => expect(view.result.current.isReady).toBe(true))
        // the re-read is still on its way: the fresh fee must already show
        mockGetFees.mockReturnValue(new Promise(() => {}))

        act(() => view.result.current.applyFreshFee('ach_same_day', fresh('5.00')))

        await waitFor(() => expect(view.result.current.options[1]).toMatchObject({ quote: fresh('5.00') }))
        // the same-day fee is not a fee on standard ACH; the other speeds keep their price until the re-read
        expect(view.result.current.options.map(({ speed, quote }) => [speed, quote?.feeUsd])).toEqual([
            ['ach', '0.00'],
            ['ach_same_day', '5.00'],
            ['wire', '20.00'],
        ])
        expect(view.result.current.isReady).toBe(true)
        expect(mockGetFees).toHaveBeenCalledTimes(2)
    })

    it.each(['ach', 'ach_same_day'] as const)(
        'after a refused %s and a failed re-read, says nothing about what same day adds',
        async (speed) => {
            const rails = FEES.rails.map((rail) =>
                rail.rail === 'ach_same_day' ? { ...rail, railFeeUsd: '5.00', ...fresh('5.00') } : rail
            )
            mockGetFees.mockResolvedValue({ data: { ...FEES, rails } })
            const view = render()
            const extra = () => sameDayExtraText(view.result.current.options[0], view.result.current.options[1])
            await waitFor(() => expect(extra()).toBe('+$5'))
            mockGetFees.mockResolvedValue({ error: 'down' })
            act(() => view.result.current.applyFreshFee(speed, fresh('0.00')))
            await waitFor(() => expect(extra()).toBeNull())
        }
    )

    it('says nothing about the free month after a refusal, also when the re-read fails', async () => {
        const schedule = {
            active: true,
            effectiveFrom: null,
            bps: 50,
            flatUsd: '0.00',
            freeMonthlyUsd: '1000.00',
            freeRemainingUsd: '100.00',
        }
        mockGetFees.mockResolvedValue({ data: { ...FEES, schedule } })
        const view = render()
        await waitFor(() => expect(view.result.current.monthlyAllowance?.freeRemainingUsd).toBe('100.00'))
        mockGetFees.mockResolvedValue({ error: 'down' })

        act(() => view.result.current.applyFreshFee('ach', fresh('0.50')))

        await waitFor(() => expect(view.result.current.monthlyAllowance).toBeNull())
        await waitFor(() => expect(mockGetFees).toHaveBeenCalledTimes(2), { timeout: 4000 })
        await waitFor(() => expect(view.result.current.options[0]).toMatchObject({ quote: fresh('0.50') }))
        expect(view.result.current.monthlyAllowance).toBeNull()
    })

    it('a refused wire is a payout fee at once, until the next read says otherwise', async () => {
        const view = render()
        await waitFor(() => expect(view.result.current.isReady).toBe(true))
        const wire = () => view.result.current.options.find(({ speed }) => speed === 'wire')
        expect(wire()).toMatchObject({ quote: fresh('20.00'), hasPayoutFee: false })

        let answer: (value: unknown) => void = () => {}
        mockGetFees.mockReturnValue(new Promise((resolve) => (answer = resolve)))
        act(() => view.result.current.applyFreshFee('wire', fresh('20.30')))
        await waitFor(() => expect(wire()).toMatchObject({ quote: fresh('20.30'), hasPayoutFee: true }))

        await act(async () => answer({ data: FEES }))
        await waitFor(() => expect(wire()).toMatchObject({ quote: fresh('20.00'), hasPayoutFee: false }))
    })

    it('a wire refused back to its own $20 is no payout fee, also when the re-read fails', async () => {
        const schedule = { active: true, bps: 30, flatUsd: '0.00', freeMonthlyUsd: '0.00', freeRemainingUsd: '0.00' }
        const rails = [
            { ...FEES.rails[0], ...fresh('0.30') },
            { ...FEES.rails[2], ...fresh('20.30') },
        ]
        mockGetFees.mockResolvedValue({ data: { ...FEES, rails, schedule } })
        const view = render()
        const wire = () => view.result.current.options.find(({ speed }) => speed === 'wire')
        await waitFor(() => expect(wire()).toMatchObject({ quote: fresh('20.30'), hasPayoutFee: true }))

        mockGetFees.mockResolvedValue({ error: 'down' })
        act(() => view.result.current.applyFreshFee('wire', fresh('20.00')))
        await waitFor(() => expect(wire()).toMatchObject({ quote: fresh('20.00'), hasPayoutFee: false }))
    })

    it('after a failed fee read, the fee the backend answered with still shows', async () => {
        mockGetFees.mockResolvedValue({ error: 'down' })
        const view = render()
        await waitFor(() => expect(view.result.current.isReady).toBe(true), { timeout: 4000 })

        act(() => view.result.current.applyFreshFee('ach', fresh('1.50')))

        await waitFor(() => expect(view.result.current.options[0]).toMatchObject({ quote: fresh('1.50') }))
    })

    it('says how much of the free month is left only while the fee is on', async () => {
        const schedule = {
            active: true,
            effectiveFrom: '2027-02-01T00:00:00.000Z',
            bps: 50,
            flatUsd: '0.00',
            freeMonthlyUsd: '1000.00',
            freeRemainingUsd: '40.00',
        }
        mockGetFees.mockResolvedValue({ data: { ...FEES, schedule } })
        const on = render()
        await waitFor(() =>
            expect(on.result.current.monthlyAllowance).toEqual({
                freeMonthlyUsd: '1000.00',
                freeRemainingUsd: '40.00',
                fee: { percent: 0.5, fixedUsd: 0 },
            })
        )

        mockGetFees.mockResolvedValue({ data: { ...FEES, schedule: { ...schedule, active: false } } })
        const off = render()
        await waitFor(() => expect(off.result.current.isReady).toBe(true))
        expect(off.result.current.monthlyAllowance).toBeNull()
    })

    it('reads the fee again for the next withdrawal: the last one used part of the free month', async () => {
        const client = newClient()
        const first = render({}, client)
        await waitFor(() => expect(first.result.current.isReady).toBe(true))
        first.unmount()
        await new Promise((resolve) => setTimeout(resolve, 10))
        mockGetFees.mockClear()

        const second = render({}, client)
        expect(second.result.current.isReady).toBe(false)
        await waitFor(() => expect(second.result.current.isReady).toBe(true))
        expect(mockGetFees).toHaveBeenCalledTimes(1)
    })

    it('reads nothing for a non-USD account', () => {
        const view = render({ enabled: false })

        expect(view.result.current).toMatchObject({ options: [], isReady: true })
        expect(mockGetFees).not.toHaveBeenCalled()
        expect(mockGetRails).not.toHaveBeenCalled()
    })
})
