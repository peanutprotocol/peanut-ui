import { giftFrames, labelFrames } from '../giftInvite'

const inOrder = (frames: Keyframe[]) => frames.every((frame, i) => !i || frame.offset! >= frames[i - 1].offset!)

it('grows the gift to twice its size once and leaves it as it was', () => {
    const frames = giftFrames()
    const sizes = frames.map((frame) => Number(frame.scale))
    expect(Math.max(...sizes)).toBe(2)
    expect(sizes[0]).toBe(1)
    expect(frames.at(-1)).toMatchObject({ offset: 1, scale: 1, rotate: '0deg' })
    expect(inOrder(frames)).toBe(true)
})

it('shows the label only while the gift is big, at full size once the gift has doubled', () => {
    const frames = labelFrames()
    expect(frames[0].scale).toBe(0)
    expect(frames.at(-1)!.scale).toBe(0)
    expect(Math.max(...frames.map((frame) => Number(frame.scale))) * 2).toBe(1)
    expect(inOrder(frames)).toBe(true)
})
