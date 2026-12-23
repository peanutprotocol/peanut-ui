import type { FeatureReport, NextAction } from '@/types/capabilities'
import {
    cardDocumentTaskKind,
    isBridgeDocumentTask,
    isCardDocumentTask,
    reportTasks,
    selectVerifyTasks,
} from '@/utils/bridge-tasks.utils'

/** A step a feature still asks for once the review passed (Rain's proof of address, a bank document). */
export type FollowUpLabel =
    | 'cardAddress'
    | 'cardIdentity'
    | 'cardInfo'
    | 'cardTerms'
    | 'bankDocument'
    | 'bankTerms'
    | 'bankCheck'

/** A step a feature still asks for once the identity is verified, as a row above the ways to add money. */
export interface FollowUpStep {
    label: FollowUpLabel
    /** the sentence Home's task card says about it, under the row's title */
    note:
        | 'home.pendingTasks.cardAddressDescription'
        | 'home.pendingTasks.cardIdentityDescription'
        | 'home.pendingTasks.cardInfoDescription'
        | 'home.pendingTasks.cardTosDescription'
        | 'home.pendingTasks.tosDescription'
        | 'home.pendingTasks.verifyDescription'
        | 'kyc.setup.documentDescription'
    /** the page that holds the step; none for a bank's, which starts in place as its account's step */
    href?: string
}

/**
 * Where each step is done: the card's on /card, which holds the upload or hosted portal handoff;
 * a bank's (the document, the terms, the partner's own check) in place, as the step of the bank
 * account that asks for it (`useAccountStep`). Home hid its terms card during onboarding, so a row
 * that sent the user there led nowhere (Release 171 UX audit F6).
 */
export function followUpStep(task: NextAction, cardReason?: string): FollowUpStep {
    if (isCardDocumentTask(task)) {
        switch (cardDocumentTaskKind(task, cardReason)) {
            case 'proofOfAddress':
                return { label: 'cardAddress', note: 'home.pendingTasks.cardAddressDescription', href: '/card' }
            case 'additionalInfo':
                return { label: 'cardInfo', note: 'home.pendingTasks.cardInfoDescription', href: '/card' }
            case 'tos':
                return { label: 'cardTerms', note: 'home.pendingTasks.cardTosDescription', href: '/card' }
            case 'identity':
                return { label: 'cardIdentity', note: 'home.pendingTasks.cardIdentityDescription', href: '/card' }
        }
    }
    if (task.kind === 'accept-tos') return { label: 'bankTerms', note: 'home.pendingTasks.tosDescription' }
    if (task.kind === 'sumsub') return { label: 'bankDocument', note: 'kyc.setup.documentDescription' }
    return { label: 'bankCheck', note: 'home.pendingTasks.verifyDescription' }
}

/**
 * The steps still between the verified identity and its payments: Home's tasks whose feature
 * waits on them. A request on a feature that is on (Bridge's terms, its own check or a document,
 * due by a date) keeps a working rail working, so Home carries it and the verified screen does
 * not (Chip, ui#3913). Once such a request falls due, its feature waits on it again and it is a step.
 */
export function verifiedFollowUps(nextActions: NextAction[], report: FeatureReport | undefined): FollowUpStep[] {
    const waitingBankKeys = new Set(
        reportTasks(report, nextActions)
            .filter(
                ({ feature, entry }) => (feature === 'bank' || feature === 'local') && entry.state === 'action_required'
            )
            .map(({ action }) => action.key)
    )
    return (
        selectVerifyTasks(nextActions, report)
            // the card's and the bank documents' tasks are picked from waiting features only
            .filter((task) => isCardDocumentTask(task) || isBridgeDocumentTask(task) || waitingBankKeys.has(task.key))
            .map((task) => followUpStep(task, report?.card?.reason))
    )
}
