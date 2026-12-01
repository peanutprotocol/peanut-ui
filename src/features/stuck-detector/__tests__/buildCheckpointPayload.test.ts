import fc from 'fast-check'
import { balanceBucket, buildCheckpointPayload, type CheckpointPayloadInput } from '../buildCheckpointPayload'
import { createDefaultStuckMemory } from '../memory'
import type { StuckDecisionInput, StuckSurface } from '../types'

const SURFACES: StuckSurface[] = [
    'add_money',
    'verify_loop',
    'setup_passkey',
    'home_funded',
    'home_wave',
    'active_issue',
]

const FIELDS = [
    'trigger',
    'checkpoint_s',
    'trigger_signal',
    'arm',
    'flags_loaded',
    'helper_shown_before',
    'rule_match',
    'suppressed_by',
    'journey',
    'surface',
    'step',
    'platform',
    'logged_in',
    'release',
    'is_deposit_details_step',
    'active_dwell_ms',
    'active_idle_ms',
    'dwell_since_passkey_cancel_ms',
    'has_app_error',
    'has_money_failed',
    'has_kyc_blocked',
    'has_rage_taps',
    'local_verify_attempts',
    'passkey_cancel_count',
    'corridor_switch_count',
    'error_retry_count',
    'balance_bucket',
    'has_spent',
    'had_session_friction',
    'seen_deposit_details_unfunded',
    'passkey_step_state',
    'visit_ordinal',
    'interaction_count',
    'details_copy_count',
    'gate_blocked_seen',
    'rail_unavailable_shown',
    'id_capture_closed_count',
    'dwell_since_id_close_ms',
    'add_money_back_count',
    'rail_class',
].sort()

const count = fc.integer({ min: 0, max: 6 })
const ms = fc.integer({ min: 0, max: 600_000 })

/** One browser state, with everything only treatment can change drawn at random too. */
const stateArb = fc.record({
    trigger: fc.constantFrom('time', 'signal', 'eligible' as const),
    checkpointS: fc.constantFrom(0, 15, 30, 60),
    triggerSignal: fc.constantFrom('passkey_cancel', 'money_failed', 'verify_field_error', 'id_capture_closed', null),
    surface: fc.constantFrom(...SURFACES),
    step: fc.constantFrom('screen', 'picker', 'deposit_details', 'passkey', 'passkey_help', 'verify_id' as const),
    idCloses: count,
    sinceIdClose: ms,
    backTaps: count,
    railClass: fc.constantFrom('bank', 'manteca', 'crypto', 'pix', null),
    flagsLoaded: fc.boolean(),
    helperShownBefore: fc.boolean(),
    loggedIn: fc.boolean(),
    balanceUsd: fc.option(fc.double({ min: -5, max: 5_000, noNaN: true }), { nil: null }),
    hasSpent: fc.boolean(),
    flags: fc.record({
        appError: fc.boolean(),
        rageTaps: fc.boolean(),
        moneyFailed: fc.boolean(),
        kycBlocked: fc.boolean(),
    }),
    dwell: ms,
    idle: ms,
    sinceCancel: ms,
    counts: fc.tuple(count, count, count, count, count, count, count),
    bools: fc.tuple(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean()),
    passkeyStepState: fc.constantFrom('inactive', 'ready', 'dedicated_help' as const),
    // treatment-only inputs: must not change any field
    dismissedThisVisit: fc.boolean(),
    whimsyLatched: fc.boolean(),
    demoSurface: fc.option(fc.constantFrom(...SURFACES), { nil: null }),
    memoryCooldown: fc.boolean(),
})

type State = typeof stateArb extends fc.Arbitrary<infer T> ? T : never

