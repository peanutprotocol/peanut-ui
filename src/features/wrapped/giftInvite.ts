/** One pass on Home: the gift grows to twice its size with rougher and rougher shakes, holds, then settles for good. */
const GROW = 7000
const HOLD = 1200
const SETTLE = 450
const MOST = 2
export const INVITE_MS = GROW + HOLD + SETTLE

const FRAME = 20
const WOBBLE = 105
const mix = (from: number, to: number, share: number) => from + (to - from) * share

export function giftFrames(): Keyframe[] {
    const frames: Keyframe[] = []
    // One shake after another: a pause, then a burst. Both get closer to a constant rattle as the gift grows.
    let started = 0
    let pause = 650
    let shake = 520
    let turn = 3
    for (let now = 0; now < INVITE_MS; now += FRAME) {
        const grown = Math.min(1, now / GROW)
        const settled = Math.max(0, (now - GROW - HOLD) / SETTLE)
        // A small dip under the normal size, then level.
        const down = settled && 1 + 2.7 * (settled - 1) ** 3 + 1.7 * (settled - 1) ** 2
        const into = now - started - pause
        const burst = Math.min(1, Math.max(0, into / shake))
        const wobble = turn * Math.sin(Math.PI * burst) * Math.sin((into / WOBBLE) * 2 * Math.PI) * (1 - settled)
        frames.push({
            offset: now / INVITE_MS,
            scale: mix(mix(1, MOST, grown), 1, down),
            rotate: `${wobble}deg`,
        })
        if (burst === 1) {
            started = now
            pause = mix(650, 150, grown)
            shake = mix(520, 950, grown)
            turn = mix(3, 9, grown)
        }
    }
    return [...frames, { offset: 1, scale: 1, rotate: '0deg' }]
}

/** The label hangs on the gift and grows with it: half size there is full size once the gift has doubled. */
export function labelFrames(): Keyframe[] {
    const shown = 1 / MOST
    const enter = GROW * 0.35
    const leave = GROW + HOLD
    const at = (ms: number, scale: number, easing = 'linear') => ({ offset: ms / INVITE_MS, scale, easing })
    return [
        at(0, 0),
        at(enter, 0, 'cubic-bezier(0.34, 1.56, 0.64, 1)'),
        at(enter + 300, shown),
        at(leave, shown),
        at(leave + 200, 0),
        at(INVITE_MS, 0),
    ]
}
