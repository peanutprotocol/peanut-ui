/**
 * Wire-level tests for how a backend refusal becomes a client-side result.
 *
 * These assert against the RESPONSE BODY, not against a mocked return value of
 * `initiateSumsubKyc`. That distinction is the point: the two failure modes
 * below both live in the translation from body to result, so a test that mocks
 * the action away cannot see either of them.
 *
 * The backend's `error` field is overloaded — a machine code on these routes,
 * human prose on older ones — while `userMessage` is always prose. Getting
 * that wrong either shows a raw code to the user or silently loses the
 * terminal classification and restores a futile retry.
 */

import {
    initiateSumsubKyc,
    initiateSelfHealResubmission,
    startKycAction,
    isTerminalActionCode,
    restartIdentityVerification,
    startHostedVerification,
    refreshKycState,
    refreshVerificationSession,
    getVerificationSession,
} from '@/app/actions/sumsub'
import { serverFetch } from '@/utils/api-fetch'

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))

const mockFetch = serverFetch as jest.MockedFunction<typeof serverFetch>

const respondWith = (status: number, body: unknown, retryAfter?: string) => {
    mockFetch.mockResolvedValue({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (key: string) => (key.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null) },
        json: async () => body,
    } as unknown as Response)
}

beforeEach(() => mockFetch.mockReset())

describe('initiateSumsubKyc — Smart Paperwork Verification users', () => {
    it('asks the API to refuse today\u2019s start to a user on the new flow', async () => {
        respondWith(200, { token: 't', applicantId: 'a', status: 'NOT_STARTED' })
        await initiateSumsubKyc({ regionIntent: 'EU' })
        expect(mockFetch).toHaveBeenCalledWith(
            '/users/identity',
            expect.objectContaining({ headers: expect.objectContaining({ 'x-kyc-client': '4' }) })
        )
    })

    it('reads the refusal as its own code, so the app can send the user to /verify', async () => {
        respondWith(409, { error: 'paperwork_verification_required', code: 'paperwork_verification_required' })
        const result = await initiateSumsubKyc({ regionIntent: 'EU' })
        expect(result.code).toBe('paperwork_verification_required')
        expect(result.data).toBeUndefined()
    })

    it('preserves DEPOSIT_REQUIRED on 428 so callers route to /verify', async () => {
        respondWith(428, {
            code: 'DEPOSIT_REQUIRED',
            message: 'Add $10 before verifying your identity.',
        })
        const result = await initiateSumsubKyc({ regionIntent: 'EU' })
        expect(result.code).toBe('DEPOSIT_REQUIRED')
        expect(result.error).toBe('Add $10 before verifying your identity.')
        expect(result.data).toBeUndefined()
    })
})

describe('explicit QR identity request', () => {
    it('posts only the QR feature and accepts the pool approval without an SDK token', async () => {
        const approval = { token: null, applicantId: 'applicant-1', status: 'APPROVED' }
        respondWith(200, approval)
        await expect(initiateSumsubKyc({ feature: 'qr' })).resolves.toMatchObject({ data: approval })
        const [path, request] = mockFetch.mock.calls[0]
        expect(path).toBe('/users/identity')
        expect(request?.method).toBe('POST')
        expect(JSON.parse(String(request?.body))).toEqual({ feature: 'qr' })
    })

    it.each([
        [409, 'feature_not_open', undefined],
        [503, 'feature_setup_unavailable', '2'],
    ] as const)('preserves the QR refusal contract for %s %s', async (status, code, retryAfter) => {
        const copy = 'QR payments are unavailable for this account.'
        respondWith(status, { code, userMessage: copy, message: copy, error: copy }, retryAfter)
        const result = await initiateSumsubKyc({ feature: 'qr' })
        expect(result).toMatchObject({ code, error: copy })
        expect(result.retryAfter).toBe(retryAfter)
        expect(result.data).toBeUndefined()
    })
})

