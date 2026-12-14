/**
 * The IP lookup prefers `/api/geo-country` (edge) and falls back to `ipapi.co`
 * only if the edge endpoint fails or returns no valid country. A lookup that
 * never settles must still end as "unknown", so nothing that reads `isLoading`
 * waits forever (TASK-22967).
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { GEO_LOOKUP_TIMEOUT_MS, useGeoLocation } from '../useGeoLocation'

// The hook keeps a module-level cache for the session, so each fresh-lookup test
// advances system time past the 24h TTL.
const DAY_MS = 24 * 60 * 60 * 1000
let dayOffset = 0
const nextFreshDay = () => {
    dayOffset += 2
    jest.useFakeTimers({ now: Date.now() + dayOffset * DAY_MS, advanceTimers: true })
}

const originalFetch = global.fetch

afterEach(() => {
    global.fetch = originalFetch
    sessionStorage.clear()
    jest.useRealTimers()
})

describe('useGeoLocation', () => {
    // first: an aborted lookup leaves the session cache empty for the tests below
    it('a disabled lookup sends nothing until it is enabled', () => {
        const fetchMock = jest.fn(
            (_url: string, init?: RequestInit) =>
                new Promise<Response>((_, reject) => {
                    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
                })
        )
        global.fetch = fetchMock as unknown as typeof fetch

        const { rerender, unmount } = renderHook(({ enabled }) => useGeoLocation({ enabled }), {
            initialProps: { enabled: false },
        })
        expect(fetchMock).not.toHaveBeenCalled()

        rerender({ enabled: true })
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/geo-country$/)
        unmount()
    })

    it('gives up after the timeout and answers unknown without falling back', async () => {
        jest.useFakeTimers()
        const fetchMock = jest.fn(
            (_url: string, init?: RequestInit) =>
                new Promise<Response>((_, reject) => {
                    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
                })
        )
        global.fetch = fetchMock as unknown as typeof fetch

        const { result } = renderHook(() => useGeoLocation())
        expect(result.current.isLoading).toBe(true)
        expect(fetchMock.mock.calls[0][1]?.signal).toBeDefined()

        await act(async () => {
            jest.advanceTimersByTime(GEO_LOOKUP_TIMEOUT_MS)
        })

        expect(result.current.isLoading).toBe(false)
        expect(result.current.countryCode).toBeNull()
        expect(result.current.source).toBeNull()
        expect(result.current.error).not.toBeNull()
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('remembers the timeout, so a remount does not wait again', async () => {
        const fetchMock = jest.fn()
        global.fetch = fetchMock as unknown as typeof fetch

        const { result } = renderHook(() => useGeoLocation())

        await waitFor(() => expect(result.current.isLoading).toBe(false))
        expect(result.current.countryCode).toBeNull()
        expect(result.current.source).toBeNull()
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('uses /api/geo-country as primary and skips ipapi.co when edge answers', async () => {
        nextFreshDay()
        const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => ({
            ok: true,
            headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
            json: async () => ({ country: 'BR' }),
        }))
        global.fetch = fetchMock as unknown as typeof fetch

        const { result } = renderHook(() => useGeoLocation())

        await waitFor(() => expect(result.current.isLoading).toBe(false))
        expect(result.current.error).toBeNull()
        expect(result.current.countryCode).toBe('BR')
        expect(result.current.source).toBe('edge')
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/geo-country$/)
        expect(sessionStorage.getItem('user_geo_country_code')).toBe('BR')
        expect(sessionStorage.getItem('user_geo_country_source')).toBe('edge')
    })

    it('falls back to ipapi.co when /api/geo-country returns null country', async () => {
        nextFreshDay()
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce({
                ok: true,
                headers: { get: () => 'application/json' },
                json: async () => ({ country: null }),
            })
            .mockResolvedValueOnce({
                ok: true,
                text: async () => 'AR\n',
            })
        global.fetch = fetchMock as unknown as typeof fetch

        const { result } = renderHook(() => useGeoLocation())

        await waitFor(() => expect(result.current.isLoading).toBe(false))
        expect(result.current.error).toBeNull()
        expect(result.current.countryCode).toBe('AR')
        expect(result.current.source).toBe('ipapi')
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock.mock.calls[1][0]).toBe('https://ipapi.co/country')
        expect(sessionStorage.getItem('user_geo_country_source')).toBe('ipapi')
    })

    it('falls back to ipapi.co when /api/geo-country returns HTML or fails', async () => {
        nextFreshDay()
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce({
                ok: true,
                headers: { get: () => 'text/html' },
                json: async () => {
                    throw new Error('Unexpected token <')
                },
                text: async () => '<html>challenge</html>',
            })
            .mockResolvedValueOnce({
                ok: true,
                text: async () => 'DE',
            })
        global.fetch = fetchMock as unknown as typeof fetch

        const { result } = renderHook(() => useGeoLocation())

        await waitFor(() => expect(result.current.isLoading).toBe(false))
        expect(result.current.error).toBeNull()
        expect(result.current.countryCode).toBe('DE')
        expect(result.current.source).toBe('ipapi')
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock.mock.calls[1][0]).toBe('https://ipapi.co/country')
    })
})
