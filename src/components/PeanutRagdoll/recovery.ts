import type { Body, RevoluteConstraint } from 'p2-es'

const blend = (from: number, to: number, p: number) => from + (to - from) * p
function ease(time: number) {
    const t = Math.max(0, Math.min(1, time))
    return t * t * (3 - 2 * t)
}

// Only the game returns to standing. Hold the physics simulation while posing
// the same bodies so the player can pick Peanut up even halfway through a wave.
export function recovery(shell: Body, joints: RevoluteConstraint[], floor: number) {
    const bodies = [shell, ...joints.map((joint) => joint.bodyB)]
    let quiet = 0
    let waveDelay = 0
    let greeted = false
    let pose: ReturnType<typeof snapshot> | null = null

    function snapshot() {
        const [x, y] = shell.position
        const tilt = Math.atan2(Math.sin(shell.angle), Math.cos(shell.angle))
        return {
            x,
            y,
            tilt,
            upright: shell.angle - tilt,
            age: 0,
            angles: joints.map(({ bodyA, bodyB }) => bodyB.angle - bodyA.angle),
        }
    }

    function release() {
        quiet = 0
        pose = null
    }

    function launch(x: number, y: number, gravity: number) {
        release()
        const dy = y - shell.position[1]
        const time = Math.max(0.31, Math.min(0.7, Math.sqrt((2 * Math.max(0, dy + 0.28)) / gravity)))
        const vx = ((x - shell.position[0]) / time) * 1.07
        const vy = dy / time + (gravity * time) / 2 + 0.43
        for (const body of bodies) {
            body.velocity[0] = vx
            body.velocity[1] = vy
            body.angularVelocity = (vx > 0 ? -1 : 1) * (body === shell ? 6.6 : 3)
        }
    }

    function update(dt: number, halfWidth: number) {
        waveDelay = Math.max(0, waveDelay - dt)
        if (!pose) {
            if (
                shell.position[1] > floor + 1.75 ||
                Math.hypot(...shell.velocity) > 0.75 ||
                Math.abs(shell.angularVelocity) > 1.5
            ) {
                quiet = 0
                return
            }
            quiet += dt
            if (quiet < 0.23) return
            pose = snapshot()
        }

        const s = pose
        s.age += dt
        const ramp = (start: number, end: number) => ease((s.age - start) / (end - start))
        const plant = ramp(0, 0.33)
        const lift = ramp(0.28, 0.5)
        const settle = ramp(0.5, 0.8)
        const direction = s.x > 0 ? -1 : 1
        const bend = Math.sign(s.tilt) * Math.min(0.64, Math.abs(s.tilt) * 0.72)
        const breathing = Math.sin(s.age * 2.8)
        const wave = waveDelay > 0 ? 0 : ramp(1, 1.34) - ramp(2.1, 2.48)
        const swing = Math.sin((s.age - 1.34) * 14)
        const wrist = Math.sin((s.age - 1.42) * 14)
        const lean = direction * (0.03 * breathing + 0.08 * wave) * settle
        shell.angle = s.upright + blend(s.tilt, bend, plant) - bend * lift + 0.1 * (settle - lift) + lean
        // Push the hips out to crouch, then straighten and relax both arms.
        const spread = 0.73 * plant - 0.58 * lift
        const arm = 0.55 * plant - 0.98 * lift + 1.45 * settle + 0.05 * breathing
        const shoulder = (side: number) => -side * blend(arm, -0.39 - 0.14 * swing, side === direction ? wave : 0)
        const glove = (side: number) => -side * blend(0.68, 0.49 - 0.18 * wrist, side === direction ? wave : 0)
        const targets = [shoulder(-1), shoulder(1), glove(-1), glove(1), -spread - lean, spread - lean, spread, -spread]

        // Resolve the original pivots from shoulder to wrist and hip to ankle.
        // Set the lowest point on the floor, retaining a small hop at push-off.
        shell.position[0] = shell.position[1] = 0
        let height = 0.45 + 0.275 * Math.abs(Math.cos(shell.angle))
        const offset: [number, number] = [0, 0]
        joints.forEach(({ bodyA, bodyB, pivotA, pivotB }, i) => {
            bodyB.angle = bodyA.angle + blend(s.angles[i], targets[i], ramp(0, 0.2))
            bodyA.toWorldFrame(bodyB.position, pivotA)
            bodyB.vectorToWorldFrame(offset, pivotB)
            bodyB.position[0] -= offset[0]
            bodyB.position[1] -= offset[1]
            const radius = i === 2 || i === 3 ? 0.48 : 0.22
            height = Math.max(height, radius - bodyB.position[1])
        })
        const room = Math.max(0, halfWidth - 1.3)
        const x = blend(s.x, Math.min(room, Math.max(-room, s.x)), plant)
        const y = blend(s.y, floor + height, ramp(0, 0.12)) + 0.12 * (lift - settle)
        for (const body of bodies) {
            body.position[0] += x
            body.position[1] += y
            body.velocity[0] = body.velocity[1] = body.angularVelocity = 0
            body.aabbNeedsUpdate = true
        }
        if (s.age >= 1.7 && wave) greeted = true
    }

    return {
        update,
        launch,
        // A short flick can start and end between two physics frames. Mix the
        // latest touch velocity into the body's motion while limiting tunneling.
        flick(vx: number, vy: number) {
            const scale = Math.min(1, 13 / Math.max(0.01, Math.hypot(vx, vy)))
            const limit = (v: number) => Math.min(12, Math.max(-12, v))
            for (const body of bodies) {
                body.velocity[0] = limit(blend(body.velocity[0], vx * scale, 0.72))
                body.velocity[1] = limit(blend(body.velocity[1], vy * scale, 0.72))
                body.angularVelocity = limit(body.angularVelocity)
            }
        },
        release() {
            if (pose && pose.age > 1) waveDelay = 3
            release()
        },
        get posing() {
            return !!pose
        },
        get face() {
            if (!pose) return Math.abs(shell.velocity[1]) > 4 ? 'faceSurprised' : 'face'
            if (!greeted && !waveDelay && pose.age > 1.48 && pose.age < 1.7) return 'faceWinking'
            return 'face'
        },
    }
}
