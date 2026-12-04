import { namesNextStep, refusalCodeOf, reportOfferedStepRefused } from '@/utils/offered-step-refusal'
import { captureMessage, withScope } from '@/utils/sentry-lazy'

const scope = { setLevel: jest.fn(), setFingerprint: jest.fn(), setTag: jest.fn() }

jest.mock('@/utils/sentry-lazy', () => ({
    captureMessage: jest.fn(),
    withScope: jest.fn((callback: (s: unknown) => void) => callback(scope)),
}))

const mockCaptureMessage = jest.mocked(captureMessage)
const mockWithScope = jest.mocked(withScope)

const resubmit404 = {
    step: 'resubmit' as const,
    family: 'BRIDGE',
    route: 'POST /users/identity/resubmit',
    status: 404,
    body: { error: 'No provider rejection found' },
}

describe('reportOfferedStepRefused', () => {
    beforeEach(() => jest.clearAllMocks())

    it('sends one fingerprinted warning for a 404 on an offered resubmit', () => {
        reportOfferedStepRefused(resubmit404)

        expect(mockWithScope).toHaveBeenCalledTimes(1)
        expect(mockCaptureMessage).toHaveBeenCalledTimes(1)
        expect(mockCaptureMessage).toHaveBeenCalledWith(
            'Offered step refused: POST /users/identity/resubmit 404 no_provider_rejection_found',
            'warning'
        )
        expect(scope.setLevel).toHaveBeenCalledWith('warning')
        expect(scope.setFingerprint).toHaveBeenCalledWith([
            'offered-step-refused',
            'POST /users/identity/resubmit',
            '404',
            'no_provider_rejection_found',
        ])
        expect(scope.setTag).toHaveBeenCalledWith('offered_step', 'resubmit')
        expect(scope.setTag).toHaveBeenCalledWith('offered_step_family', 'BRIDGE')
        expect(scope.setTag).toHaveBeenCalledWith('offered_step_status', '404')
        expect(scope.setTag).toHaveBeenCalledWith('offered_step_code', 'no_provider_rejection_found')
    })

    it.each([200, 204, 401, 429, 500, 503])('reports nothing for status %i', (status) => {
        reportOfferedStepRefused({ ...resubmit404, status })
        expect(mockCaptureMessage).not.toHaveBeenCalled()
    })

    it.each([
        ['a fallback', { error: 'supplement_not_required', fallback: 'contact-support' }],
        ['a restart redirect', { code: 'RESTART_IDENTITY', requiredAction: 'RESTART_IDENTITY' }],
        ['a terms step', { error: 'Bridge terms of service must be accepted first', requiredAction: 'BRIDGE_TOS' }],
        ['a re-verification entry', { code: 'feature_reverification_required', entry: { feature: 'card' } }],
        ['an activation action', { error: 'activation_required', nextAction: { key: 'sumsub:poa' } }],
        ['nothing owed', { error: 'Nothing left to verify', reason: 'nothing_owed' }],
        ['a moved Pix', { error: 'provider_moved', code: 'PIX_PROVIDER_MOVED' }],
        ['a frozen document', { code: 'replacement_choice_frozen', document: { type: 'PASSPORT' } }],
    ])('reports nothing for an answer that names the next step: %s', (_label, body) => {
        reportOfferedStepRefused({ ...resubmit404, status: 409, body })
        expect(mockCaptureMessage).not.toHaveBeenCalled()
    })
})

describe('refusalCodeOf', () => {
    it.each<[unknown, string]>([
        [{ code: 'attempt_limit', error: 'Self-heal attempt limit reached' }, 'attempt_limit'],
        [{ error: 'identity_not_approved' }, 'identity_not_approved'],
        [{ error: 'Action not allowed for this user' }, 'action_not_allowed_for_this_user'],
        [{ error: 'Unknown key for user someone@example.com' }, 'unrecognised'],
        [{ error: 'Order 123456 not found' }, 'unrecognised'],
        [{ code: 'f46b7a8a-6164-417f-bcf1-4dcc47087719', error: 'x' }, 'x'],
        [{}, 'none'],
        ['not an object', 'none'],
    ])('%p → %s', (body, expected) => expect(refusalCodeOf(body)).toBe(expected))
})

describe('namesNextStep', () => {
    it('is false for a plain refusal', () => {
        expect(namesNextStep({ error: 'No provider rejection found' })).toBe(false)
        expect(namesNextStep(null)).toBe(false)
    })
})
