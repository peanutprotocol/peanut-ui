import { renderHook, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { useWrappedArrival } from '../useWrappedArrival'

const push = jest.fn()
const router = { push, prefetch: jest.fn() }
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => router }))
let mockCovered = false
const mockHold = jest.fn()
jest.mock('@/utils/overlay-visibility', () => ({ useOverlayVisibility: (open: boolean) => mockHold(open) }))
jest.mock('../useHomeCovered', () => ({ useHomeCovered: () => mockCovered }))
jest.mock('../giftJump', () => ({
    waitForGift: async () => document.createElement('img'),
    jumpIntoWrapped: async (_gift: HTMLElement, open: () => void) => open(),
}))

const onUrlUpdate = jest.fn()
const arrive = (search: string, ready = true) =>
    renderHook(({ ready }) => useWrappedArrival(ready), {
        initialProps: { ready },
        wrapper: ({ children }) => (
            <NuqsTestingAdapter searchParams={search} onUrlUpdate={onUrlUpdate} hasMemory>
                {children}
            </NuqsTestingAdapter>
        ),
    })
const settle = () => new Promise((done) => setTimeout(done, 400))

beforeEach(() => {
    jest.clearAllMocks()
    mockCovered = false
})

it('opens Wrapped once from the launch link and leaves the campaign tags on a clean Home', async () => {
    arrive('?wrapped=open&utm_medium=email')
    await waitFor(() => expect(push).toHaveBeenCalledWith('/home/wrapped'))
    // no prompt may open on Home from here on
    expect(mockHold).toHaveBeenLastCalledWith(true)
    expect(onUrlUpdate.mock.lastCall[0].queryString).toBe('?utm_medium=email')
    await settle()
    expect(push).toHaveBeenCalledTimes(1)
})

it('does nothing on a plain Home', async () => {
    arrive('')
    await settle()
    expect(push).not.toHaveBeenCalled()
    expect(mockHold).not.toHaveBeenCalledWith(true)
})

it('waits for Home to load and for an open prompt to close', async () => {
    mockCovered = true
    const { rerender } = arrive('?wrapped=open', false)
    rerender({ ready: true })
    await settle()
    expect(push).not.toHaveBeenCalled()
    mockCovered = false
    rerender({ ready: true })
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
})
