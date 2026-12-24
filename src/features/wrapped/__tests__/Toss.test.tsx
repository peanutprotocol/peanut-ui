import '@testing-library/jest-dom'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { startRagdoll } from '@/components/PeanutRagdoll/ragdoll'
import { renderWithIntl } from '@/test-utils/intl'
import { Toss } from '../Toss'

jest.mock('@/components/PeanutRagdoll/ragdoll', () => ({ startRagdoll: jest.fn() }))

const start = jest.mocked(startRagdoll)
const stickers = ['/wrapped/banana.webp', '/wrapped/invite.webp']

afterEach(() => {
    jest.restoreAllMocks()
    start.mockReset()
})

it('allows every sticker to be collected once without motion or a canvas', () => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    jest.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true })
    const onCatch = jest.fn()
    renderWithIntl(<Toss stickers={stickers} paused={false} onHold={jest.fn()} onCatch={onCatch} />)
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.querySelector('img')?.dataset.sticker)).toEqual(stickers)
    fireEvent.click(buttons[0])
    expect(screen.getByRole('status')).toHaveTextContent('1 / 2')
    expect(buttons[0]).toBeDisabled()
    fireEvent.click(buttons[0])
    fireEvent.click(buttons[1])
    expect(buttons[1]).toBeDisabled()
    expect(onCatch.mock.calls).toEqual([[false], [true]])
    expect(start).not.toHaveBeenCalled()
})

it('ignores the opening drop and repeated collisions, then frees the rig on exit', async () => {
    const release = jest.fn()
    const onCatch = jest.fn()
    start.mockReturnValue(release)
    const { unmount } = renderWithIntl(<Toss stickers={stickers} paused={false} onHold={jest.fn()} onCatch={onCatch} />)
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    const rig = start.mock.calls[0][1]!
    act(() => rig.onMove(0.25, 0.36))
    expect(screen.getByRole('status')).toHaveTextContent('0 / 2')
    act(() => {
        rig.onHold(true)
        rig.onMove(0.25, 0.36)
        rig.onMove(0.25, 0.36)
        rig.onHold(false)
    })
    expect(screen.getByRole('status')).toHaveTextContent('1 / 2')
    expect(onCatch).toHaveBeenCalledTimes(1)
    unmount()
    expect(release).toHaveBeenCalledTimes(1)
})

it('cannot collect targets until playback resumes', () => {
    const onCatch = jest.fn()
    const game = (paused: boolean) => <Toss stickers={stickers} paused={paused} onHold={jest.fn()} onCatch={onCatch} />
    const { rerender } = renderWithIntl(game(true))
    const button = screen.getAllByRole('button')[0]
    fireEvent.click(button)
    expect(onCatch).not.toHaveBeenCalled()
    rerender(game(false))
    fireEvent.click(button)
    expect(onCatch).toHaveBeenCalledWith(false)
})
