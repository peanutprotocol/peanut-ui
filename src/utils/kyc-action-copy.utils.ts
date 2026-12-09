import type { NextAction } from '@/types/capabilities'
import { EEA_UPLIFT_REQUIREMENT_KEYS } from '@/utils/eea-uplift.utils'

const QUESTIONNAIRE_LEVELS = new Set([
    'eea_uplift',
    'eea_uplift_with_tin',
    'source_of_funds',
    'tax_identification_number',
    'birth_details',
    'bridge_answers_rejected',
])

/**
 * The title of a step a provider asked for. The Manteca bank step is a short verification (questionnaire
 * and phone check), not a document, so every screen that shows it names it the same way.
 */
export function kycActionTitleKey(reasonCode?: string | null) {
    if (reasonCode === 'manteca_action_incomplete' || reasonCode === 'manteca_action_expired') {
        return 'initiate.titleBankSetup' as const
    }
    if (reasonCode === 'manteca_action_correction_required') return 'correction.title' as const
    return 'documentRequest.title' as const
}

export function kycActionCtaKey(action?: NextAction, reasonCode?: string | null) {
    if (reasonCode === 'manteca_action_incomplete' || reasonCode === 'manteca_action_expired') {
        return 'continueVerification' as const
    }
    if (reasonCode === 'manteca_action_correction_required') return 'correction.correct' as const
    if (action?.kind === 'questions') return 'initiate.ctaAnswerQuestion' as const
    if (reasonCode === 'eea_tin_reupload') return 'initiate.ctaUploadDocument' as const
    const levels = [action?.levelKey, action?.key.split(':').pop(), reasonCode]
    const requirements = [action?.requirementKey, ...(action?.requirementKeys ?? [])]
    return levels.some((level) => level && QUESTIONNAIRE_LEVELS.has(level)) ||
        requirements.some((key) => key && EEA_UPLIFT_REQUIREMENT_KEYS.has(key))
        ? ('initiate.ctaAnswerQuestions' as const)
        : ('initiate.ctaUploadDocument' as const)
}
