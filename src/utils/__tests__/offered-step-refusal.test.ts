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
            'Offered step refused: POST /users/identity/resubmit 404 unrecognised',
            'warning'
        )
        expect(scope.setLevel).toHaveBeenCalledWith('warning')
        expect(scope.setFingerprint).toHaveBeenCalledWith([
            'offered-step-refused',
            'POST /users/identity/resubmit',
            '404',
            'unrecognised',
        ])
        expect(scope.setTag).toHaveBeenCalledWith('offered_step', 'resubmit')
        expect(scope.setTag).toHaveBeenCalledWith('offered_step_family', 'BRIDGE')
        expect(scope.setTag).toHaveBeenCalledWith('offered_step_status', '404')
        expect(scope.setTag).toHaveBeenCalledWith('offered_step_code', 'unrecognised')
    })

    it.each([200, 204, 401, 429, 500, 503])('reports nothing for status %i', (status) => {
        reportOfferedStepRefused({ ...resubmit404, status })
        expect(mockCaptureMessage).not.toHaveBeenCalled()
    })

    const startAction = { ...resubmit404, step: 'start_action' as const, family: 'supplement' }
    const START_ACTION_FOLLOWS = ['fallback', 'entry', 'RESTART_IDENTITY']

    it.each([
        ['a supplement fallback', ['fallback'], { error: 'supplement_not_required', fallback: 'contact-support' }],
        ['a restart redirect', ['RESTART_IDENTITY'], { code: 'RESTART_IDENTITY', requiredAction: 'RESTART_IDENTITY' }],
        ['a re-verification entry', ['entry'], { code: 'feature_reverification_required', entry: { feature: 'card' } }],
        ['nothing owed', ['fallback'], { error: 'Nothing left to verify', reason: 'nothing_owed', fallback: 'wait' }],
        ['a moved Pix', ['PIX_PROVIDER_MOVED'], { error: 'provider_moved', code: 'PIX_PROVIDER_MOVED' }],
        ['a frozen document', ['replacement_choice_frozen'], { code: 'replacement_choice_frozen', document: {} }],
        [
            'identity first, for activation',
            ['questions_missing', 'identity_not_approved'],
            { error: 'identity_not_approved' },
        ],
    ])('reports nothing for a next step the caller follows: %s', (_label, follows, body) => {
        reportOfferedStepRefused({ ...startAction, status: 409, follows, body })
        expect(mockCaptureMessage).not.toHaveBeenCalled()
    })

    it.each([
        ['supplement_not_required with no fallback', { error: 'supplement_not_required' }, 'supplement_not_required'],
        ['supplement_changed', { error: 'supplement_changed' }, 'supplement_changed'],
        ['identity_not_approved', { error: 'identity_not_approved' }, 'identity_not_approved'],
    ])('reports a code-only answer start-action cannot follow: %s', (_label, body, code) => {
        reportOfferedStepRefused({ ...startAction, status: 409, follows: START_ACTION_FOLLOWS, body })
        expect(mockCaptureMessage).toHaveBeenCalledWith(
            `Offered step refused: POST /users/identity/resubmit 409 ${code}`,
            'warning'
        )
    })

    it('reports a terms step the resubmit caller does not follow', () => {
        reportOfferedStepRefused({
            ...resubmit404,
            status: 409,
            follows: ['RESTART_IDENTITY'],
            body: { error: 'Bridge terms of service must be accepted first', requiredAction: 'BRIDGE_TOS' },
        })
        expect(mockCaptureMessage).toHaveBeenCalledTimes(1)
    })
})

describe('refusalCodeOf', () => {
    it.each<[unknown, string]>([
        [{ code: 'attempt_limit', error: 'Self-heal attempt limit reached' }, 'attempt_limit'],
        [{ error: 'identity_not_approved' }, 'identity_not_approved'],
        [{ error: 'Bridge terms of service must be accepted first', requiredAction: 'BRIDGE_TOS' }, 'BRIDGE_TOS'],
        [{ error: 'Nothing left to verify', reason: 'nothing_owed' }, 'nothing_owed'],
        [{ error: 'Action not allowed for this user' }, 'unrecognised'],
        [{ error: 'Account belongs to Maria Lopez' }, 'unrecognised'],
        [{ error: 'Unknown key for user someone@example.com' }, 'unrecognised'],
        [{ error: 'Order 123456 not found' }, 'unrecognised'],
        [{ code: 'f46b7a8a-6164-417f-bcf1-4dcc47087719', error: 'x' }, 'x'],
        [{}, 'none'],
        ['not an object', 'none'],
    ])('%p → %s', (body, expected) => expect(refusalCodeOf(body)).toBe(expected))
})

describe('namesNextStep', () => {
    it('is false for a plain refusal or with nothing followed', () => {
        expect(namesNextStep({ error: 'No provider rejection found' }, ['fallback'])).toBe(false)
        expect(namesNextStep({ error: 'supplement_not_required', fallback: 'wait' })).toBe(false)
        expect(namesNextStep(null, ['fallback'])).toBe(false)
    })
})
