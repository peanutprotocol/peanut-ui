import { createStepTapGuard, STEP_TAP_GUARD_MS } from '../useStepTapGuard'

const tap = (clientX: number, clientY: number, isTrusted = true) => ({ isTrusted, clientX, clientY })

describe('createStepTapGuard', () => {
    let clock = 0
    const guard = () => createStepTapGuard(() => clock)
    beforeEach(() => {
        clock = 1_000
    })

    it('swallows the second tap of a double tap that changed the step (Continue, then Change residence)', () => {
        const g = guard()
        expect(g.isCarriedTap(tap(187, 600))).toBe(false)
        g.arm()
        clock += 180
        expect(g.isCarriedTap(tap(190, 604))).toBe(true)
    })

    it('lets a tap through once the double-tap window has passed', () => {
        const g = guard()
        g.isCarriedTap(tap(187, 600))
        g.arm()
        clock += STEP_TAP_GUARD_MS
        expect(g.isCarriedTap(tap(187, 600))).toBe(false)
    })

    it('lets a quick tap on another control through', () => {
        const g = guard()
        g.isCarriedTap(tap(187, 600))
        g.arm()
        clock += 150
        expect(g.isCarriedTap(tap(40, 60))).toBe(false)
    })

    it('does not arm when the step changed long after the tap (a slow save)', () => {
        const g = guard()
        g.isCarriedTap(tap(187, 600))
        clock += 900
        g.arm()
        clock += 50
        expect(g.isCarriedTap(tap(187, 600))).toBe(false)
    })

    it('does not arm without a step change, so a plain double tap on one screen still works', () => {
        const g = guard()
        g.isCarriedTap(tap(187, 600))
        clock += 150
        expect(g.isCarriedTap(tap(187, 600))).toBe(false)
    })

    it('never swallows a click dispatched by code', () => {
        const g = guard()
        g.isCarriedTap(tap(187, 600))
        g.arm()
        clock += 100
        expect(g.isCarriedTap(tap(187, 600, false))).toBe(false)
    })

    it('swallows every same-spot tap inside the window (a triple tap)', () => {
        const g = guard()
        g.isCarriedTap(tap(187, 600))
        g.arm()
        clock += 150
        expect(g.isCarriedTap(tap(187, 600))).toBe(true)
        clock += 100
        expect(g.isCarriedTap(tap(187, 600))).toBe(true)
    })
})
