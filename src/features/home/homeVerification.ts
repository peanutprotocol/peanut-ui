import { MAIN_BANK_CURRENCIES, OTHER_BANK_CURRENCIES, TRANSFER_CURRENCIES } from '@/features/kyc-features/accountsGroup'
import type { DepositAccountStatus, DepositCorridor } from '@/features/deposit-accounts/types'
import {
    accountEntry,
    accountWord,
    isBankPostalCodeStep,
    offeredStatusWord,
    type StatusWord,
} from '@/features/kyc-features/report'
import { idCheckLeftPartWay } from '@/features/kyc-features/reportFields'
import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import type {
    FeatureReport,
    FeatureReportEntry,
    IdentityVerification,
    NextAction,
    SignupIntents,
} from '@/types/capabilities'
import type { VerifyRowStatus } from '@/utils/activation-step.utils'
import { isBridgeDocumentTask } from '@/utils/bridge-tasks.utils'
import { rejectActionOf } from '@/utils/identity-rejection.utils'

/**
 * What Home says about verification (TASK-25133, spec 6.1 and 6.2), as pure decisions. During
 * onboarding the checklist carries every state on the row of its step; after it, a wait or a refusal
 * is one Activity row and a card shows only when the user must act.
 *
 * Every word comes from `statusWord`; nothing here maps a state to a word of its own.
 */

/** The ID check as the "Verify identity" row says it (spec 3, second table). */
export type IdCheckRow = 'start' | 'continue' | 'in_review' | 'selfie_retake' | 'action_needed' | 'failed' | 'done'

/** The ID check asks for a new selfie, and a retry can still pass. */
export function asksForSelfie(identity: IdentityVerification | undefined, isTerminalFailure: boolean): boolean {
    return (
        identity?.status === 'action_required' &&
        !isTerminalFailure &&
        rejectActionOf(identity.rejectLabels ?? []) === 'retry_selfie'
    )
}

/**
 * The "Verify identity" row. The onboarding rule (`verifyRowStatus`) decides done, in review and
 * failed; the identity adds what that rule cannot tell: a check left part way (`notSubmitted`,
 * api#2301; absent reads as not part way) and a selfie retake, which shows even while another
 * account already moves money.
 */
export function idCheckRow(input: {
    verify: VerifyRowStatus
    identity: IdentityVerification | undefined
    isTerminalFailure: boolean
}): IdCheckRow {
    const { verify, identity, isTerminalFailure } = input
    if (asksForSelfie(identity, isTerminalFailure)) return 'selfie_retake'
    switch (verify) {
        case 'todo':
            return 'start'
        case 'in_review':
            return 'in_review'
        case 'action_required':
            return idCheckLeftPartWay(identity) ? 'continue' : 'action_needed'
        case 'failed':
            return 'failed'
        case 'done':
            return 'done'
    }
}

/** One account Home names: a bank currency ("USD account") or a local transfer ("ARS"). */
export interface HomeAccount {
    currency: string
    transfer: boolean
}

interface AccountWord extends HomeAccount {
    word: StatusWord
    /** the account's step is the Bridge postal code correction */
    postalStep?: true
}

const isTransfer = (currency: string) => (TRANSFER_CURRENCIES as readonly string[]).includes(currency)
const BANK_CURRENCIES: readonly string[] = [...MAIN_BANK_CURRENCIES, ...OTHER_BANK_CURRENCIES]

function wordOf(report: FeatureReport, currency: string): AccountWord | null {
    const transfer = isTransfer(currency)
    const entry = accountEntry(report, transfer ? 'local' : 'bank', currency)
    const word = offeredStatusWord(entry)
    if (!word) return null
    return isBankPostalCodeStep(entry) ? { currency, transfer, word, postalStep: true } : { currency, transfer, word }
}

const present = <T>(items: (T | null)[]): T[] => items.filter((item): item is T => item !== null)

/**
 * The accounts the user declared at signup (spec 6.1 rule 1): the local transfer of the residence
 * for a declared local deposit, and USD and EUR, plus any other bank currency already asked for, for
 * a declared bank transfer. A resident of Argentina gets ARS without a pick, so the declaration
 * filters it. An account the screens do not show (not offered here) is not on the list.
 */
export function declaredAccounts(report: FeatureReport, intents: SignupIntents | null): AccountWord[] {
    if (!intents) return []
    const local = intents.local ? present(TRANSFER_CURRENCIES.map((currency) => wordOf(report, currency))) : []
    const bank = intents.bank
        ? present(BANK_CURRENCIES.map((currency) => wordOf(report, currency))).filter(
              (account) =>
                  (MAIN_BANK_CURRENCIES as readonly string[]).includes(account.currency) ||
                  account.word !== 'not_set_up'
          )
        : []
    return [...local, ...bank]
}

