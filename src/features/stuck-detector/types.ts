import type { MascotPose } from '@/components/Global/PeanutMascot/PeanutMascot.types'

export type StuckJourney =
    | 'signup'
    | 'kyc'
    | 'account_setup'
    | 'deposit'
    | 'qr_pay'
    | 'withdraw'
    | 'card'
    | 'send'
    | 'other'

export type StuckSurface = 'add_money' | 'verify_loop' | 'setup_passkey' | 'home_funded' | 'home_wave' | 'active_issue'

/** Poses the walking Peanut buddy transitions into cleanly from `walking`. */
export type StuckBuddyPose = Extract<MascotPose, 'waving-hello' | 'thinking' | 'worried'>

export type BugReportCategory = 'payment_failed' | 'screen_stuck' | 'something_wrong'

export interface StuckSessionFlags {
    appError: boolean
    rageTaps: boolean
    moneyFailed: boolean
    kycBlocked: boolean
}

/**
 * Functional dismissal preferences (never model scores, never analytics state).
 * Persists regardless of analytics opt-out so opted-out users are never re-nagged.
 */
export interface StuckMemory {
    /** Per-surface 7-day cooldown timestamps (written on dismiss, action, or whimsy cameo). */
    dismissedUntil: Partial<Record<StuckSurface, number>>
    /** Cross-surface 24h quiet period after any stuck-help dismissal or action (never set by whimsy wave). */
    globalQuietUntil: number
    /** Lifetime count of explicit dismissals; once >= LIFETIME_DISMISS_CAP, proactive stuck nudges stay off. */
    lifetimeDismissCount: number
}

export type PasskeyStepState = 'inactive' | 'ready' | 'dedicated_help'

export interface StuckDecisionInput {
    surface: StuckSurface | null
    uiEnabled: boolean
    isProdDomain: boolean
    dismissedThisVisit: boolean
    /** True only when `AddMoneyBankDetails` or `MantecaDepositShareDetails` is mounted (not amount/ToS/verify steps). */
    isDepositDetailsStep: boolean
    /** Active visible dwell time on the current screen/step (paused while document is hidden). */
    activeDwellMs: number
    /** Active visible dwell time since the latest passkey cancel/failure on the current step. */
    activeDwellSincePasskeyCancelMs: number
    /** Active visible idle time since last click/keyboard/scroll/touch activity (paused while hidden). */
    activeIdleMs: number
    flags: StuckSessionFlags
    /** Session-scoped factual friction (available identically in both control and treatment arms). */
    hadSessionFriction: boolean
    /** Session-scoped flag set when leaving bank details (>=10s dwell, verified $0 balance); identical in both arms. */
    seenDepositDetailsUnfundedInSession: boolean
    memory: StuckMemory
    nowMs: number
    sessionNudgeShown: boolean
    sessionWhimsyShown: boolean
    hasOverlayOpen: boolean
    isKeyboardOpen: boolean
    /** A copy landed in the last `COPY_QUIET_MS`: the user is copying details and must see every row. */
    isCopying: boolean
    /** A control sits where the helper would stand; the helper never covers a control or an input. */
    coversContent: boolean
    isFlowBusy: boolean
    passkeyStepState: PasskeyStepState
    localVerifyAttempts: number
    passkeyCancelCount: number
    corridorSwitchCount: number
    errorRetryCount: number
    /** Closes of the ID photo capture without a submit, on `/verify` (rules v2, R1). */
    idCaptureClosedCount: number
    /** Active visible dwell since the latest ID capture close. */
    activeDwellSinceIdCloseMs: number
    /** `null` while wallet balance is still loading (never coerced to 0). */
    balanceUsd: number | null
    hasSpent: boolean
    demoSurface: StuckSurface | null
    /** True once `home_wave` has started entering on the current route so a minor touch/scroll does not unmount it mid-wave. */
    whimsyLatched?: boolean
    /** Surfaces switched off remotely (the flag's payload): treatment acts as flag off there; empty when absent. */
    disabledSurfaces?: readonly StuckSurface[]
}

export type StuckSuppressionReason =
    | 'flag_off'
    | 'dismissed_this_visit'
    | 'no_surface'
    | 'overlay_open'
    | 'keyboard_open'
    | 'copying'
    | 'flow_busy'
    | 'setup_error_open'
    | 'already_nudged_session'
    | 'lifetime_cap_reached'
    | 'cooldown_active'
    | 'below_threshold'
    | 'surface_off'
    | 'covers_content'