describe('initiateSumsubKyc — backend refusals', () => {
    it('classifies a permanent Manteca nationality refusal as terminal AND keeps its message', () => {
        return (async () => {
            respondWith(400, {
                error: 'manteca_us_nationality_restricted',
                userMessage: 'Payments from this country are not available for US citizens at this time.',
            })

            const result = await initiateSumsubKyc({ regionIntent: 'LATAM', crossRegion: true })

            expect(isTerminalActionCode(result.code)).toBe(true)
            expect(result.error).toMatch(/US citizens/i)
            // the machine code must never be the thing the user reads
            expect(result.error).not.toMatch(/manteca_us_nationality_restricted/)
        })()
    })

    it('never renders a bare machine code as prose when userMessage is absent', async () => {
        // The failure mode: `error` is truthy, so a naive `userMessage || error`
        // treats the code itself as the display string.
        respondWith(400, { error: 'target_country_required' })

        const result = await initiateSumsubKyc({ regionIntent: 'LATAM', crossRegion: true })

        expect(isTerminalActionCode(result.code)).toBe(true)
        expect(result.error).not.toBe('target_country_required')
        expect(result.error).toBeTruthy()
    })

    it('keeps prose from older routes that put it in `error`, and leaves it retriable', async () => {
        respondWith(503, { error: 'We could not verify your eligibility right now. Please try again shortly.' })

        const result = await initiateSumsubKyc({ regionIntent: 'LATAM', crossRegion: true })

        expect(result.error).toMatch(/try again shortly/i)
        // a transient failure must NOT be classified terminal
        expect(isTerminalActionCode(result.code)).toBe(false)
    })

    it('never shows a 4xx developer string; userMessage still wins', async () => {
        respondWith(404, { error: 'No provider rejection found' })
        const result = await initiateSelfHealResubmission('BRIDGE')
        expect(result.error).not.toMatch(/no provider rejection found/i)
        // TASK-24909: nothing to answer, so the copy offers no retry
        expect(result.code).toBe('resubmit_unavailable')

        respondWith(400, { error: 'No identity verification found', userMessage: 'Start the ID check first.' })
        expect((await initiateSelfHealResubmission('BRIDGE')).error).toBe('Start the ID check first.')
    })

    it('keeps the retry copy for a resubmit that failed on our side', async () => {
        respondWith(500, {})
        expect((await initiateSelfHealResubmission('BRIDGE')).code).toBe('resubmit_failed')
    })

    it('falls back to canned copy with a code when the backend says nothing', async () => {
        respondWith(500, {})

        const result = await initiateSumsubKyc({ regionIntent: 'EU', crossRegion: true })

        expect(result.code).toBe('initiate_failed')
        expect(isTerminalActionCode(result.code)).toBe(false)
    })

    it('passes a successful body straight through', async () => {
        respondWith(200, { token: 'tok', applicantId: 'app_1', status: 'PENDING' })

        const result = await initiateSumsubKyc({ regionIntent: 'EU' })

        expect(result.data?.token).toBe('tok')
        expect(result.error).toBeUndefined()
        expect(mockFetch).toHaveBeenCalledWith(
            '/users/identity',
            expect.objectContaining({
                headers: { 'x-residence-format': 'compact', 'x-kyc-client': '4' },
            })
        )
    })
})

