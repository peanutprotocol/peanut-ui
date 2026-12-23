import { BRIDGE_HOSTED_SELFIE_PURPOSE, RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import type { FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'
import { isNonUnifiedBridgeAction } from '@/utils/capability-gate'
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
] as const

export type ActionSummaryKey = (typeof ACTION_SUMMARY_KEYS)[number]

const TOS_REASONS: ReadonlySet<string> = new Set(['bridge_tos_required', 'bridge_tos_v2_required'])
const HOME_ADDRESS_REASONS: ReadonlySet<string> = new Set(['residence_unresolved', 'address_of_residence'])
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
    'bridge_id_type_unsupported',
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

function classifySpecificCode(code: string | undefined): ActionSummaryKey | null {
    if (!code) return null
    if (TOS_REASONS.has(code)) return 'acceptTerms'
    if (code === 'email_required') return 'addEmail'
    if (HOME_ADDRESS_REASONS.has(code)) return 'addHomeAddress'
    if (code === 'proof_of_address') return 'addProofOfAddress'
    if (TAX_ID_REASONS.has(code)) return 'addTaxId'
    if (SOURCE_OF_FUNDS_REASONS.has(code)) return 'addSourceOfFunds'
    if (DECLARATION_REASONS.has(code)) return 'addDeclaration'
    if (QUESTION_REASONS.has(code)) return 'answerQuestions'
    if (code === 'birth_details') return 'addBirthDetails'
    if (EXTRA_DETAILS_REASONS.has(code)) return 'addDetails'
    if (code === 'id_expired') return 'idExpired'
    if (code === 'bridge_id_photo_replica') return 'retakeIdPhoto'
    if (DIFFERENT_ID_REASONS.has(code)) return 'verifyDifferentId'
    if (RESTART_ID_REASONS.has(code)) return 'verifyAgain'
    if (LOCAL_VERIFY_REASONS.has(code)) return 'finishVerification'
    return null
}

/**
 * Returns the one-line action summary key for an `action_needed` feature report entry, or `null`
 * when the entry does not ask the user for an action.
 */
export function actionSummaryKey(
    entry: FeatureReportEntry | undefined,
    nextActions: readonly NextAction[] = []
): ActionSummaryKey | null {
    if (!entry || statusWord(entry) !== 'action_needed') return null
    if (isBankPostalCodeStep(entry)) return 'correctPostalCode'

    const action = entryAction(entry, nextActions)
    const explicitNonUnified = entry.state === 'action_required' && isNonUnifiedBridgeAction(action ?? entry.action)
    if (!explicitNonUnified && entry.informationRequest?.state === 'open') return 'answerQuestions'

    if (action?.kind === 'accept-tos' || entry.action?.startsWith('accept-tos')) return 'acceptTerms'
    if (action?.kind === 'provide-email' || entry.action === 'provide-email') return 'addEmail'
    if (entry.action === RESIDENCE_ADDRESS_ACTION_KEY) return 'addHomeAddress'

    // Check specific action identifiers (levelKey, sumsub/supplement suffix) before generic entry.reason
    // so a generic reason such as `requirements_missing` never overrides a specific step like Tax ID.
    const sumsubKey = entry.action?.startsWith('sumsub:') ? entry.action.slice('sumsub:'.length) : undefined
    const supplementKey = entry.action?.startsWith('supplement:') ? entry.action.slice('supplement:'.length) : undefined
    const specific =
        classifySpecificCode(action?.levelKey) ??
        classifySpecificCode(sumsubKey) ??
        classifySpecificCode(supplementKey) ??
        classifySpecificCode(entry.reason)
    if (specific) return specific

    if (action?.kind === 'restart-identity' || entry.action === 'restart-identity') return 'verifyAgain'
    if (action?.kind === 'bridge-hosted') {
        if (action.purpose === BRIDGE_HOSTED_SELFIE_PURPOSE || action.requirementKey?.toLowerCase().includes('selfie'))
            return 'takeSelfie'
        return 'providerCheck'
    }
    if (entry.reason === 'requirements_missing' || entry.action?.startsWith('supplement:')) return 'addProofOfAddress'
    return null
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
