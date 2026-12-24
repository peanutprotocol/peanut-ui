import '@testing-library/jest-dom'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { Body, RevoluteConstraint } from 'p2-es'
import { startRagdoll } from '@/components/PeanutRagdoll/ragdoll'
import { recovery } from '@/components/PeanutRagdoll/recovery'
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

it('rises from the actual resting angle, waves with the wrist attached and can be tossed again', () => {
    const shell = new Body({ mass: 3, angle: Math.PI / 2, position: [0, -2.5] })
    const arm = new Body({ mass: 1 })
    const joint = new RevoluteConstraint(shell, arm, { localPivotA: [0.18, 0.1], localPivotB: [-0.3, 0] })
    const rig = recovery(shell, [joint], -3)
    let wink = false
    for (let frame = 0; frame < 135; frame++) {
        rig.update(1 / 60, 3)
        if (rig.face === 'faceWinking') wink = true
    }
    expect(wink).toBe(true)
    expect(rig.posing).toBe(true)
    expect(Math.abs(shell.angle)).toBeLessThan(0.13)
    const a = [0, 0]
    const b = [0, 0]
    shell.toWorldFrame(a, joint.pivotA)
    arm.toWorldFrame(b, joint.pivotB)
    expect(a[0]).toBeCloseTo(b[0])
    expect(a[1]).toBeCloseTo(b[1])
    rig.launch(2, 1, 19)
    expect(rig.posing).toBe(false)
    expect(shell.velocity[1]).toBeGreaterThan(0)
    rig.flick(900, -900)
    expect(Math.hypot(...shell.velocity)).toBeLessThan(18)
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
