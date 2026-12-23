/** @jest-environment jsdom */
import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LIMITS, MANTECA_LIMIT_INCREASE } from '@/constants/query.consts'
import { useMantecaLimitIncrease } from '../useMantecaLimitIncrease'
import {
    getMantecaLimitIncreaseStatus,
    submitMantecaLimitIncrease,
    type MantecaLimitIncreaseStatusResponse,
} from '@/services/manteca-limit-increase'

jest.mock('@/utils/auth-token', () => ({
    authReady: jest.fn().mockResolvedValue(undefined),
    getAuthToken: jest.fn().mockReturnValue('test-token'),
}))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
jest.mock('@/services/manteca-limit-increase', () => ({
    ...jest.requireActual('@/services/manteca-limit-increase'),
    getMantecaLimitIncreaseStatus: jest.fn(),
    submitMantecaLimitIncrease: jest.fn(),
}))

const getStatusMock = getMantecaLimitIncreaseStatus as jest.MockedFunction<typeof getMantecaLimitIncreaseStatus>
const submitMock = submitMantecaLimitIncrease as jest.MockedFunction<typeof submitMantecaLimitIncrease>

function statusPayload(
    status: NonNullable<MantecaLimitIncreaseStatusResponse['request']>['status'] | null
): MantecaLimitIncreaseStatusResponse {
    return {
        featureEnabled: true,
        eligible: true,
        geo: 'AR',
        limits: null,
        closeToLimit: false,
        closeToLimitTimeframe: null,
        request: status
            ? {
                  id: 'req-1',
                  status,
                  createdAt: '2026-12-18T12:00:00.000Z',
                  decidedAt: status === 'APPROVED' ? '2026-12-18T12:05:00.000Z' : null,
                  approvedAmount: status === 'APPROVED' ? '15000000' : null,
                  approvedCurrency: status === 'APPROVED' ? 'ARS' : null,
                  failureCode: null,
                  rejectionComment: null,
              }
            : null,
    }
}

function makeWrapper() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    return { queryClient, wrapper }
}

beforeEach(() => {
    jest.clearAllMocks()
})

describe('useMantecaLimitIncrease', () => {
    it('invalidates [LIMITS] automatically when status transitions into APPROVED (R2-F27)', async () => {
        const { queryClient, wrapper } = makeWrapper()
        const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries')

        getStatusMock.mockResolvedValueOnce(statusPayload('PENDING_REVIEW'))
        const { result } = renderHook(() => useMantecaLimitIncrease({ geo: 'AR' }), { wrapper })

        await waitFor(() => expect(result.current.request?.status).toBe('PENDING_REVIEW'))
        expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: [LIMITS] })

        getStatusMock.mockResolvedValueOnce(statusPayload('APPROVED'))
        await act(async () => {
            await result.current.refetch()
        })

        await waitFor(() => expect(result.current.request?.status).toBe('APPROVED'))
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [LIMITS] })
    })

    it('invalidates [MANTECA_LIMIT_INCREASE] and [LIMITS] after a successful submit', async () => {
        const { queryClient, wrapper } = makeWrapper()
        const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries')
        getStatusMock.mockResolvedValue(statusPayload(null))
        submitMock.mockResolvedValueOnce({ ok: true, data: { id: 'req-9', status: 'PENDING_REVIEW' } })

        const { result } = renderHook(() => useMantecaLimitIncrease({ geo: 'AR' }), { wrapper })
        await waitFor(() => expect(result.current.canRequest).toBe(true))

        const file = new File(['%PDF-1.4'], 'payslip.pdf', { type: 'application/pdf' })
        await act(async () => {
            await result.current.submit({ geo: 'AR', files: [file], triggerSource: 'user_initiated' })
        })

        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [MANTECA_LIMIT_INCREASE] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [LIMITS] })
    })
})
