/**
 * Every call that starts a step the API offered declares it (TASK-25675). For each one: the
 * request it sends carries `offeredStep`; fed those options and the same answer, the real fetch
 * wrapper sends one offered-step warning for a 404 refusal and nothing for a 200.
 */
import {
    initiateSelfHealResubmission,
    initiateSumsubKyc,
    restartIdentityVerification,
    startHostedVerification,
    startKycAction,
    startResidenceChangeVerification,
} from '@/app/actions/sumsub'
import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import { startFeatureReverification } from '@/app/actions/kyc-reverification'
import { resumeKycDocumentAttempt } from '@/app/actions/kyc-workflow'
import {
    savePaperworkVerificationFeatures,
    skipProofOfAddress,
    startPaperworkVerificationIdentity,
} from '@/app/actions/kyc-paperwork-verification'
import { confirmBridgeTos, getBridgeTosLink } from '@/app/actions/users'
import { claimDepositAccount } from '@/services/deposit-accounts'
import { consentApi } from '@/services/consent'
import { rainApi } from '@/services/rain'
import type { OfferedStep } from '@/utils/offered-step-refusal'
import * as Sentry from '@/utils/sentry-lazy'
import { fetchWithSentry, resetNonOkReportThrottle, type FetchWithSentryOptions } from '@/utils/sentry.utils'

const mockFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({
    serverFetch: (...args: unknown[]) => mockFetch(...args),
    apiFetch: (...args: unknown[]) => mockFetch(...args),
}))
jest.mock('@/utils/auth-token', () => ({
    authReady: async () => undefined,
    getAuthToken: () => 'jwt',
    getClearEpoch: () => 0,
    tokenUserId: () => 'owner',
}))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false }))
jest.mock('@/utils/sentry-lazy', () => ({
    captureMessage: jest.fn(),
    captureException: jest.fn(),
    addBreadcrumb: jest.fn(),
    withScope: (cb: (scope: unknown) => void) =>
        cb({ setLevel: jest.fn(), setFingerprint: jest.fn(), setTag: jest.fn() }),
}))
jest.mock('@/utils/connectivity', () => ({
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

const REFUSAL = { error: 'Action not allowed for this user' }

const CALL_SITES: Array<[string, () => Promise<unknown>, string, OfferedStep, string]> = [
    [
        'startKycAction',
        () => startKycAction('sumsub:address_of_residence'),
        'POST /users/kyc/start-action',
        'start_action',
        'sumsub',
    ],
    [
        'startHostedVerification',
        () => startHostedVerification('bridge-hosted'),
        'POST /users/kyc/start-action',
        'hosted_verification',
        'bridge-hosted',
    ],
    [
        'initiateSelfHealResubmission',
        () => initiateSelfHealResubmission('MANTECA'),
        'POST /users/identity/resubmit',
        'resubmit',
        'MANTECA',
    ],
    [
        'restartIdentityVerification',
        () => restartIdentityVerification('LATAM'),
        'POST /users/identity/restart',
        'identity_restart',
        'LATAM',
    ],
    [
        'initiateSumsubKyc correction',
        () => initiateSumsubKyc({ regionIntent: 'LATAM', targetCountry: 'AR', correctSession: true }),
        'POST /users/identity',
        'identity_correction',
        'AR',
    ],
    [
        'initiateSumsubKyc QR unlock',
        () => initiateSumsubKyc({ feature: 'qr' }),
        'POST /users/identity',
        'qr_unlock',
        'qr',
    ],
    [
        'initiateSumsubKyc start',
        () => initiateSumsubKyc({ regionIntent: 'LATAM' }),
        'POST /users/identity',
        'identity_start',
        'LATAM',
    ],
    [
        'startResidenceChangeVerification',
        () => startResidenceChangeVerification('AR'),
        'POST /users/residence-change/start',
        'residence_change',
        'AR',
    ],
    [
        'activateKycFeature',
        () => activateKycFeature('pix'),
        'POST /users/kyc/features/:feature/activate',
        'feature_activation',
        'pix',
    ],
    [
        'startFeatureReverification',
        () => startFeatureReverification('card', 'request-key'),
        'POST /users/kyc/reverification',
        'feature_reverification',
        'card',
    ],
    [
        'resumeKycDocumentAttempt',
        () => resumeKycDocumentAttempt('attempt-1'),
        'POST /users/kyc/attempts/:attemptId/token',
        'document_attempt',
        'workflow',
    ],
    [
        'startPaperworkVerificationIdentity',
        () => startPaperworkVerificationIdentity('attempt-1'),
        'POST /users/kyc/attempts/:attemptId/token',
        'document_attempt',
        'paperwork',
    ],
    [
        'savePaperworkVerificationFeatures',
        () => savePaperworkVerificationFeatures({ qr: false, bank: true, local: false, card: false }),
        'PUT /users/kyc-intents',
        'feature_intent',
        'paperwork',
    ],
    ['skipProofOfAddress', () => skipProofOfAddress(), 'POST /users/kyc/proof-of-address/skip', 'poa_skip', 'bridge'],
    ['getBridgeTosLink', () => getBridgeTosLink(), 'GET /users/bridge-tos-link', 'bridge_tos', 'bridge'],
    ['confirmBridgeTos', () => confirmBridgeTos(), 'POST /users/bridge-tos-confirm', 'bridge_tos', 'bridge'],
    [
        'claimDepositAccount',
        () => claimDepositAccount('BANK_TRANSFER_US'),
        'POST /users/deposit-accounts',
        'deposit_account',
        'BANK_TRANSFER_US',
    ],
    [
        'consentApi.accept',
        () => consentApi.accept([{ slug: 'terms', version: '1' }]),
        'POST /users/consent/accept',
        'reconsent',
        'terms',
    ],
    [
        'rainApi.resumeVerification',
        () => rainApi.resumeVerification('owner', 'scope', 'generation', new AbortController().signal),
        'POST /rain/verification/resume',
        'card_verification',
        'rain',
    ],
    [
        'rainApi.applyForCard',
        () => rainApi.applyForCard({ termsAccepted: true }),
        'POST /rain/cards',
        'card_apply',
        'rain',
    ],
    [
        'rainApi.enrollFunding',
        () => rainApi.enrollFunding({} as never),
        'POST /rain/cards/funding/enroll',
        'card_funding',
        'rain',
    ],
    [
        'rainApi.submitFundingGrant',
        () => rainApi.submitFundingGrant({} as never),
        'POST /rain/cards/funding/grant',
        'card_funding',
        'rain',
    ],
]

/** Runs the call site against `status`, then replays its request through the real fetch wrapper. */
async function replay(run: () => Promise<unknown>, status: number, body: unknown) {
    mockFetch.mockReset()
    mockFetch.mockResolvedValue(answer(status, body))
    await run().catch(() => undefined)
    expect(mockFetch).toHaveBeenCalled()
    const [path, options] = mockFetch.mock.calls[0] as [string, FetchWithSentryOptions]
    jest.mocked(Sentry.captureMessage).mockClear()
    resetNonOkReportThrottle()
    global.fetch = jest.fn().mockResolvedValue(answer(status, body)) as unknown as typeof fetch
    const { beforeDispatch: _guard, ...wrapperOptions } = options
    await fetchWithSentry(`https://api.test${path}`, wrapperOptions)
    return options
}

describe.each(CALL_SITES)('%s', (_name, run, route, step, family) => {
    it('declares the offered step and sends nothing on success', async () => {
        const options = await replay(run, 200, {})
        expect(options.offeredStep).toMatchObject({ step, family })
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('sends one offered-step warning when the API refuses it', async () => {
        await replay(run, 404, REFUSAL)
        expect(jest.mocked(Sentry.captureMessage).mock.calls).toEqual([
            [`Offered step refused: ${route} 404 action_not_allowed_for_this_user`, 'warning'],
        ])
    })
})