function inputFor(st: State, arm: 'control' | 'treatment'): CheckpointPayloadInput {
    const [verify, cancels, switches, retries, visits, interactions, copies] = st.counts
    const [details, friction, seenUnfunded, gate, rail, overlay, nudged] = st.bools
    const memory = createDefaultStuckMemory()
    if (arm === 'treatment' && st.memoryCooldown) {
        memory.dismissedUntil[st.surface] = Date.now() + 86_400_000
        memory.lifetimeDismissCount = 1
    }
    const decisionInput: StuckDecisionInput = {
        surface: st.surface,
        uiEnabled: arm === 'treatment',
        isProdDomain: true,
        dismissedThisVisit: arm === 'treatment' && st.dismissedThisVisit,
        isDepositDetailsStep: details,
        activeDwellMs: st.dwell,
        activeDwellSincePasskeyCancelMs: st.sinceCancel,
        activeIdleMs: st.idle,
        flags: st.flags,
        hadSessionFriction: friction,
        seenDepositDetailsUnfundedInSession: seenUnfunded,
        memory,
        nowMs: 1_700_000_000_000,
        sessionNudgeShown: nudged,
        sessionWhimsyShown: nudged,
        hasOverlayOpen: overlay,
        isKeyboardOpen: false,
        isCopying: false,
        coversContent: false,
        isFlowBusy: false,
        passkeyStepState: st.passkeyStepState,
        localVerifyAttempts: verify,
        passkeyCancelCount: cancels,
        corridorSwitchCount: switches,
        errorRetryCount: retries,
        idCaptureClosedCount: st.idCloses,
        activeDwellSinceIdCloseMs: st.sinceIdClose,
        balanceUsd: st.balanceUsd,
        hasSpent: st.hasSpent,
        demoSurface: arm === 'treatment' ? st.demoSurface : null,
        whimsyLatched: arm === 'treatment' && st.whimsyLatched,
    }
    return {
        trigger: st.trigger,
        checkpointS: st.checkpointS,
        triggerSignal: st.triggerSignal,
        arm,
        flagsLoaded: st.flagsLoaded,
        helperShownBefore: st.helperShownBefore,
        journey: 'deposit',
        surface: st.surface,
        step: st.step,
        railClass: st.railClass,
        platform: 'web',
        loggedIn: st.loggedIn,
        release: 'a0458d8',
        runtime: {
            isDepositDetailsStep: details,
            activeDwellMs: st.dwell,
            activeIdleMs: st.idle,
            activeDwellSincePasskeyCancelMs: st.sinceCancel,
            flags: st.flags,
            localVerifyAttempts: verify,
            passkeyCancelCount: cancels,
            corridorSwitchCount: switches,
            errorRetryCount: retries,
            hadSessionFriction: friction,
            seenDepositDetailsUnfundedInSession: seenUnfunded,
            passkeyStepState: st.passkeyStepState,
            visitOrdinal: visits,
            interactionCount: interactions,
            detailsCopyCount: copies,
            gateBlockedSeen: gate,
            railUnavailableShown: rail,
            idCaptureClosedCount: st.idCloses,
            activeDwellSinceIdCloseMs: st.sinceIdClose,
            addMoneyBackCount: st.backTaps,
        },
        balanceUsd: st.balanceUsd,
        hasSpent: st.hasSpent,
        decisionInput,
    }
}

describe('buildCheckpointPayload', () => {
    // Training uses control rows; the experiment compares arms. Neither works if the arm leaks into the row.
    it('gives both arms the same payload from the same state, except arm', () => {
        fc.assert(
            fc.property(stateArb, (st) => {
                const { arm: controlArm, ...control } = buildCheckpointPayload(inputFor(st, 'control'))
                const { arm: treatmentArm, ...treatment } = buildCheckpointPayload(inputFor(st, 'treatment'))
                expect(controlArm).toBe('control')
                expect(treatmentArm).toBe('treatment')
                expect(treatment).toEqual(control)
            }),
            { numRuns: 300 }
        )
    })

    it('holds only the listed fields: flags, finite counts, buckets and fixed labels, never a route, amount or text', () => {
        fc.assert(
            fc.property(stateArb, fc.constantFrom('control', 'treatment' as const), (st, arm) => {
                const payload = buildCheckpointPayload(inputFor(st, arm))
                expect(Object.keys(payload).sort()).toEqual(FIELDS)
                for (const value of Object.values(payload)) {
                    if (value === null || typeof value === 'boolean') continue
                    if (typeof value === 'number') {
                        expect(Number.isInteger(value)).toBe(true)
                        continue
                    }
                    expect(value).toMatch(/^[a-z0-9_]{1,40}$/)
                }
            }),
            { numRuns: 300 }
        )
    })

    it('reports the rule that matches, and the guard that held it back', () => {
        const st = fc.sample(stateArb, { numRuns: 1, seed: 7 })[0]
        const input = inputFor(
            {
                ...st,
                surface: 'add_money',
                trigger: 'time',
                checkpointS: 60,
                dwell: 60_000,
                bools: [true, false, false, false, false, true, false],
                counts: [0, 0, 0, 0, 1, 0, 0],
            },
            'control'
        )
        const payload = buildCheckpointPayload(input)
        expect(payload.rule_match).toBe('deposit_dwell')
        expect(payload.suppressed_by).toBe('overlay_open')
        expect(payload.checkpoint_s).toBe(60)
        expect(payload.trigger_signal).toBeNull()
    })

    it('buckets the balance without the amount', () => {
        expect(balanceBucket(null)).toBe('unknown')
        expect(balanceBucket(0)).toBe('0')
        expect(balanceBucket(9.99)).toBe('under_10')
        expect(balanceBucket(10)).toBe('10_plus')
        expect(balanceBucket(Number.NaN)).toBe('unknown')
    })
})