describe('restartIdentityVerification — wire shape', () => {
    const okResponse = () =>
        ({
            ok: true,
            json: async () => ({ token: 'tok', levelName: 'general', applicantId: 'app-1' }),
        }) as unknown as Response

    it('passes the captured session guard to the restart transport', async () => {
        mockFetch.mockResolvedValue(okResponse())
        const beforeDispatch = jest.fn(() => true)
        await restartIdentityVerification(undefined, undefined, beforeDispatch)
        expect(mockFetch).toHaveBeenCalledWith('/users/identity/restart', expect.objectContaining({ beforeDispatch }))
    })

    it('posts the region intent as JSON so the backend mints the matching level', async () => {
        mockFetch.mockResolvedValue(okResponse())
        const result = await restartIdentityVerification('LATAM')
        expect(mockFetch).toHaveBeenCalledWith(
            '/users/identity/restart',
            expect.objectContaining({
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-residence-format': 'compact', 'x-kyc-client': '4' },
                body: JSON.stringify({ regionIntent: 'LATAM' }),
            })
        )
        expect(result.data?.token).toBe('tok')
    })

    it('sends an empty body without an intent, and drops one outside the known set', async () => {
        mockFetch.mockResolvedValue(okResponse())
        await restartIdentityVerification()
        expect(mockFetch).toHaveBeenLastCalledWith('/users/identity/restart', expect.objectContaining({ body: '{}' }))

        await restartIdentityVerification('BOGUS' as never)
        expect(mockFetch).toHaveBeenLastCalledWith('/users/identity/restart', expect.objectContaining({ body: '{}' }))
    })

    // The backend resolves the intent from the declared residence and can
    // overrule what we asked for, so the resolved value has to reach the caller.
    it('surfaces the intent the backend resolved, not the one we sent', async () => {
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ token: 'tok', levelName: 'general', applicantId: 'app-1', regionIntent: 'LATAM' }),
        } as unknown as Response)
        const result = await restartIdentityVerification()
        expect(result.data?.regionIntent).toBe('LATAM')
    })

    // The response is unvalidated JSON and the caller stores this in the ref
    // `refreshToken` replays to `initiateSumsubKyc` — so an unrecognised value
    // would not merely read as single-level, it would be sent BACK to the API on
    // the next refresh. Dropping it lets the caller keep the intent it had.
    it('drops an unrecognised resolved intent rather than storing it', async () => {
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ token: 'tok', levelName: 'general', applicantId: 'app-1', regionIntent: 'ATLANTIS' }),
        } as unknown as Response)
        const result = await restartIdentityVerification()
        expect(result.data?.regionIntent).toBeUndefined()
        expect(result.data?.token).toBe('tok')
    })

    it('a backend that predates the field yields no intent, not a crash', async () => {
        mockFetch.mockResolvedValue(okResponse())
        const result = await restartIdentityVerification()
        expect(result.data?.regionIntent).toBeUndefined()
        expect(result.data?.levelName).toBe('general')
    })

    it('a refusal is still surfaced as an error', async () => {
        mockFetch.mockResolvedValue({
            ok: false,
            status: 403,
            json: async () => ({ error: 'restart_failed', userMessage: 'Cannot restart right now' }),
        } as unknown as Response)
        const result = await restartIdentityVerification()
        expect(result.data).toBeUndefined()
        expect(result.error).toBeTruthy()
    })
})

describe('restart coded refusal recovery', () => {
    it.each([400, 409, 422])('preserves a coded %s without requiring a userMessage', async (status) => {
        respondWith(status, { code: 'replacement_choice_frozen' })
        const result = await restartIdentityVerification()
        expect(result).toMatchObject({ code: 'replacement_choice_frozen' })
        expect(result.data).toBeUndefined()
        expect(mockFetch).toHaveBeenCalledTimes(1)
    })

    it('preserves the document already frozen by the API for an explicit continuation', async () => {
        const document = { type: 'PASSPORT', issuingCountry: 'PT' }
        respondWith(409, {
            code: 'replacement_choice_frozen',
            userMessage: 'Continue with the document already selected.',
            document,
        })
        expect(await restartIdentityVerification()).toMatchObject({
            code: 'replacement_choice_frozen',
            error: 'Continue with the document already selected.',
            document,
        })
        expect(mockFetch).toHaveBeenCalledTimes(1)
    })
})

describe('restart cooldown details', () => {
    it('preserves the retry time on rate limits', async () => {
        respondWith(429, { error: 'Please wait', retryAt: '2026-09-08T18:57:00Z' })
        expect((await restartIdentityVerification()).cooldown).toEqual({ retryAt: '2026-09-08T18:57:00.000Z' })
    })
    it('does not mistake a state conflict for a cooldown', async () => {
        respondWith(409, { error: 'Verification changed, please retry' })
        expect((await restartIdentityVerification()).cooldown).toBeUndefined()
    })
    it('keeps rate limits dismissible when the retry time is invalid', async () => {
        respondWith(429, { error: 'Please wait', retryAt: 'invalid' })
        expect((await restartIdentityVerification()).cooldown).toEqual({ retryAt: undefined })
    })
})

it('uses Retry-After for infrastructure rate limits', async () => {
    mockFetch.mockResolvedValue({
        ok: false,
        status: 429,
        headers: new Headers({ 'Retry-After': 'Tue, 08 Sep 2026 18:57:00 GMT' }),
        json: async () => ({ error: 'Too many requests' }),
    } as Response)
    expect((await restartIdentityVerification()).cooldown?.retryAt).toBe('2026-09-08T18:57:00.000Z')
})

