const mockApiFetch = jest.fn()
const mockReportApiContractError = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
jest.mock('@/utils/api-contracts', () => ({
    reportApiContractError: (...args: unknown[]) => mockReportApiContractError(...args),
}))

import { INVALID_RESPONSE_SHAPE_CODE } from '@/utils/api-decode'
import { getBadgeCatalog } from '../badges'

beforeEach(() => {
    jest.clearAllMocks()
})

describe('getBadgeCatalog', () => {
    it('returns badges when the response matches the OpenAPI schema', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ badges: [] }),
        })
        await expect(getBadgeCatalog('en')).resolves.toEqual([])
        expect(mockReportApiContractError).not.toHaveBeenCalled()
    })

    it.each([
        ['empty object', {}, '/badges: missing required property'],
        ['null badges', { badges: null }, '/badges: expected array, got null'],
        ['non-array badges', { badges: 'none' }, '/badges: expected array, got string'],
    ])(
        'rejects malformed 200 body (%s) with INVALID_RESPONSE_SHAPE instead of returning undefined',
        async (_, body, expectedReason) => {
            mockApiFetch.mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => body,
            })
            await expect(getBadgeCatalog('en')).rejects.toMatchObject({
                name: 'ApiError',
                status: 200,
                code: INVALID_RESPONSE_SHAPE_CODE,
            })
            expect(mockReportApiContractError).toHaveBeenCalledWith('/badge/catalog', 'GET', expectedReason, 200)
        }
    )
})
