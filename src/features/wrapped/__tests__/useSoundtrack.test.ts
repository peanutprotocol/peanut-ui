import { act, renderHook, waitFor } from '@testing-library/react'
import { useSoundtrack } from '../useSoundtrack'

const originalAudio = window.AudioContext
const originalFetch = window.fetch
const start = jest.fn()
const download = jest.fn()

beforeEach(() => {
    start.mockClear()
    download.mockReset().mockResolvedValue({ arrayBuffer: async () => new ArrayBuffer(8) })
    window.fetch = download
    window.AudioContext = jest.fn().mockImplementation(() => ({
        state: 'running',
        decodeAudioData: async () => ({}),
        createBufferSource: () => ({ connect: (to: GainNode) => to, start, stop: jest.fn() }),
        createGain: () => ({ gain: {}, connect: jest.fn() }),
        close: jest.fn(),
    }))
})

afterEach(() => {
    window.AudioContext = originalAudio
    window.fetch = originalFetch
})

it('only stamps on entry, even when playback pauses and resumes', async () => {
    const { result, rerender } = renderHook((playing) => useSoundtrack('stamps', playing), { initialProps: true })
    act(() => result.current.unlock())
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2))
    rerender(false)
    expect(start).toHaveBeenCalledTimes(2)
    rerender(true)
    // Only the looping music restarts, without a duration argument.
    expect(start).toHaveBeenCalledTimes(3)
    expect(start.mock.calls.filter((args) => args.length === 3)).toHaveLength(1)
})

it('retries failed audio only on unmute and shares one in-flight request', async () => {
    download.mockRejectedValueOnce(new Error('offline'))
    const { result } = renderHook(() => useSoundtrack('final', false))
    act(() => {
        result.current.unlock()
        result.current.unlock()
    })
    await waitFor(() => expect(result.current.muted).toBe(true))
    act(() => result.current.unlock())
    expect(download).toHaveBeenCalledTimes(1)
    act(() => result.current.toggle())
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    expect(download).toHaveBeenCalledTimes(2)
    expect(result.current.muted).toBe(false)
})