/** The order the Add money row picks a declared account in: what the user can act on first. */
const ADD_MONEY_ORDER: readonly Exclude<StatusWord, 'available'>[] = [
    'action_needed',
    'under_review',
    'getting_ready',
    'not_set_up',
    'waitlist',
    'not_approved',
]

/** An active standing bank account the user already opened, ready to receive a deposit. */
export interface OpenBankAccount {
    currency: string
    corridor: DepositCorridor
}

/** The "Add money" row: today's line, an open standing account at $0, or one declared account and its word. */
export type AddMoneyRow =
    | { kind: 'default' }
    | { kind: 'account'; account: HomeAccount; word: Exclude<StatusWord, 'available'> }
    | { kind: 'open_account'; account: OpenBankAccount }
    | { kind: 'open_accounts' }

/**
 * The "Add money" row during onboarding (spec 6.1). Before the ID check it is today's line: the
 * accounts open after it. Once the user opens a standing bank account and still has $0 balance, the
 * row names that open account and links straight to its bank details. Otherwise a declared account
 * that works silences the row (rule 2), also while another one asks for a document; otherwise it
 * names the first declared account, in the order above; Action needed opens its step.
 */
export function addMoneyRow(input: {
    report: FeatureReport
    intents: SignupIntents | null
    identityVerified: boolean
    openBankAccounts?: readonly OpenBankAccount[]
}): AddMoneyRow {
    if (!input.identityVerified) return { kind: 'default' }
    if (input.openBankAccounts && input.openBankAccounts.length === 1) {
        return { kind: 'open_account', account: input.openBankAccounts[0] }
    }
    if (input.openBankAccounts && input.openBankAccounts.length > 1) {
        return { kind: 'open_accounts' }
    }
    const declared = declaredAccounts(input.report, input.intents)
    if (declared.some((account) => account.word === 'available')) return { kind: 'default' }
    for (const word of ADD_MONEY_ORDER) {
        const hit = declared.find((account) => account.word === word)
        if (hit) return { kind: 'account', account: { currency: hit.currency, transfer: hit.transfer }, word }
    }
    return { kind: 'default' }
}

/**
 * The "First payment" row's card word (spec 6.1): Under review or Not approved when the user declared
 * the card and the ID check is done; null keeps today's line.
 */
export function firstPaymentCardWord(input: {
    report: FeatureReport
    intents: SignupIntents | null
    identityVerified: boolean
}): 'under_review' | 'not_approved' | null {
    if (!input.identityVerified || !input.intents?.card) return null
    const word = offeredStatusWord(input.report.card)
    return word === 'under_review' || word === 'not_approved' ? word : null
}

/**
 * One Activity row after onboarding: an account or the card that waits or was refused (spec 6.2 rule 1).
 * `since` is the entry's own time, which places the row among the payments. The API sends it when a
 * stored time records the state (peanut-api-ts #2352); an entry without one has no `since`.
 */
export type ActivityStatusRow = (
    | {
          kind: 'account'
          account: HomeAccount
          word: 'getting_ready' | 'under_review' | 'not_approved' | 'action_needed' | 'waitlist'
      }
    | { kind: 'card'; word: 'getting_ready' | 'under_review' | 'not_approved' }
) & { since?: string }

const isWaitOrRefusal = (word: StatusWord | null): word is 'getting_ready' | 'under_review' | 'not_approved' =>
    word === 'getting_ready' || word === 'under_review' || word === 'not_approved'

/** The row's time: the request's, while a provider's request for more information gives the word; else the entry's. */
const sinceOf = (entry: FeatureReportEntry | undefined) => {
    const since = entry?.informationRequest?.since ?? entry?.since
    return since ? { since } : {}
}

/**
 * A provider's request for more information the user can answer is an Activity row too: it has no Home card
 * (the cards are the API's tasks), and the row's drawer holds its deadline and its questions. So is an account on
 * the bank waitlist: nothing failed, and the row says where it stands.
 */
const isActivityWord = (
    word: StatusWord | null,
    entry: FeatureReportEntry
): word is 'getting_ready' | 'under_review' | 'not_approved' | 'action_needed' | 'waitlist' =>
    isWaitOrRefusal(word) ||
    word === 'waitlist' ||
    (word === 'action_needed' && entry.informationRequest?.state === 'open')

