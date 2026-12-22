import { renderHook } from '@testing-library/react'
import type { StarLpFxRate } from '../starLp.types'
import { useFreshStarLpFx, useFreshStarLpFxRate } from '../useFreshStarLpFx'

const quote: StarLpFxRate = {
    from: 'USD',
    to: 'ARS',
    rate: 1601.88,
    source: 'manteca',
    fetchedAt: '2026-10-21T10:00:30.000Z',
    effectiveAt: '2026-10-21T10:00:00.000Z',
}

const now = (iso: string) => jest.spyOn(Date, 'now').mockReturnValue(Date.parse(iso))

afterEach(() => jest.restoreAllMocks())

describe('the rate on a cached page', () => {
    it('keeps a rate that is still live', () => {
        now('2026-10-21T10:10:00.000Z')
        expect(renderHook(() => useFreshStarLpFx({ tier: 'live', quote })).result.current.tier).toBe('live')
        expect(renderHook(() => useFreshStarLpFxRate(quote)).result.current).toEqual(quote)
    })

    it('drops a rate that aged out in the cache', () => {
        now('2026-10-21T13:00:00.000Z')
        expect(renderHook(() => useFreshStarLpFx({ tier: 'live', quote })).result.current.tier).toBe('lastKnown')
        expect(renderHook(() => useFreshStarLpFxRate(quote)).result.current).toBeNull()
    })

    it('stays empty without a rate', () => {
        expect(renderHook(() => useFreshStarLpFxRate(null)).result.current).toBeNull()
    })
})
