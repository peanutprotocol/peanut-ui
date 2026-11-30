const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn() }))

import * as Sentry from '@/utils/sentry-lazy'
import { INVALID_RESPONSE_SHAPE_CODE } from '@/utils/api-decode'
import { pixApi } from '../pix'

beforeEach(() => {
    jest.clearAllMocks()
})

describe('pixApi boundary decoding', () => {
    it('returns decoded data for a valid /pix/key response', async () => {
        const validPayload = {
            provider: 'avenia',
            holderName: 'Ana Silva',
            holderTaxIdMasked: '***.456.789-**',
            bankName: 'Nubank',
            ispb: '18236120',
            ownAccount: false,
            blocked: false,
        }
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => validPayload,
        })
        await expect(pixApi.lookupKey('ana@example.com')).resolves.toEqual(validPayload)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('rejects empty {} on pixApi.quote with INVALID_RESPONSE_SHAPE and logs Sentry warning', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({}),
        })
        await expect(pixApi.quote({ direction: 'deposit', amountBrl: '50' })).rejects.toMatchObject({
            name: 'ApiError',
            status: 200,
            code: INVALID_RESPONSE_SHAPE_CODE,
            message: 'Could not quote the amount',
        })
        expect(Sentry.captureMessage).toHaveBeenCalledWith(
            'API response invalid_shape: GET /pix/quote',
            expect.objectContaining({ level: 'warning' })
        )
    })

    it('preserves backend ApiError code on non-2xx response', async () => {
        mockApiFetch.mockResolvedValue({
            ok: false,
            status: 404,
            text: async () => JSON.stringify({ code: 'PIX_KEY_NOT_FOUND', error: 'Key not found' }),
        })
        await expect(pixApi.lookupKey('missing@example.com')).rejects.toMatchObject({
            name: 'ApiError',
            status: 404,
            code: 'PIX_KEY_NOT_FOUND',
        })
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })
})
