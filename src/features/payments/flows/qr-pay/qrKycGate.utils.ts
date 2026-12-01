import {
    IDENTITY_DOCUMENT_MISSING_CODE,
    IDENTITY_REGION_RESTRICTED_CODE,
    PROVIDER_ID_REQUEST_REASONS,
    QR_IDENTITY_MISSING_CODE,
    QR_IDENTITY_RESTART_PENDING_CODE,
    QrKycState,
} from '@/constants/kyc.consts'
import type { FeatureReport, IdentityVerificationStatus, NextAction, RailCapability } from '@/types/capabilities'
import { entryAction, VERIFY_ACTION } from '@/features/kyc-features/report'
import { deriveGate, type GateState } from '@/utils/capability-gate'

export interface QrKycGate {
    kycGateState: QrKycState
    qrKycUserMessage: string | null
    qrKycActionKey: string | null
}

/**
 * The QR-pay KYC gate: the API's QR answer (`capabilities.features.qr`). The
 * one answer to "can this user pay a QR, and if not, why": the QR pay page,
 * Money settings and the Home checklist all read it, so they cannot disagree.
 */
export function selectQrKycGate(input: {
    isLoading: boolean
    features: FeatureReport | undefined
    nextActions: readonly NextAction[]
    /**
     * The user's rails. An API that sends no report (rolled back past it) is
     * read through the Manteca rails, as it was before the report, so a QR
     * rail that works keeps paying.
     */
    rails?: readonly RailCapability[]
}): QrKycGate {
    const gate = (
        kycGateState: QrKycState,
        qrKycUserMessage: string | null = null,
        qrKycActionKey: string | null = null
    ) => ({
        kycGateState,
        qrKycUserMessage,
        qrKycActionKey,
    })
    if (input.isLoading) return gate(QrKycState.LOADING)
    if (!input.features) {
        // No report and no rails: a visitor with no account yet. Verification is their way in.
        if (!input.rails?.length) return gate(QrKycState.REQUIRES_IDENTITY_VERIFICATION)
        return qrGateFromRails(input.rails, input.nextActions)
    }
    const entry = input.features.qr
    const action = entryAction(entry, input.nextActions)
    const message = entry.message || null
    switch (entry.state) {
        case 'on':
            return gate(QrKycState.PROCEED_TO_PAY)
        case 'refused':
            // A terminal decision on the ID: verification can no longer be offered, for any rail.
            if (entry.reason === IDENTITY_REGION_RESTRICTED_CODE) return gate(QrKycState.REGION_RESTRICTED)
            if (action?.kind === 'restart-identity') return gate(QrKycState.PROVIDER_RESTART_IDENTITY, message)
            return gate(QrKycState.PROVIDER_REJECTION_BLOCKED, message)
        case 'action_required':
            if (entry.action === VERIFY_ACTION) return gate(QrKycState.REQUIRES_IDENTITY_VERIFICATION)
            if (action?.kind === 'restart-identity') return gate(QrKycState.PROVIDER_RESTART_IDENTITY, message)
            // This surface has no email form; the blocked ending sends the user to support.
            if (action?.kind === 'provide-email') return gate(QrKycState.PROVIDER_REJECTION_BLOCKED, message)
            return gate(QrKycState.PROVIDER_REJECTION_FIXABLE, message, action?.kind === 'sumsub' ? action.key : null)
        case 'setting_up':
        case 'pending':
            return gate(QrKycState.IDENTITY_VERIFICATION_IN_PROGRESS)
        case 'ready':
            return gate(QrKycState.REQUIRES_IDENTITY_VERIFICATION)
        default:
            // A state this build does not know: block payment and let /verify ask the server.
            return gate(QrKycState.REQUIRES_IDENTITY_VERIFICATION)
    }
}

/** Manteca methods that pay a QR (the pool QR rails are `qr-only`). */
const QR_PAYING_METHODS: ReadonlySet<string> = new Set(['PIX_BR', 'MERCADOPAGO_QR_AR'])

/** The Manteca rails' answer to a QR payment, for an API that sends no feature report. */
function qrGateFromRails(rails: readonly RailCapability[], nextActions: readonly NextAction[]): QrKycGate {
    // Only a rail that can pay a QR: a bank-only Manteca rail (BANK_TRANSFER_AR) says nothing of `pay`,
    // and its rail-level status must not open a payment it cannot make.
    const mantecaRails = rails.filter(
        (rail) =>
            rail.provider === 'manteca' &&
            (rail.operations?.pay !== undefined ||
                rail.channel === 'qr-only' ||
                QR_PAYING_METHODS.has(rail.method.toUpperCase()))
    )
    const rail = deriveGate({ rails: mantecaRails, nextActions: [...nextActions], isLoading: false }, 'pay')
    return qrGateFromGate(rail)
}

