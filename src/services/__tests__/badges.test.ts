const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn() }))

import * as Sentry from '@/utils/sentry-lazy'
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
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it.each([
        ['empty object', {}],
        ['null badges', { badges: null }],
        ['non-array badges', { badges: 'none' }],
    ])(
        'rejects malformed 200 body (%s) with INVALID_RESPONSE_SHAPE instead of returning undefined',
        async (_, body) => {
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
            expect(Sentry.captureMessage).toHaveBeenCalledWith(
                'API response invalid_shape: /badge/catalog',
                expect.objectContaining({ level: 'warning' })
            )
        }
    )
})
