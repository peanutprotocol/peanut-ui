import { decideStuckIntervention, matchSurfaceRule } from './decideIntervention'
import { createDefaultStuckMemory } from './memory'
import type { StuckRuntimeSnapshot } from './signalStore'
import type {
    StuckBalanceBucket,
    StuckCheckpointPayload,
    StuckCheckpointSignal,
    StuckCheckpointTrigger,
    StuckDecisionInput,
    StuckInterventionDecision,
    StuckJourney,
    StuckRailClass,
    StuckStep,
    StuckSurface,
} from './types'

/**
 * Design and field list: mono engineering/analytics/activation/2026-11-28-realtime-stuck-detection/model-design-2026-12.md
 * (C1-C7, S1-S3). One pure builder, so the logger and any future scorer read the same row.
 */
export interface CheckpointPayloadInput {
    trigger: StuckCheckpointTrigger
    checkpointS: number | null
    triggerSignal: StuckCheckpointSignal | null
    arm: 'control' | 'treatment'
    flagsLoaded: boolean
    /** Landed this session, or a cooldown on the device from an earlier one. */
    helperShownBefore: boolean
    journey: StuckJourney
    surface: StuckSurface
    step: StuckStep
    railClass: StuckRailClass | null
    platform: string
    loggedIn: boolean
    release: string
    runtime: Pick<
        StuckRuntimeSnapshot,
        | 'isDepositDetailsStep'
        | 'activeDwellMs'
        | 'activeIdleMs'
        | 'activeDwellSincePasskeyCancelMs'
        | 'flags'
        | 'localVerifyAttempts'
        | 'passkeyCancelCount'
        | 'corridorSwitchCount'
        | 'errorRetryCount'
        | 'hadSessionFriction'
        | 'seenDepositDetailsUnfundedInSession'
        | 'passkeyStepState'
        | 'visitOrdinal'
        | 'interactionCount'
        | 'detailsCopyCount'
        | 'gateBlockedSeen'
        | 'railUnavailableShown'
        | 'idCaptureClosedCount'
        | 'activeDwellSinceIdCloseMs'
        | 'addMoneyBackCount'
    >
    balanceUsd: number | null
    hasSpent: boolean
    /** The decision input for this state; `policyOf` takes the arm out of it. */
    decisionInput: StuckDecisionInput
}

/**
 * The policy's answer with everything only treatment can change taken out: the flag, demo mode, a dismissal or
 * tap this visit, the wave latch, and the device's cooldowns (only treatment writes them). So `rule_match` and
 * `suppressed_by` read the same in both arms for the same state.
 */
export function policyOf(decisionInput: StuckDecisionInput): {
    input: StuckDecisionInput
    decision: StuckInterventionDecision
} {
    const input: StuckDecisionInput = {
        ...decisionInput,
        uiEnabled: true,
        demoSurface: null,
        dismissedThisVisit: false,
        whimsyLatched: false,
        disabledSurfaces: [],
        memory: createDefaultStuckMemory(),
    }
    return { input, decision: decideStuckIntervention(input) }
}

export function balanceBucket(balanceUsd: number | null): StuckBalanceBucket {
    if (balanceUsd === null || !Number.isFinite(balanceUsd)) return 'unknown'
    if (balanceUsd <= 0) return '0'
    return balanceUsd < 10 ? 'under_10' : '10_plus'
}

export function buildCheckpointPayload(input: CheckpointPayloadInput): StuckCheckpointPayload {
    const { runtime } = input
    const policy = policyOf(input.decisionInput)
    return {
        trigger: input.trigger,
        checkpoint_s: input.trigger === 'time' ? input.checkpointS : null,
        trigger_signal: input.trigger === 'signal' ? input.triggerSignal : null,
        arm: input.arm,
        flags_loaded: input.flagsLoaded,
        helper_shown_before: input.helperShownBefore,
        rule_match: matchSurfaceRule(policy.input)?.reason ?? null,
        suppressed_by: policy.decision.show ? null : policy.decision.suppressedBy,
        journey: input.journey,
        surface: input.surface,
        step: input.step,
        platform: input.platform,
        logged_in: input.loggedIn,
        release: input.release,
        is_deposit_details_step: runtime.isDepositDetailsStep,
        active_dwell_ms: Math.round(runtime.activeDwellMs),
        active_idle_ms: Math.round(runtime.activeIdleMs),
        dwell_since_passkey_cancel_ms: Math.round(runtime.activeDwellSincePasskeyCancelMs),
        has_app_error: runtime.flags.appError,
        has_money_failed: runtime.flags.moneyFailed,
        has_kyc_blocked: runtime.flags.kycBlocked,
        has_rage_taps: runtime.flags.rageTaps,
        local_verify_attempts: runtime.localVerifyAttempts,
        passkey_cancel_count: runtime.passkeyCancelCount,
        corridor_switch_count: runtime.corridorSwitchCount,
        error_retry_count: runtime.errorRetryCount,
        balance_bucket: balanceBucket(input.balanceUsd),
        has_spent: input.hasSpent,
        had_session_friction: runtime.hadSessionFriction,
        seen_deposit_details_unfunded: runtime.seenDepositDetailsUnfundedInSession,
        passkey_step_state: runtime.passkeyStepState,
        visit_ordinal: runtime.visitOrdinal,
        interaction_count: runtime.interactionCount,
        details_copy_count: runtime.detailsCopyCount,
        gate_blocked_seen: runtime.gateBlockedSeen,
        rail_unavailable_shown: runtime.railUnavailableShown,
        id_capture_closed_count: runtime.idCaptureClosedCount,
        dwell_since_id_close_ms: Math.round(runtime.activeDwellSinceIdCloseMs),
        add_money_back_count: runtime.addMoneyBackCount,
        rail_class: input.railClass,
    }
}