function qrGateFromGate(gate: GateState): QrKycGate {
    const message = 'userMessage' in gate ? (gate.userMessage ?? null) : null
    const closed = (
        kycGateState: QrKycState,
        userMessage: string | null = null,
        qrKycActionKey: string | null = null
    ) => ({
        kycGateState,
        qrKycUserMessage: userMessage,
        qrKycActionKey,
    })
    switch (gate.kind) {
        case 'ready':
            return closed(QrKycState.PROCEED_TO_PAY)
        case 'pending':
        case 'waiting-on-provider':
            return closed(QrKycState.IDENTITY_VERIFICATION_IN_PROGRESS)
        case 'restart-identity':
            return closed(QrKycState.PROVIDER_RESTART_IDENTITY, message)
        // This surface has no email form or terms step: the blocked ending sends the user to support.
        case 'blocked-rejection':
        case 'provide-email':
        case 'accept-tos':
            return closed(QrKycState.PROVIDER_REJECTION_BLOCKED, message)
        case 'fixable-rejection':
            return closed(
                QrKycState.PROVIDER_REJECTION_FIXABLE,
                message,
                gate.nextAction?.kind === 'sumsub' ? gate.nextAction.key : null
            )
        default:
            return closed(QrKycState.REQUIRES_IDENTITY_VERIFICATION)
    }
}

/**
 * Causes whose verification step is the identity restart, not a new check,
 * in the order the verify-again screen explains them: an imported account with
 * no ID on file, a new ID check the user has not finished, an ID whose name or
 * number the payment partner cannot use, a provider asking for a new ID.
 */
const IDENTITY_RESTART_ORDER = [
    IDENTITY_DOCUMENT_MISSING_CODE,
    QR_IDENTITY_RESTART_PENDING_CODE,
    QR_IDENTITY_MISSING_CODE,
    ...PROVIDER_ID_REQUEST_REASONS,
] as const
export type QrIdentityRestartReason = (typeof IDENTITY_RESTART_ORDER)[number]
const SHARED_IDENTITY_REASONS: ReadonlySet<string> = new Set([
    IDENTITY_DOCUMENT_MISSING_CODE,
    QR_IDENTITY_RESTART_PENDING_CODE,
    QR_IDENTITY_MISSING_CODE,
])

/** QR owns Manteca rail causes and provider-less identity actions; another provider's shared restart purpose cannot change the QR check. */
export function qrIdentityRestartReason(input: {
    mantecaRails: RailCapability[]
    nextActions: NextAction[]
}): QrIdentityRestartReason | null {
    const named = new Set([
        ...input.nextActions
            .filter((action) => action.kind === 'restart-identity' && SHARED_IDENTITY_REASONS.has(action.purpose))
            .map((action) => action.purpose),
        ...input.mantecaRails.map((rail) => rail.resolved?.blocking?.code ?? rail.reason?.code ?? ''),
    ])
    return IDENTITY_RESTART_ORDER.find((code) => named.has(code)) ?? null
}

/**
 * Whether the QR verification step must restart the identity check. In both
 * causes the user is approved, so the start route answers "already approved"
 * and opens nothing (TASK-22698). The rail reason is read as well as the action
 * purpose: the backend shares one `restart-identity` action between causes and
 * names it after the first one.
 */
export function qrVerificationNeedsRestart(input: {
    mantecaRails: RailCapability[]
    nextActions: NextAction[]
}): boolean {
    return qrIdentityRestartReason(input) !== null
}

/**
 * Whether QR pay is a path for the user: now (PROCEED_TO_PAY), or once
 * verified, reviewed or fixed (requires verification, in progress, fixable,
 * restart with another ID). Not a path when a provider blocks it or the
 * region is refused. `undefined` while the gate is loading.
 */
export function qrPayIsAPath(state: QrKycState): boolean | undefined {
    switch (state) {
        case QrKycState.LOADING:
            return undefined
        case QrKycState.PROVIDER_REJECTION_BLOCKED:
        case QrKycState.REGION_RESTRICTED:
            return false
        default:
            return true
    }
}

/**
 * What the failed-scan card offers when the API refuses the scan for identity
 * (MANTECA_KYC_REQUIRED). The verification step is offered only where it can
 * change the answer: an ID not yet verified, a verified ID the API asks to
 * restart, or a QR answer that still asks for a step (the QR start enables the
 * pool rails). A verified user whose QR answer is already open gets nothing
 * from it: the start route answers "already approved" and the card would loop.
 * Only support can fix their account, so the card says so.
 */
export type QrKycRefusalStep = 'refused' | 'closed' | 'verify' | 'support'

export function qrKycRefusalStep(input: {
    /** the QR start answered with a final refusal */
    isUnlockRefused: boolean
    /** the ID check ended on a final decision */
    isTerminalFailure: boolean
    needsIdentityRestart: boolean
    identityStatus: IdentityVerificationStatus
    /** the API's QR answer, before the Pix pay routes force it open */
    qrGateState: QrKycState
}): QrKycRefusalStep {
    if (input.isUnlockRefused) return 'refused'
    if (input.isTerminalFailure) return 'closed'
    if (input.needsIdentityRestart || input.identityStatus !== 'verified') return 'verify'
    return input.qrGateState === QrKycState.PROCEED_TO_PAY ? 'support' : 'verify'
}
