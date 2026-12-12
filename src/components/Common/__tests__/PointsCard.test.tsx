// TASK-25899: a tap on the success screen's points card opens rewards, and back from rewards
// cannot reopen the finished flow.
import { act, fireEvent, screen } from '@testing-library/react'
import { createRef } from 'react'
import { renderWithIntl } from '@/test-utils/intl'
import { __testing } from '@/hooks/useSafeBack'
import PointsCard from '../PointsCard'

const mockPush = jest.fn()
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), prefetch: jest.fn() }),
}))

const renderCard = () => renderWithIntl(<PointsCard points={43} pointsDivRef={createRef<HTMLDivElement>()} />)

beforeEach(() => {
    mockPush.mockReset()
    mockReplace.mockReset()
    window.history.replaceState(null, '', '/')
    __testing.reset()
})

describe('PointsCard', () => {
    it('opens rewards in place of the success screen, so back skips the finished flow', () => {
        act(() => {
            window.history.pushState({}, '', '/home')
            window.history.pushState({}, '', '/send/alice')
        })
        renderCard()

        fireEvent.click(screen.getByRole('button', { name: /earned 43 points/ }))

        expect(mockReplace).toHaveBeenCalledWith('/rewards')
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('opens rewards from the keyboard too', () => {
        renderCard()

        fireEvent.keyDown(screen.getByRole('button', { name: /earned 43 points/ }), { key: 'Enter' })

        expect(mockReplace).toHaveBeenCalledWith('/rewards')
    })

    it('rewinds to rewards when the flow was opened from it', async () => {
        act(() => {
            window.history.pushState({}, '', '/rewards')
            window.history.pushState({}, '', '/send/alice')
        })
        renderCard()

        await act(
            () =>
                new Promise<void>((resolve) => {
                    window.addEventListener('popstate', () => resolve(), { once: true })
                    fireEvent.click(screen.getByRole('button', { name: /earned 43 points/ }))
                })
        )

        expect(window.location.pathname).toBe('/rewards')
        expect(mockPush).not.toHaveBeenCalled()
        expect(mockReplace).not.toHaveBeenCalled()
    })
})