describe('startKycAction — durable session contract', () => {
    const session = {
        id: 'session-1',
        generation: 3,
        targetCountry: 'BR',
        externalActionId: 'manteca-user-attempt-3-BR',
        state: 'SUBMISSION_PENDING',
        reasonCode: null,
        isMultiLevel: false,
    }
    it.each(['REVIEW_PENDING', 'SUBMISSION_PENDING', 'PROVIDER_PENDING', 'READY', 'CORRECTION_REQUIRED', 'BLOCKED'])(
        'keeps a %s response without a token',
        async (state) => {
            respondWith(200, {
                levelName: 'manteca-kyc',
                externalActionId: session.externalActionId,
                session: { ...session, state },
            })
            const result = await startKycAction('manteca-kyc-action:BR')
            expect(result.error).toBeUndefined()
            expect(result.data?.session).toEqual({ ...session, state })
            expect(result.data?.token).toBeUndefined()
        }
    )
    it('keeps generation ownership when collection returns a token', async () => {
        respondWith(200, {
            sumsubAccessToken: 'token',
            levelName: 'manteca-kyc',
            session: { ...session, state: 'COLLECTING' },
        })
        expect(await startKycAction('manteca-kyc-action:BR')).toMatchObject({
            data: { token: 'token', session: { id: 'session-1', generation: 3 } },
        })
    })
    it('still rejects a success response with neither a token nor a session', async () => {
        respondWith(200, { levelName: 'manteca-kyc' })
        expect((await startKycAction('manteca-kyc-action:BR')).code).toBe('invalid_response')
    })
})

// api#1738: resubmit refuses a residence the bank rails are closed to with a
// 403 carrying `code` + `userMessage`. It is permanent, and never read as prose.
describe('residence refusals (code field)', () => {
    it.each(['residence_bank_restricted', 'uk_resident_blocked'])(
        '%s on resubmit is terminal and keeps the user message',
        async (code) => {
            respondWith(403, {
                error: 'Bank transfers are not available for your current or pending residence.',
                code,
                userMessage: 'Bank transfers are not available for your current or pending residence.',
            })

            const result = await initiateSelfHealResubmission('BRIDGE')

            expect(result.code).toBe(code)
            expect(isTerminalActionCode(result.code)).toBe(true)
            expect(result.error).toMatch(/not available for your current or pending residence/)
        }
    )
})

describe('startKycAction — an action Sumsub already reviewed', () => {
    it('reports it as completed instead of an invalid response', async () => {
        mockFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                levelName: 'provider-rfi-proof-of-address',
                externalActionId: 'supplement-1',
                status: 'completed',
            }),
        } as unknown as Response)
        expect(await startKycAction('supplement:bridge')).toEqual({
            data: { levelName: 'provider-rfi-proof-of-address', externalActionId: 'supplement-1', completed: true },
        })
    })

    it('still refuses a body with neither a token, a session nor a completed status', async () => {
        mockFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ levelName: 'provider-rfi-proof-of-address' }),
        } as unknown as Response)
        expect(await startKycAction('supplement:bridge')).toMatchObject({ code: 'invalid_response' })
    })
})

// A supplement the gate no longer asks for: the 409 names the step to take instead.
describe('startKycAction — a supplement that is no longer needed', () => {
    it.each([
        ['requirements_uncollectable', 'contact-support'],
        ['identity_document_insufficient', 'restart-identity'],
        ['requirements_unreadable', 'wait'],
    ])('surfaces %s with its fallback %s', async (reason, fallback) => {
        respondWith(409, { error: 'supplement_not_required', reason, fallback })
        const result = await startKycAction('supplement:bridge')
        expect(result).toMatchObject({ code: 'supplement_not_required', reason, fallback })
        expect(result.error).not.toMatch(/supplement_not_required/)
        expect(isTerminalActionCode(result.code)).toBe(false)
    })

    it('a refusal without a fallback still carries its code', async () => {
        respondWith(409, { error: 'supplement_not_required' })
        const result = await startKycAction('supplement:bridge')
        expect(result.code).toBe('supplement_not_required')
        expect(result.fallback).toBeUndefined()
    })

    it('drops a fallback this build cannot route', async () => {
        respondWith(409, { error: 'supplement_not_required', reason: 'x', fallback: 'teleport' })
        expect((await startKycAction('supplement:bridge')).fallback).toBeUndefined()
    })

    it('leaves every other refusal as it was', async () => {
        respondWith(409, { error: 'identity_not_approved', fallback: 'contact-support' })
        expect(await startKycAction('supplement:bridge')).toEqual({
            error: 'Failed to start verification',
            code: 'start_action_failed',
        })
    })
})

