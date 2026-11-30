import type { PaperworkVerificationQuestions } from '@/app/actions/types/kyc-paperwork-verification.types'
import { PAPERWORK_VERIFICATION_FLOW, type KycDocumentPlan } from '@/app/actions/types/kyc-workflow.types'
import { idCheckLeftPartWay } from '@/features/kyc-features/reportFields'
import { resumeStep } from '@/features/paperwork-verification/paperworkVerification.utils'
import type { IdentityVerification } from '@/types/capabilities'
import { rejectActionOf } from '@/utils/identity-rejection.utils'

/**
 * Where the ID check stands, as the Verification screen shows it (spec 4.3): the "ID check" card
 * before it is sent (`not_started`, `part_way`), a notice while it waits or needs the user
 * (`in_review`, `retake`, `action_needed`, `not_accepted`), nothing once it is verified.
 */
export type IdCheckStage =
    | 'not_started'
    | 'part_way'
    | 'in_review'
    | 'retake'
    | 'action_needed'
    | 'not_accepted'
    | 'region_restricted'
    | 'verified'

/**
 * `terminal` is `useIdentityVerification().isTerminalFailure`: a final decision, also one stored as
 * action_required. A region refusal is not terminal there: it has its own screen, so it shows no
 * notice here (`region_restricted`) and the drawers say what opens after the ID check.
 */
export function idCheckStage(identity: IdentityVerification, terminal: boolean): IdCheckStage {
    if (terminal) return 'not_accepted'
    switch (identity.status) {
        case 'verified':
            return 'verified'
        case 'processing':
            return 'in_review'
        case 'not_started':
            return 'not_started'
        case 'action_required':
            if (idCheckLeftPartWay(identity)) return 'part_way'
            return rejectActionOf(identity.rejectLabels ?? []) === 'retry_selfie' ? 'retake' : 'action_needed'
        case 'failed':
            return identity.canRetry === true ? 'action_needed' : 'region_restricted'
    }
}

/** The ID check's steps in the order /verify asks them, as the "ID check" card lists them. */
export const ID_CHECK_STEPS = ['residence', 'questions', 'photo', 'selfie'] as const
export type IdCheckStep = (typeof ID_CHECK_STEPS)[number]

/**
 * The step the "ID check" card puts next, from what the server holds: the plan says whether the residence is still
 * needed, the questions whether every answer is saved. /verify resumes from the same two reads. The photo and the
 * selfie are sent together, so the photo is the furthest step the card can show. Without a plan on Smart Paperwork
 * Verification, a check left part way has its residence set.
 */
export function nextIdCheckStep(
    stage: 'not_started' | 'part_way',
    plan: KycDocumentPlan | null | undefined,
    questions: PaperworkVerificationQuestions | undefined
): IdCheckStep {
    if (plan?.flow !== PAPERWORK_VERIFICATION_FLOW || plan.unavailableReason)
        return stage === 'part_way' ? 'questions' : 'residence'
    if (plan.needs?.includes('residence')) return 'residence'
    if (plan.needs?.length || !questions?.available || resumeStep(questions) !== null) return 'questions'
    return 'photo'
}

/**
 * What a "verify first" gate offers for the ID check (TASK-25514): `start` a check never begun,
 * `resume` one left before the scan was sent or one the provider asked to retake or fix (the start
 * opens the check at what it needs, as Home's Verify row does), `wait` while the sent check is
 * reviewed. Null for every other stage: a refusal or a verified identity keeps the gate's own answer.
 * A refused ID country (`region_restricted`) has no "use another ID" path: its own screen offers none.
 */
export type IdCheckGate = 'start' | 'resume' | 'wait'

export function idCheckGate(identity: IdentityVerification, terminal: boolean): IdCheckGate | null {
    switch (idCheckStage(identity, terminal)) {
        case 'not_started':
            return 'start'
        case 'part_way':
        case 'retake':
        case 'action_needed':
            return 'resume'
        case 'in_review':
            return 'wait'
        default:
            return null
    }
}
