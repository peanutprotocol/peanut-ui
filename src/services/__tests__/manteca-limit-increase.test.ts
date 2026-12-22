import {
    getMantecaLimitIncreaseStatus,
    isMantecaLimitInProgress,
    submitMantecaLimitIncrease,
} from '../manteca-limit-increase'
import { apiFetch } from '@/utils/api-fetch'

jest.mock('@/utils/api-fetch', () => ({
    apiFetch: jest.fn(),
}))

const apiFetchMock = apiFetch as jest.MockedFunction<typeof apiFetch>

function jsonResponse(status: number, body: unknown): Response {
    const res = {
        ok: status >= 200 && status < 300,
        status,
        statusText: String(status),
        headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
        json: async () => body,
        text: async () => JSON.stringify(body),
        clone: () => res,
    }
    return res as unknown as Response
}

beforeEach(() => {
    jest.clearAllMocks()
})

describe('manteca-limit-increase service', () => {
    it('returns featureEnabled: false cleanly on 404', async () => {
        apiFetchMock.mockResolvedValueOnce(jsonResponse(404, { error: 'Not Found' }))
        const res = await getMantecaLimitIncreaseStatus('AR')
        expect(apiFetchMock).toHaveBeenCalledWith('/users/manteca/limit-increase?geo=AR', { method: 'GET' })
        expect(res.featureEnabled).toBe(false)
        expect(res.eligible).toBe(false)
        expect(res.request).toBeNull()
    })

    it('decodes full wire-contract status payload including monthly + yearly limits and rejectionComment', async () => {
        apiFetchMock.mockResolvedValueOnce(
            jsonResponse(200, {
                featureEnabled: true,
                eligible: true,
                geo: 'AR',
                limits: {
                    currency: 'ARS',
                    monthlyLimit: '6000000',
                    availableMonthlyLimit: '1725000',
                    yearlyLimit: '24000000',
                    availableYearlyLimit: '18000000',
                },
                closeToLimit: true,
                closeToLimitTimeframe: 'MONTH',
                request: {
                    id: 'req-42',
                    status: 'REJECTED',
                    createdAt: '2026-12-18T12:00:00.000Z',
                    decidedAt: '2026-12-18T13:00:00.000Z',
                    approvedAmount: null,
                    approvedCurrency: null,
                    failureCode: 'provider_rejected',
                    rejectionComment: 'Please upload a clearer payslip.',
                },
            })
        )

        const res = await getMantecaLimitIncreaseStatus('AR')
        expect(res.featureEnabled).toBe(true)
        expect(res.closeToLimit).toBe(true)
        expect(res.limits?.yearlyLimit).toBe('24000000')
        expect(res.request?.rejectionComment).toBe('Please upload a clearer payslip.')
    })

    it('posts FormData with geo, triggerSource, userComment, and files[] and handles 200/400/403/409/503', async () => {
        const file = new File(['%PDF-1.4'], 'payslip.pdf', { type: 'application/pdf' })

        apiFetchMock.mockResolvedValueOnce(jsonResponse(200, { id: 'req-1', status: 'PENDING_REVIEW' }))
        const okRes = await submitMantecaLimitIncrease({
            geo: 'AR',
            triggerSource: 'uif_block',
            userComment: 'My last 3 payslips',
            files: [file],
        })
        expect(okRes).toEqual({ ok: true, data: { id: 'req-1', status: 'PENDING_REVIEW' } })
        const [url, init] = apiFetchMock.mock.calls[0]
        expect(url).toBe('/users/manteca/limit-increase')
        expect(init?.method).toBe('POST')
        expect(init?.body).toBeInstanceOf(FormData)
        const fd = init?.body as FormData
        expect(fd.get('geo')).toBe('AR')
        expect(fd.get('triggerSource')).toBe('uif_block')
        expect(fd.get('userComment')).toBe('My last 3 payslips')
        expect(fd.getAll('files')).toHaveLength(1)

        apiFetchMock.mockResolvedValueOnce(jsonResponse(400, { error: 'unreadable_pdf', message: 'PDF is encrypted' }))
        expect(await submitMantecaLimitIncrease({ geo: 'AR', files: [file] })).toEqual({
            ok: false,
            kind: 'validation',
            error: 'unreadable_pdf',
            message: 'PDF is encrypted',
        })

        apiFetchMock.mockResolvedValueOnce(
            jsonResponse(403, { reason: 'pep_support_only', message: 'PEP must contact support' })
        )
        expect(await submitMantecaLimitIncrease({ geo: 'AR', files: [file] })).toEqual({
            ok: false,
            kind: 'ineligible',
            reason: 'pep_support_only',
            message: 'PEP must contact support',
        })

        apiFetchMock.mockResolvedValueOnce(
            jsonResponse(409, { error: 'already_in_progress', requestId: 'req-existing', message: 'Already in review' })
        )
        expect(await submitMantecaLimitIncrease({ geo: 'AR', files: [file] })).toEqual({
            ok: false,
            kind: 'conflict',
            error: 'already_in_progress',
            message: 'Already in review',
            requestId: 'req-existing',
        })

        apiFetchMock.mockResolvedValueOnce(
            jsonResponse(503, { error: 'provider_paused', message: 'Temporarily paused' })
        )
        expect(await submitMantecaLimitIncrease({ geo: 'AR', files: [file] })).toEqual({
            ok: false,
            kind: 'unavailable',
            error: 'provider_paused',
            message: 'Temporarily paused',
        })
    })

    it('identifies in-progress statuses accurately', () => {
        expect(isMantecaLimitInProgress('SENDING')).toBe(true)
        expect(isMantecaLimitInProgress('UNCONFIRMED')).toBe(true)
        expect(isMantecaLimitInProgress('PENDING_REVIEW')).toBe(true)
        expect(isMantecaLimitInProgress('APPROVED')).toBe(false)
        expect(isMantecaLimitInProgress('REJECTED')).toBe(false)
        expect(isMantecaLimitInProgress('UPLOAD_FAILED')).toBe(false)
        expect(isMantecaLimitInProgress(null)).toBe(false)
    })
})
