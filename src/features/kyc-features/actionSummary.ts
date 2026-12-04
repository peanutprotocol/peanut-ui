import { BRIDGE_HOSTED_SELFIE_PURPOSE, RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import type { FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'
import { MAIN_BANK_CURRENCIES, OTHER_BANK_CURRENCIES } from './accountsGroup'
import {
    accountEntry,
    entryAction,
    isBankPostalCodeStep,
    offeredStatusWord,
    statusWord,
    type StatusWord,
} from './report'

/**
 * One-line summary keys under `verification.actionSummary.*` describing what the user needs to do
 * for an `action_needed` account row (Add money rows, Accounts drawer, bank hub).
 *
 * Read exclusively from the API's `FeatureReportEntry` + `NextAction` values — never invents states.
 */
export const ACTION_SUMMARY_KEYS = [
    'answerQuestions',
    'correctPostalCode',
    'acceptTerms',
    'addEmail',
    'addHomeAddress',
    'addProofOfAddress',
    'addTaxId',
    'addSourceOfFunds',
    'addDeclaration',
    'addBirthDetails',
    'addDetails',
    'idExpired',
    'retakeIdPhoto',
    'takeSelfie',
    'verifyDifferentId',
    'verifyAgain',
    'providerCheck',
    'finishVerification',
    'oneMoreStep',
] as const

export type ActionSummaryKey = (typeof ACTION_SUMMARY_KEYS)[number]

const TOS_REASONS: ReadonlySet<string> = new Set(['bridge_tos_required', 'bridge_tos_v2_required'])
const HOME_ADDRESS_REASONS: ReadonlySet<string> = new Set(['residence_unresolved', 'address_of_residence'])
const PROOF_OF_ADDRESS_REASONS: ReadonlySet<string> = new Set(['requirements_missing', 'proof_of_address'])
const TAX_ID_REASONS: ReadonlySet<string> = new Set([
    'tax_identification_number',
    'eea_tin_reupload',
    'tax_id_unresolved',
])
const SOURCE_OF_FUNDS_REASONS: ReadonlySet<string> = new Set(['source_of_funds', 'proof_of_source_of_funds'])
const DECLARATION_REASONS: ReadonlySet<string> = new Set(['pep_documentation', 'fep_documentation'])
const QUESTION_REASONS: ReadonlySet<string> = new Set(['questions_missing', 'bridge_answers_rejected'])
const EXTRA_DETAILS_REASONS: ReadonlySet<string> = new Set(['eea_uplift', 'eea_uplift_with_tin'])
const DIFFERENT_ID_REASONS: ReadonlySet<string> = new Set([
    'identity_document_insufficient',
    'document_country_unsupported',
    'country_not_supported',
])
const RESTART_ID_REASONS: ReadonlySet<string> = new Set([
    'id_verification_failed',
    'identity_verification_required',
    'identity_document_missing',
])
const LOCAL_VERIFY_REASONS: ReadonlySet<string> = new Set([
    'manteca_action_incomplete',
    'manteca_action_expired',
    'manteca_action_correction_required',
])

/**
 * Returns the one-line action summary key for an `action_needed` feature report entry, or `null`
 * when the entry does not ask the user for an action.
 */
export function actionSummaryKey(
    entry: FeatureReportEntry | undefined,
    nextActions: readonly NextAction[] = []
): ActionSummaryKey | null {
    if (!entry || statusWord(entry) !== 'action_needed') return null
    if (entry.informationRequest?.state === 'open') return 'answerQuestions'
    if (isBankPostalCodeStep(entry)) return 'correctPostalCode'

    const action = entryAction(entry, nextActions)
    const reason = entry.reason ?? action?.levelKey

    if (action?.kind === 'accept-tos' || (reason && TOS_REASONS.has(reason))) return 'acceptTerms'
    if (action?.kind === 'provide-email' || reason === 'email_required') return 'addEmail'
    if (entry.action === RESIDENCE_ADDRESS_ACTION_KEY || (reason && HOME_ADDRESS_REASONS.has(reason)))
        return 'addHomeAddress'
    if ((reason && PROOF_OF_ADDRESS_REASONS.has(reason)) || entry.action?.startsWith('supplement:'))
        return 'addProofOfAddress'
    if (reason && TAX_ID_REASONS.has(reason)) return 'addTaxId'
    if (reason && SOURCE_OF_FUNDS_REASONS.has(reason)) return 'addSourceOfFunds'
    if (reason && DECLARATION_REASONS.has(reason)) return 'addDeclaration'
    if (reason && QUESTION_REASONS.has(reason)) return 'answerQuestions'
    if (reason === 'birth_details') return 'addBirthDetails'
    if (reason && EXTRA_DETAILS_REASONS.has(reason)) return 'addDetails'
    if (reason === 'id_expired') return 'idExpired'
    if (reason === 'bridge_id_photo_replica') return 'retakeIdPhoto'
    if (reason && DIFFERENT_ID_REASONS.has(reason)) return 'verifyDifferentId'
    if (action?.kind === 'restart-identity' || (reason && RESTART_ID_REASONS.has(reason))) return 'verifyAgain'
    if (action?.kind === 'bridge-hosted') {
        if (action.purpose === BRIDGE_HOSTED_SELFIE_PURPOSE || action.requirementKey?.toLowerCase().includes('selfie'))
            return 'takeSelfie'
        return 'providerCheck'
    }
    if (reason && LOCAL_VERIFY_REASONS.has(reason)) return 'finishVerification'
    return 'oneMoreStep'
}

const BANK_CURRENCIES: readonly string[] = [...MAIN_BANK_CURRENCIES, ...OTHER_BANK_CURRENCIES]

/**
 * The first bank account in catalogue order whose state asks the user for a step (`action_needed`).
 * Used by the single Bank transfer row on Add money / Home Add drawer / `/verified` so the row's
 * one-line summary matches the step opened on tap.
 */
export function firstActionNeededBankEntry(
    report: FeatureReport | undefined,
    held: Readonly<Partial<Record<string, StatusWord>>> = {}
): { currency: string; entry: FeatureReportEntry } | null {
    if (!report) return null
    for (const currency of BANK_CURRENCIES) {
        const entry = accountEntry(report, 'bank', currency)
        const word = held[currency] ?? offeredStatusWord(entry)
        if (word === 'action_needed') return { currency, entry }
    }
    return null
}
