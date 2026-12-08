/** @jest-environment node */
// enrollIOSAdMeasurement lets the API send an iPhone's first deposit to X (TASK-25637):
// iOS native only, new accounts only, once after the API answers enabled.
import { enrollIOSAdMeasurement } from '../x-ios-ad-measurement'
import { apiFetch } from '@/utils/api-fetch'
import { isIOSNative } from '@/utils/capacitor'

const store = new Map<string, string>()

jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: jest.fn(async ({ key }: { key: string }) => ({ value: store.get(key) ?? null })),
        set: jest.fn(async ({ key, value }: { key: string; value: string }) => void store.set(key, value)),
    },
}))
jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn() }))
jest.mock('@/utils/capacitor', () => ({ isIOSNative: jest.fn(() => true) }))

const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>
const mockIsIOSNative = isIOSNative as jest.MockedFunction<typeof isIOSNative>
const now = Date.parse('2026-12-08T12:00:00Z')
const fresh = '2026-12-08T11:00:00Z'
const answer = (enabled: boolean) =>
    new Response(JSON.stringify({ enabled, available: enabled }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    })

describe('enrollIOSAdMeasurement', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        store.clear()
        mockIsIOSNative.mockReturnValue(true)
        mockApiFetch.mockImplementation(async () => answer(true))
    })

    it('enrolls a new iOS account once, with platform IOS', async () => {
        await enrollIOSAdMeasurement('u1', fresh, now)
        await enrollIOSAdMeasurement('u1', fresh, now)
        expect(mockApiFetch).toHaveBeenCalledTimes(1)
        expect(mockApiFetch).toHaveBeenCalledWith('/users/me/ad-measurement', {
            method: 'PUT',
            body: JSON.stringify({ enabled: true, source: 'signup', platform: 'IOS' }),
        })
    })

    it('tries again on a later launch while the API does not enroll (flag off)', async () => {
        mockApiFetch.mockResolvedValueOnce(answer(false))
        await enrollIOSAdMeasurement('u1', fresh, now)
        await enrollIOSAdMeasurement('u1', fresh, now)
        await enrollIOSAdMeasurement('u1', fresh, now)
        expect(mockApiFetch).toHaveBeenCalledTimes(2)
    })

    it('does nothing off iOS or for an account older than 7 days', async () => {
        await enrollIOSAdMeasurement('u1', '2026-11-30T11:00:00Z', now)
        mockIsIOSNative.mockReturnValue(false)
        await enrollIOSAdMeasurement('u2', fresh, now)
        expect(mockApiFetch).not.toHaveBeenCalled()
    })

    it('never throws when the request fails', async () => {
        mockApiFetch.mockRejectedValueOnce(new Error('offline'))
        await expect(enrollIOSAdMeasurement('u1', fresh, now)).resolves.toBeUndefined()
        expect(store.size).toBe(0)
    })
})