// The bodies POST /users/identity/resubmit and POST /users/kyc/start-action send when a provider asks for a new ID.
describe('a provider asking for a new ID names the identity restart', () => {
    const redirect = {
        code: 'RESTART_IDENTITY',
        requiredAction: 'RESTART_IDENTITY',
        nextAction: { kind: 'restart-identity', url: '/verify?step=id&restart=1' },
    }

    it.each(['id_expired', 'id_verification_failed'])(
        'resubmit for a %s Bridge ID becomes the restart fallback with its reason',
        async (reasonCode) => {
            respondWith(409, {
                error: 'Restart identity verification to replace your ID',
                ...redirect,
                reasonCode,
                userMessage: 'Your ID has expired. Add a valid one to keep your accounts working.',
            })
            const result = await initiateSelfHealResubmission('BRIDGE')
            expect(result).toMatchObject({ fallback: 'restart-identity', reason: reasonCode, code: 'restart_identity' })
            expect(result.data).toBeUndefined()
        }
    )

    it("resubmit for Rain's selfie and ID becomes the restart fallback", async () => {
        respondWith(409, {
            error: 'Restart identity verification to verify for the card',
            userMessage: 'Take a selfie and a photo of your ID.',
            ...redirect,
        })
        expect(await initiateSelfHealResubmission('RAIN')).toMatchObject({ fallback: 'restart-identity' })
    })

    it('the retired Rain action key at start-action becomes the restart fallback', async () => {
        respondWith(409, { error: 'Restart identity verification to verify for the card', ...redirect })
        const result = await startKycAction('sumsub:rain_identity_verification')
        expect(result).toMatchObject({ fallback: 'restart-identity', code: 'restart_identity' })
        expect(result.data).toBeUndefined()
    })

    it('an ID step with no upload level left is the restart too', async () => {
        respondWith(400, {
            error: 'This requirement needs identity verification',
            requiredAction: 'RESTART_IDENTITY',
        })
        expect((await initiateSelfHealResubmission('MANTECA')).fallback).toBe('restart-identity')
    })

    it('a Rain selfie and ID already received stays an ordinary refusal', async () => {
        respondWith(409, {
            error: 'Identity documents already received',
            userMessage: 'We already received your selfie and ID.',
        })
        const result = await initiateSelfHealResubmission('RAIN')
        expect(result.fallback).toBeUndefined()
        expect(result.error).toBe('We already received your selfie and ID.')
    })
})

describe('workflow feature-selection conflict', () => {
    it.each(['code', 'error'])('preserves a 409 selection code from %s beside readable prose', async (field) => {
        respondWith(409, { [field]: 'feature_selection_required', userMessage: 'Choose the features to set up.' })
        await expect(initiateSumsubKyc({ regionIntent: 'NA', crossRegion: true })).resolves.toEqual({
            code: 'feature_selection_required',
            error: 'Choose the features to set up.',
        })
    })
})

describe('KYC client version on every request', () => {
    it.each([
        ['restart', () => restartIdentityVerification()],
        ['resubmit', () => initiateSelfHealResubmission('BRIDGE')],
        ['hosted action', () => startHostedVerification()],
        ['Sumsub action', () => startKycAction('supplement:bridge')],
        ['state refresh', () => refreshKycState()],
        ['session token', () => refreshVerificationSession({ id: 'session-1', generation: 1 })],
        ['session read', () => getVerificationSession('session-1')],
    ])('%s identifies this app as client v2', async (_name, call) => {
        respondWith(200, { token: 'token', applicantId: 'app', targetCountry: 'PT' })
        await call()
        expect(mockFetch).toHaveBeenCalledTimes(1)
        expect(mockFetch.mock.calls[0][1]?.headers).toMatchObject({ 'x-kyc-client': '4' })
    })
})

it.each(['local', 'bank'])('preserves the server-selected %s feature on a 409', async (feature) => {
    respondWith(409, { code: 'feature_selection_required', feature })
    expect(await initiateSumsubKyc()).toMatchObject({ code: 'feature_selection_required', feature })
})