export type StuckTriggerReason =
    | 'demo_override'
    | 'repeat_unfunded_visit'
    | 'corridor_bounce'
    | 'deposit_dwell'
    | 'verify_field_loop'
    | 'verify_id_repeat_close'
    | 'verify_id_stall_after_close'
    | 'passkey_repeat_cancel'
    | 'passkey_stall_after_cancel'
    | 'funded_no_spend'
    | 'home_idle_wave'
    | 'repeat_error_retry'
    | 'active_money_failed'
    | 'active_error_rage'

export type StuckInterventionDecision =
    | {
          show: true
          /** Whether this match would also be eligible in control arm (false for demo overrides). */
          eligible: boolean
          surface: StuckSurface
          pose: StuckBuddyPose
          mode: 'stuck' | 'whimsy'
          reason: StuckTriggerReason
          isDemo: boolean
      }
    | {
          show: false
          /**
           * Set when the trigger rule matched cleanly under all safety guards and caps,
           * and was suppressed ONLY because `uiEnabled === false` (control arm for 50/50 holdout).
           */
          eligibleInControl?: {
              surface: StuckSurface
              mode: 'stuck' | 'whimsy'
              reason: Exclude<StuckTriggerReason, 'demo_override'>
          }
          suppressedBy: StuckSuppressionReason
      }

/** The step inside a route that a checkpoint describes (fixed set: never a route parameter). */
export type StuckStep =
    | 'screen'
    | 'picker'
    | 'deposit_details'
    | 'account_details'
    | 'passkey'
    | 'passkey_help'
    | 'verify_intro'
    | 'verify_purpose'
    | 'verify_work'
    | 'verify_money'
    | 'verify_birth'
    | 'verify_address'
    | 'verify_phone'
    | 'verify_declarations'
    | 'verify_tax'
    | 'verify_cpf_record'
    | 'verify_bridge_terms'
    | 'verify_id'
    | 'verify_review'
    | 'verify_verified'
    | 'verify_address_proof'

/** Signals that get a checkpoint row of their own: three of the six rules fire on one. */
export type StuckCheckpointSignal = 'passkey_cancel' | 'money_failed' | 'verify_field_error' | 'id_capture_closed'

/** What wrote the row: a dwell mark (0, 15, 30, 60 s), a signal, or a rule match that passed every guard. */
export type StuckCheckpointTrigger = 'time' | 'signal' | 'eligible'

/** The deposit route's class: a fixed label from the route, never the country. */
export type StuckRailClass = 'bank' | 'manteca' | 'crypto' | 'pix'

export type StuckBalanceBucket = 'unknown' | '0' | 'under_10' | '10_plus'

/**
 * One `stuck_signal_checkpoint` row: what the browser knew at that moment, the training set for a future
 * model (mono engineering/analytics/activation/2026-11-28-realtime-stuck-detection/model-design-2026-12.md).
 * Counters, flags, buckets and fixed labels only: no route parameter, no amount, no free text.
 */
export interface StuckCheckpointPayload {
    trigger: StuckCheckpointTrigger
    /** The dwell mark for `time` rows; null for the others. */
    checkpoint_s: number | null
    trigger_signal: StuckCheckpointSignal | null
    arm: 'control' | 'treatment'
    flags_loaded: boolean
    helper_shown_before: boolean
    rule_match: Exclude<StuckTriggerReason, 'demo_override'> | null
    suppressed_by: StuckSuppressionReason | null
    journey: StuckJourney
    surface: StuckSurface
    step: StuckStep
    platform: string
    logged_in: boolean
    release: string
    is_deposit_details_step: boolean
    active_dwell_ms: number
    active_idle_ms: number
    dwell_since_passkey_cancel_ms: number
    has_app_error: boolean
    has_money_failed: boolean
    has_kyc_blocked: boolean
    has_rage_taps: boolean
    local_verify_attempts: number
    passkey_cancel_count: number
    corridor_switch_count: number
    error_retry_count: number
    balance_bucket: StuckBalanceBucket
    has_spent: boolean
    had_session_friction: boolean
    seen_deposit_details_unfunded: boolean
    passkey_step_state: PasskeyStepState
    visit_ordinal: number
    interaction_count: number
    details_copy_count: number
    gate_blocked_seen: boolean
    rail_unavailable_shown: boolean
    id_capture_closed_count: number
    dwell_since_id_close_ms: number
    add_money_back_count: number
    rail_class: StuckRailClass | null
}
