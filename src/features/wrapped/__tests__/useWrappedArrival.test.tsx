import { act, renderHook, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { useAnyAppOverlayOpen } from '@/utils/overlay-visibility'
import { useWrappedArrival } from '../useWrappedArrival'

const push = jest.fn()
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => ({ push }) }))
let mockCovered = false
jest.mock('@/features/attention/AttentionProvider', () => ({
    useAttentionOptional: () => ({ decision: { interrupt: mockCovered ? 'legal-reconsent' : null } }),
}))

const onUrlUpdate = jest.fn()
const arrive = (search: string, ready = true) =>
    renderHook(
        ({ ready }) => {
            useWrappedArrival(ready)
            return useAnyAppOverlayOpen()
        },
        {
            initialProps: { ready },
            wrapper: ({ children }) => (
                <NuqsTestingAdapter searchParams={search} onUrlUpdate={onUrlUpdate} hasMemory>
                    {children}
                </NuqsTestingAdapter>
            ),
        }
    )

beforeEach(() => {
    jest.clearAllMocks()
    mockCovered = false
})

it('opens once without waiting for a gift, keeps campaign tags and holds later prompts', async () => {
    const { result } = arrive('?wrapped=open&utm_medium=email')
    await waitFor(() => expect(push).toHaveBeenCalledWith('/home/wrapped'))
    expect(result.current).toBe(true)
    expect(onUrlUpdate.mock.lastCall[0].queryString).toBe('?utm_medium=email')
    expect(onUrlUpdate).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledTimes(1)
})

it('releases the hold when Back interrupts the URL clear, even on another Home entry', async () => {
    onUrlUpdate.mockImplementationOnce(() => window.dispatchEvent(new PopStateEvent('popstate')))
    const { result } = arrive('?wrapped=open')
    await waitFor(() => expect(onUrlUpdate).toHaveBeenCalledTimes(1))
    expect(result.current).toBe(false)
    expect(push).not.toHaveBeenCalled()
})

it('never pushes from an unmounted Home when the URL clear resolves', async () => {
    const { unmount } = arrive('?wrapped=open')
    onUrlUpdate.mockImplementationOnce(unmount)
    await waitFor(() => expect(onUrlUpdate).toHaveBeenCalledTimes(1))
    expect(push).not.toHaveBeenCalled()
})

it('does nothing on a plain Home', async () => {
    const { result } = arrive('')
    await act(async () => {})
    expect(push).not.toHaveBeenCalled()
    expect(result.current).toBe(false)
})

it('waits for Home to load and for a selected prompt to close', async () => {
    const { rerender } = arrive('?wrapped=open', false)
    await act(async () => {})
    expect(onUrlUpdate).not.toHaveBeenCalled()
    mockCovered = true
    rerender({ ready: true })
    await act(async () => {})
    expect(onUrlUpdate).not.toHaveBeenCalled()
    mockCovered = false
    rerender({ ready: true })
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
})