/**
 * The Activity rows after onboarding: each local transfer, USD, EUR and the card that waits or was
 * refused, and an account whose provider's request for more information the user can answer. Before the ID check nothing has a state of its own, so there are no rows. The other bank
 * currencies stay in the Accounts drawer: the approval starts their review together with USD and
 * EUR, and four rows would say one thing.
 *
 * `held` is the status of each account the user holds, by currency. An account's word is its drawer's
 * (`accountWord`), so a row's tap always opens a drawer that shows the row's state.
 */
export function activityStatusRows(input: {
    report: FeatureReport
    identityVerified: boolean
    held?: Partial<Record<string, DepositAccountStatus>>
}): ActivityStatusRow[] {
    if (!input.identityVerified) return []
    const accounts = [...TRANSFER_CURRENCIES, ...MAIN_BANK_CURRENCIES].flatMap((currency): ActivityStatusRow[] => {
        const transfer = isTransfer(currency)
        const entry = accountEntry(input.report, transfer ? 'local' : 'bank', currency)
        const word = accountWord(input.held?.[currency], entry)
        return isActivityWord(word, entry)
            ? [{ kind: 'account', account: { currency, transfer }, word, ...sinceOf(entry) }]
            : []
    })
    const cardWord = offeredStatusWord(input.report.card)
    return isWaitOrRefusal(cardWord)
        ? [...accounts, { kind: 'card', word: cardWord, ...sinceOf(input.report.card) }]
        : accounts
}

/** Whether any bank account or local transfer works. */
export function anyAccountWorks(report: FeatureReport): boolean {
    return [...TRANSFER_CURRENCIES, ...BANK_CURRENCIES].some(
        (currency) => wordOf(report, currency)?.word === 'available'
    )
}

/** The account the after-onboarding card asks a step for, and whether the step is the proof of address. */
export interface AccountStep {
    account: HomeAccount
    addressStep: boolean
}

/**
 * The card after onboarding (spec 6.2 rule 2): the first account that needs a step, only while no
 * account works and the ID check is done. With an account that works, the request stays on its row
 * in the Accounts drawer.
 */
export function accountStepCard(input: { report: FeatureReport; identityVerified: boolean }): AccountStep | null {
    const { report, identityVerified } = input
    if (!identityVerified || anyAccountWorks(report)) return null
    for (const currency of [...TRANSFER_CURRENCIES, ...BANK_CURRENCIES]) {
        const account = wordOf(report, currency)
        // the card opens a document task; the postal correction has its own card (`postalStepCard`)
        if (account?.word !== 'action_needed' || account.postalStep) continue
        const entry = accountEntry(report, account.transfer ? 'local' : 'bank', currency)
        return {
            account: { currency, transfer: account.transfer },
            addressStep: entry.action === RESIDENCE_ADDRESS_ACTION_KEY,
        }
    }
    return null
}

/**
 * The postal code card (both Home stages): the first bank account Bridge refused over the postal code of
 * the verified address, once the ID check is done. The user corrects it in the app, so Home offers it
 * whatever else it shows: before the first payment above the checklist, whose Add money row is done
 * once money arrives; after it in the verification card's place.
 */
export function postalStepCard(input: { report: FeatureReport; identityVerified: boolean }): HomeAccount | null {
    if (!input.identityVerified) return null
    const account = BANK_CURRENCIES.map((currency) => wordOf(input.report, currency)).find((hit) => hit?.postalStep)
    return account ? { currency: account.currency, transfer: false } : null
}

/** The task kinds of a bank account's own step; a dated request keeps its own card. */
const ACCOUNT_TASK_KINDS: ReadonlySet<NextAction['kind']> = new Set(['accept-tos', 'bridge-hosted'])

/**
 * Home's large task cards after onboarding (spec 6.2 rule 2). A bank account's step (its document
 * request, its terms, the hosted check) shows only while no account works. A dated document request
 * and the card's own request show as before.
 */
export function homeDueTasks(tasks: readonly NextAction[], report: FeatureReport): NextAction[] {
    if (!anyAccountWorks(report)) return [...tasks]
    return tasks.filter(
        (task) => !(isBridgeDocumentTask(task) || (ACCOUNT_TASK_KINDS.has(task.kind) && !task.effectiveDate))
    )
}

/** The identity card after onboarding (spec 6.2 rule 2): the selfie retake and the final refusal keep theirs. */
export type IdentityCard = 'selfie_retake' | 'documents_refused'

export function identityCard(input: {
    identity: IdentityVerification | undefined
    isTerminalFailure: boolean
    isRegionRestricted: boolean
}): IdentityCard | null {
    if (asksForSelfie(input.identity, input.isTerminalFailure)) return 'selfie_retake'
    return input.isTerminalFailure && !input.isRegionRestricted ? 'documents_refused' : null
}
