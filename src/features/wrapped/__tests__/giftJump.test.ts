import { renderHook } from '@testing-library/react'
import { useGiftNavigation } from '../giftJump'

it('opens and closes immediately, ignoring repeat taps in each direction', () => {
    const open = jest.fn()
    const close = jest.fn()
    const home = renderHook(() => useGiftNavigation(open))
    const wrapped = renderHook(() => useGiftNavigation(close))

    home.result.current()
    home.result.current()
    expect(open).toHaveBeenCalledTimes(1)
    wrapped.result.current()
    wrapped.result.current()
    expect(close).toHaveBeenCalledTimes(1)
    expect(document.querySelector('body > [aria-hidden]')).toBeNull()
})

it('allows another tap after browser Back interrupts a navigation on the same page', () => {
    const open = jest.fn()
    const { result, rerender } = renderHook(() => useGiftNavigation(open))
    result.current()
    rerender()
    result.current()
    expect(open).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(open).toHaveBeenCalledTimes(1)
    result.current()
    expect(open).toHaveBeenCalledTimes(2)
})

it('ignores the old close button after Back has already changed the URL', () => {
    const close = jest.fn()
    const { result } = renderHook(() => useGiftNavigation(close))
    const previous = window.location.href
    try {
        result.current()
        window.history.replaceState(null, '', '/home')
        window.dispatchEvent(new PopStateEvent('popstate'))
        result.current()
        expect(close).toHaveBeenCalledTimes(1)
    } finally {
        window.history.replaceState(null, '', previous)
    }
})
