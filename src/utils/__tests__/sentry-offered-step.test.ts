/**
 * The fetch wrapper sends one offered-step warning for a 4xx on a step the API offered, and
 * nothing else for it; 5xx and requests without `offeredStep` keep the generic report (TASK-25675).
 */
import * as Sentry from '@/utils/sentry-lazy'
import { fetchWithSentry, resetNonOkReportThrottle, type FetchWithSentryOptions } from '../sentry.utils'

const mockScope = { setLevel: jest.fn(), setFingerprint: jest.fn(), setTag: jest.fn() }
jest.mock('@/utils/sentry-lazy', () => ({
    captureMessage: jest.fn(),
    captureException: jest.fn(),
    addBreadcrumb: jest.fn(),
    withScope: (cb: (scope: unknown) => void) => cb(mockScope),
}))
jest.mock('../connectivity', () => ({
    getConnectivityGeneration: () => 0,
    hasRecentFailure: () => false,
    reportNetworkError: jest.fn(),
}))

const answer = (status: number, body: unknown) => {
    const res = {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => null },
        json: async () => body,
        text: async () => JSON.stringify(body),
        clone: () => res,
    }
    return res
}

const resubmit: FetchWithSentryOptions = { method: 'POST', offeredStep: { step: 'resubmit', family: 'BRIDGE' } }

async function send(url: string, options: FetchWithSentryOptions, status: number, body: unknown) {
    global.fetch = jest.fn().mockResolvedValue(answer(status, body)) as unknown as typeof fetch
    await fetchWithSentry(url, options)
}

const messages = () => jest.mocked(Sentry.captureMessage).mock.calls.map(([message]) => message)

beforeEach(() => {
    jest.clearAllMocks()
    resetNonOkReportThrottle()
})

describe('fetchWithSentry with offeredStep', () => {
    it('sends one offered-step warning for a 404, and no generic report', async () => {
        await send('https://api.test/users/identity/resubmit', resubmit, 404, { error: 'No provider rejection found' })
        expect(messages()).toEqual([
            'Offered step refused: POST /users/identity/resubmit 404 no_provider_rejection_found',
        ])
        expect(mockScope.setFingerprint).toHaveBeenCalledWith([
            'offered-step-refused',
            'POST /users/identity/resubmit',
            '404',
            'no_provider_rejection_found',
        ])
        expect(mockScope.setTag).toHaveBeenCalledWith('offered_step', 'resubmit')
    })

    it('sends one warning for a 409 the generic rule would also have reported', async () => {
        await send(
            'https://api.test/users/identity/restart',
            { method: 'POST', offeredStep: { step: 'identity_restart', family: 'none' } },
            409,
            {
                error: 'replacement_policy_changed',
            }
        )
        expect(messages()).toEqual([
            'Offered step refused: POST /users/identity/restart 409 replacement_policy_changed',
        ])
    })

    const startAction: FetchWithSentryOptions = {
        method: 'POST',
        offeredStep: { step: 'start_action', family: 'supplement', follows: ['fallback', 'entry', 'RESTART_IDENTITY'] },
    }

    it('sends nothing for a next step the caller follows', async () => {
        await send('https://api.test/users/kyc/start-action', startAction, 409, {
            error: 'supplement_not_required',
            fallback: 'contact-support',
        })
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('sends one warning for a code-only 409 the caller cannot follow', async () => {
        await send('https://api.test/users/kyc/start-action', startAction, 409, { error: 'supplement_not_required' })
        expect(messages()).toEqual(['Offered step refused: POST /users/kyc/start-action 409 supplement_not_required'])
    })

    it('keeps the generic report for a 5xx', async () => {
        await send('https://api.test/users/identity/resubmit', resubmit, 500, { error: 'Failed' })
        expect(messages()).toEqual(['POST to https://api.test/users/identity/resubmit failed with status 500'])
    })

    it('leaves a 401 to the generic rules, which skip it on /users', async () => {
        await send('https://api.test/users/identity/resubmit', resubmit, 401, { error: 'Unauthorized' })
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('names the route template, not the id in the path', async () => {
        await send(
            'https://api.test/users/kyc/attempts/cm3x9abcdefghijklmnop/token',
            { method: 'POST', offeredStep: { step: 'document_attempt', family: 'workflow' } },
            409,
            { code: 'attempt_closed' }
        )
        expect(messages()).toEqual([
            'Offered step refused: POST /users/kyc/attempts/:attemptId/token 409 attempt_closed',
        ])
    })

    it('reports a refused read once per window', async () => {
        const tos: FetchWithSentryOptions = { method: 'GET', offeredStep: { step: 'bridge_tos', family: 'bridge' } }
        await send('https://api.test/users/bridge-tos-link', tos, 409, { code: 'tos_unavailable' })
        await send('https://api.test/users/bridge-tos-link', tos, 409, { code: 'tos_unavailable' })
        expect(messages()).toEqual(['Offered step refused: GET /users/bridge-tos-link 409 tos_unavailable'])
    })

    it('reports even when the caller reports its own failures', async () => {
        await send(
            'https://api.test/rain/verification/resume',
            {
                method: 'POST',
                callerReportsFailures: true,
                redactTelemetry: true,
                offeredStep: { step: 'card_verification', family: 'rain' },
            },
            403,
            { code: 'not_open' }
        )
        expect(messages()).toEqual(['Offered step refused: POST /rain/verification/resume 403 not_open'])
    })
})

describe('fetchWithSentry without offeredStep', () => {
    it('keeps the generic report for a /users 409', async () => {
        await send('https://api.test/users/identity/restart', { method: 'POST' }, 409, {
            error: 'replacement_policy_changed',
        })
        expect(messages()).toEqual(['POST to https://api.test/users/identity/restart failed with status 409'])
    })
})
