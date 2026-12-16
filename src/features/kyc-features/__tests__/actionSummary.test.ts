import type { FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'
import { actionSummaryKey, firstActionNeededBankEntry } from '../actionSummary'

const ON: FeatureReportEntry = { state: 'on' }
const READY: FeatureReportEntry = { state: 'ready' }
const IN_REVIEW: FeatureReportEntry = { state: 'setting_up', inReview: true }

describe('actionSummaryKey', () => {
    it('returns null for non-action states and verify-gated entries', () => {
        expect(actionSummaryKey(undefined)).toBeNull()
        expect(actionSummaryKey(ON)).toBeNull()
        expect(actionSummaryKey(READY)).toBeNull()
        expect(actionSummaryKey(IN_REVIEW)).toBeNull()
        expect(actionSummaryKey({ state: 'refused', reason: 'provider_rejected' })).toBeNull()
        expect(actionSummaryKey({ state: 'action_required', action: 'verify' })).toBeNull()
        expect(actionSummaryKey({ state: 'action_required', action: 'x', offered: false })).toBeNull()
    })

    it('maps open information requests first', () => {
        expect(
            actionSummaryKey({
                state: 'setting_up',
                inReview: true,
                informationRequest: {
                    id: 'req-1',
                    provider: 'bridge',
                    state: 'open',
                    deadline: '2026-12-20T00:00:00.000Z',
                    onExpiry: 'pause_account',
                    itemCount: 1,
                },
            })
        ).toBe('answerQuestions')
    })

    it('maps Bridge postal code refusals to postal correction', () => {
        expect(
            actionSummaryKey({
                state: 'refused',
                reason: 'invalid_bank_postal_code',
                provider: 'bridge',
            })
        ).toBe('correctPostalCode')
    })

    it.each([
        [
            'accept-tos action',
            { state: 'action_required', action: 'bridge-tos' } as FeatureReportEntry,
            [{ key: 'bridge-tos', kind: 'accept-tos', purpose: 'bridge' }] as NextAction[],
            'acceptTerms',
        ],
        ['bridge_tos_required reason', { state: 'action_required', reason: 'bridge_tos_required' }, [], 'acceptTerms'],
        [
            'bridge_tos_v2_required reason',
            { state: 'action_required', reason: 'bridge_tos_v2_required' },
            [],
            'acceptTerms',
        ],
        [
            'provide-email action',
            { state: 'action_required', action: 'email' },
            [{ key: 'email', kind: 'provide-email', purpose: 'missing_email' }],
            'addEmail',
        ],
        ['email_required reason', { state: 'action_required', reason: 'email_required' }, [], 'addEmail'],
        [
            'residence address action',
            { state: 'action_required', action: 'sumsub:address_of_residence' },
            [],
            'addHomeAddress',
        ],
        [
            'residence_unresolved reason',
            { state: 'action_required', reason: 'residence_unresolved' },
            [],
            'addHomeAddress',
        ],
        [
            'requirements_missing reason',
            { state: 'action_required', reason: 'requirements_missing' },
            [],
            'addProofOfAddress',
        ],
        ['supplement action', { state: 'action_required', action: 'supplement:bridge' }, [], 'addProofOfAddress'],
        [
            'tax_identification_number',
            { state: 'action_required', reason: 'tax_identification_number' },
            [],
            'addTaxId',
        ],
        ['tax_id_unresolved', { state: 'action_required', reason: 'tax_id_unresolved' }, [], 'addTaxId'],
        ['source_of_funds', { state: 'action_required', reason: 'source_of_funds' }, [], 'addSourceOfFunds'],
        ['pep_documentation', { state: 'action_required', reason: 'pep_documentation' }, [], 'addDeclaration'],
        ['questions_missing', { state: 'action_required', reason: 'questions_missing' }, [], 'answerQuestions'],
        ['birth_details', { state: 'action_required', reason: 'birth_details' }, [], 'addBirthDetails'],
        ['eea_uplift', { state: 'action_required', reason: 'eea_uplift' }, [], 'addDetails'],
        ['id_expired', { state: 'action_required', reason: 'id_expired' }, [], 'idExpired'],
        [
            'bridge_id_photo_replica',
            { state: 'action_required', reason: 'bridge_id_photo_replica' },
            [],
            'retakeIdPhoto',
        ],
        [
            'bridge_id_type_unsupported',
            { state: 'action_required', reason: 'bridge_id_type_unsupported' },
            [],
            'verifyDifferentId',
        ],
        [
            'identity_document_insufficient',
            { state: 'action_required', reason: 'identity_document_insufficient' },
            [],
            'verifyDifferentId',
        ],
        [
            'restart-identity action',
            { state: 'action_required', action: 'restart' },
            [{ key: 'restart', kind: 'restart-identity', purpose: 'id_verification_failed' }],
            'verifyAgain',
        ],
        [
            'bridge-hosted selfie requirement',
            { state: 'action_required', action: 'bridge-hosted' },
            [
                {
                    key: 'bridge-hosted',
                    kind: 'bridge-hosted',
                    purpose: 'bridge-additional-verification',
                    requirementKey: 'selfie',
                },
            ],
            'takeSelfie',
        ],
        [
            'bridge-hosted selfie purpose',
            { state: 'action_required', action: 'bridge-hosted' },
            [{ key: 'bridge-hosted', kind: 'bridge-hosted', purpose: 'bridge-hosted-selfie' }],
            'takeSelfie',
        ],
        [
            'bridge-hosted action',
            { state: 'action_required', action: 'bridge-hosted:usd' },
            [{ key: 'bridge-hosted:usd', kind: 'bridge-hosted', purpose: 'bridge' }],
            'providerCheck',
        ],
        [
            'levelKey fallback without reason',
            { state: 'action_required', action: 'sumsub:proof_of_address' },
            [{ key: 'sumsub:proof_of_address', kind: 'sumsub', purpose: 'bridge', levelKey: 'proof_of_address' }],
            'addProofOfAddress',
        ],
        [
            'levelKey fallback when reason is unfamiliar',
            { state: 'action_required', reason: 'future_provider_reason', action: 'sumsub:proof_of_address' },
            [{ key: 'sumsub:proof_of_address', kind: 'sumsub', purpose: 'bridge', levelKey: 'proof_of_address' }],
            'addProofOfAddress',
        ],
        [
            'manteca_action_incomplete',
            { state: 'action_required', reason: 'manteca_action_incomplete' },
            [],
            'finishVerification',
        ],
        [
            'generic requirements_missing does not override specific levelKey (tax_identification_number)',
            { state: 'action_required', reason: 'requirements_missing', action: 'sumsub:tin' },
            [{ key: 'sumsub:tin', kind: 'sumsub', purpose: 'bridge', levelKey: 'tax_identification_number' }],
            'addTaxId',
        ],
        [
            'generic requirements_missing does not override specific levelKey (source_of_funds)',
            { state: 'action_required', reason: 'requirements_missing', action: 'sumsub:sof' },
            [{ key: 'sumsub:sof', kind: 'sumsub', purpose: 'bridge', levelKey: 'source_of_funds' }],
            'addSourceOfFunds',
        ],
        [
            'generic requirements_missing does not override specific levelKey (pep_documentation)',
            { state: 'action_required', reason: 'requirements_missing', action: 'sumsub:pep' },
            [{ key: 'sumsub:pep', kind: 'sumsub', purpose: 'bridge', levelKey: 'pep_documentation' }],
            'addDeclaration',
        ],
        [
            'specific supplement:tax_identification_number action beats generic requirements_missing',
            {
                state: 'action_required',
                reason: 'requirements_missing',
                action: 'supplement:tax_identification_number',
            },
            [],
            'addTaxId',
        ],
        [
            'sumsub:proof_of_address action key without nextActions',
            { state: 'action_required', action: 'sumsub:proof_of_address' },
            [],
            'addProofOfAddress',
        ],
        [
            'accept-tos action key prefix without nextActions',
            { state: 'action_required', action: 'accept-tos-sepa' },
            [],
            'acceptTerms',
        ],
        [
            'unknown action_required shows no summary line',
            { state: 'action_required', reason: 'future_api_reason' },
            [],
            null,
        ],
    ] as [string, FeatureReportEntry, NextAction[], string | null][])(
        'maps %s to %s',
        (_label, entry, nextActions, expected) => {
            expect(actionSummaryKey(entry, nextActions)).toBe(expected)
        }
    )
})

describe('firstActionNeededBankEntry', () => {
    const makeReport = (accounts: Record<string, FeatureReportEntry>): FeatureReport => ({
        qr: ON,
        card: READY,
        local: { ...READY, accounts: {} },
        bank: { ...READY, accounts: { USD: READY, EUR: READY, GBP: READY, MXN: READY, ...accounts } },
    })

    it('returns the first bank account in catalogue order that needs an action', () => {
        const eurEntry: FeatureReportEntry = { state: 'action_required', reason: 'bridge_tos_v2_required' }
        const mxnEntry: FeatureReportEntry = { state: 'action_required', reason: 'requirements_missing' }
        const result = firstActionNeededBankEntry(makeReport({ USD: IN_REVIEW, EUR: eurEntry, MXN: mxnEntry }))
        expect(result).toEqual({ currency: 'EUR', entry: eurEntry })
    })

    it('respects held account overrides', () => {
        const usdEntry: FeatureReportEntry = { state: 'action_required', reason: 'bridge_tos_required' }
        const eurEntry: FeatureReportEntry = { state: 'action_required', reason: 'requirements_missing' }
        const result = firstActionNeededBankEntry(makeReport({ USD: usdEntry, EUR: eurEntry }), { USD: 'available' })
        expect(result).toEqual({ currency: 'EUR', entry: eurEntry })
    })

    it('returns null when no bank account needs action', () => {
        expect(firstActionNeededBankEntry(makeReport({ USD: IN_REVIEW, EUR: IN_REVIEW }))).toBeNull()
        expect(firstActionNeededBankEntry(undefined)).toBeNull()
    })
})
