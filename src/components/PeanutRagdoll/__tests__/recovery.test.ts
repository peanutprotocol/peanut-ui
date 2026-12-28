import { Body, RevoluteConstraint } from 'p2-es'
import { recovery } from '../recovery'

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
