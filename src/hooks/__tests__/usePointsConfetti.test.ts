import { renderHook } from '@testing-library/react'
import { shootDoubleStarConfetti } from '@/utils/confetti'
import { usePointsConfetti } from '../usePointsConfetti'

jest.mock('@/utils/confetti', () => ({ shootDoubleStarConfetti: jest.fn() }))

it.each([true, false])('respects reduced motion (%s) when payment points arrive', (reduce) => {
    const media = window.matchMedia
    const ref = { current: document.createElement('div') }
    jest.useFakeTimers()
    try {
        jest.clearAllMocks()
        window.matchMedia = (query) => ({ ...media(query), matches: reduce })
        renderHook(() => usePointsConfetti(42, ref))
        jest.advanceTimersByTime(100)
        expect(shootDoubleStarConfetti).toHaveBeenCalledTimes(reduce ? 0 : 1)
    } finally {
        window.matchMedia = media
        jest.useRealTimers()
    }
})