it.each([undefined, 'card', {}, 2])('does not trust an unknown selection feature %p', async (feature) => {
    respondWith(409, { code: 'feature_selection_required', feature })
    expect(await initiateSumsubKyc()).not.toHaveProperty('feature')
})

describe('R17 start-action supplement_changed wire response', () => {
    it.each([undefined, 'The requested supplement has changed.'])(
        'retains the 409 code with userMessage=%s',
        async (userMessage) => {
            respondWith(409, { error: 'supplement_changed', userMessage })
            const result = await startKycAction('supplement:bridge')
            expect(result.code).toBe('supplement_changed')
            expect(result.error).toBe(userMessage ?? 'Failed to start verification')
            expect(result.data).toBeUndefined()
        }
    )
    it('does not classify a server failure as a completed supplement', async () => {
        respondWith(503, { error: 'supplement_changed', userMessage: 'Try later' })
        expect((await startKycAction('supplement:bridge')).code).not.toBe('supplement_changed')
    })
})

// TASK-24947 M5: a Manteca session for Brazil, refused because the user's Pix moved to another provider
describe('a Manteca Brazil session refused with PIX_PROVIDER_MOVED keeps its code', () => {
    const MOVED = {
        error: 'provider_moved',
        code: 'PIX_PROVIDER_MOVED',
        userMessage: 'Pix now runs through another partner.',
    }

    it('on the identity start, so the app can send the user to the Pix flow', async () => {
        respondWith(409, MOVED)
        const result = await initiateSumsubKyc({ regionIntent: 'LATAM', targetCountry: 'BR' })
        expect(result).toMatchObject({ code: 'PIX_PROVIDER_MOVED', error: MOVED.userMessage })
    })

    it('on start-action', async () => {
        respondWith(409, MOVED)
        const result = await startKycAction('sumsub:manteca_br')
        expect(result).toMatchObject({ code: 'PIX_PROVIDER_MOVED', error: MOVED.userMessage })
    })
})

describe('startHostedVerification — Bridge owes nothing (TASK-25642)', () => {
    it('reads the 409 wait answer as nothing owed, not as a failed launch', async () => {
        respondWith(409, { error: 'Nothing left to verify', reason: 'nothing_owed', fallback: 'wait' })
        expect(await startHostedVerification()).toEqual({ nothingOwed: true })
    })

    it('keeps any other refusal an error', async () => {
        respondWith(409, { error: 'Something else' })
        expect(await startHostedVerification()).toEqual({ error: 'Something else' })
    })
})

describe('initiateSumsubKyc — indeterminate abort and decode outcomes', () => {
    it('rethrows signal.reason when the signal aborts during response.json()', async () => {
        const controller = new AbortController()
        const abortReason = new DOMException('Stage cancelled', 'AbortError')
        mockFetch.mockResolvedValue({
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => {
                controller.abort(abortReason)
                throw abortReason
            },
        } as unknown as Response)

        await expect(initiateSumsubKyc({ regionIntent: 'EU' }, 'user-1', controller.signal)).rejects.toBe(abortReason)
    })

    it('throws when a signal-bound 200 response has truncated JSON so the caller reconciles before retry', async () => {
        const controller = new AbortController()
        mockFetch.mockResolvedValue({
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => {
                throw new SyntaxError('Unexpected end of JSON input')
            },
        } as unknown as Response)

        await expect(initiateSumsubKyc({ regionIntent: 'EU' }, 'user-1', controller.signal)).rejects.toThrow(
            'Failed to initiate identity verification'
        )
    })

    it('throws when a signal-bound 200 response fails schema decoding', async () => {
        const controller = new AbortController()
        respondWith(200, { unexpected: true })

        await expect(initiateSumsubKyc({ regionIntent: 'EU' }, 'user-1', controller.signal)).rejects.toThrow(
            'Failed to initiate identity verification'
        )
    })

    it('keeps returning invalid_response when no signal is bound', async () => {
        mockFetch.mockResolvedValue({
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => {
                throw new SyntaxError('Unexpected end of JSON input')
            },
        } as unknown as Response)

        await expect(initiateSumsubKyc({ regionIntent: 'EU' })).resolves.toEqual({
            error: 'Failed to initiate identity verification',
            code: 'invalid_response',
        })
    })
})
