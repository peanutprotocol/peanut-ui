/**
 * Wire-level tests for how a backend refusal becomes a client-side result.
 */
import {
    initiateSelfHealResubmission,
    startKycAction,
    isTerminalActionCode,
    restartIdentityVerification,
    startHostedVerification,
    refreshKycState,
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

describe('initiateSelfHealResubmission — error classification', () => {
    it('never shows a 4xx developer string; userMessage still wins', async () => {
        respondWith(404, { error: 'No provider rejection found' })
        const result = await initiateSelfHealResubmission('BRIDGE')
        expect(result.error).not.toMatch(/no provider rejection found/i)
        expect(result.code).toBe('resubmit_unavailable')

        respondWith(400, { error: 'No identity verification found', userMessage: 'Start the ID check first.' })
        expect((await initiateSelfHealResubmission('BRIDGE')).error).toBe('Start the ID check first.')
    })

    it('keeps the retry copy for a resubmit that failed on our side', async () => {
        respondWith(500, {})
        expect((await initiateSelfHealResubmission('BRIDGE')).code).toBe('resubmit_failed')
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

    it('surfaces the intent the backend resolved, not the one we sent', async () => {
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ token: 'tok', levelName: 'general', applicantId: 'app-1', regionIntent: 'LATAM' }),
        } as unknown as Response)
        const result = await restartIdentityVerification()
        expect(result.data?.regionIntent).toBe('LATAM')
    })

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

describe('startKycAction — token and completion responses', () => {
    it('returns the Sumsub access token and metadata', async () => {
        respondWith(200, {
            sumsubAccessToken: 'token',
            levelName: 'provider-rfi-proof-of-address',
            externalActionId: 'supplement-1',
        })
        expect(await startKycAction('supplement:bridge')).toEqual({
            data: {
                token: 'token',
                levelName: 'provider-rfi-proof-of-address',
                externalActionId: 'supplement-1',
            },
        })
    })

    it('reports completed status instead of an invalid response', async () => {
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

    it('refuses a body with neither a token nor a completed status', async () => {
        mockFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ levelName: 'provider-rfi-proof-of-address' }),
        } as unknown as Response)
        expect(await startKycAction('supplement:bridge')).toMatchObject({ code: 'invalid_response' })
    })
})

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

describe('KYC client version on every request', () => {
    it.each([
        ['restart', () => restartIdentityVerification()],
        ['resubmit', () => initiateSelfHealResubmission('BRIDGE')],
        ['hosted action', () => startHostedVerification()],
        ['Sumsub action', () => startKycAction('supplement:bridge')],
        ['state refresh', () => refreshKycState()],
    ])('%s identifies this app as client v3', async (_name, call) => {
        respondWith(200, { token: 'token', applicantId: 'app', targetCountry: 'PT' })
        await call()
        expect(mockFetch).toHaveBeenCalledTimes(1)
        expect(mockFetch.mock.calls[0][1]?.headers).toMatchObject({ 'x-kyc-client': '4' })
    })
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

describe('a Manteca Brazil session refused with PIX_PROVIDER_MOVED keeps its code', () => {
    it('on start-action', async () => {
        const MOVED = {
            error: 'provider_moved',
            code: 'PIX_PROVIDER_MOVED',
            userMessage: 'Pix now runs through another partner.',
        }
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

describe('startKycAction — tokenless Manteca action sessions', () => {
    const baseSession = {
        id: 'session-1',
        generation: 1,
        reasonCode: null,
        targetCountry: 'AR',
        externalActionId: 'manteca-u1-AR',
        isMultiLevel: false,
    }

    it('routes tokenless CORRECTION_REQUIRED and BLOCKED sessions to contact-support fallback', async () => {
        respondWith(200, { session: { ...baseSession, state: 'CORRECTION_REQUIRED' } })
        expect(await startKycAction('manteca-kyc-action:AR')).toMatchObject({
            fallback: 'contact-support',
            reason: 'manteca_action_correction_required',
        })

        respondWith(200, { session: { ...baseSession, state: 'BLOCKED' } })
        expect(await startKycAction('manteca-kyc-action:AR')).toMatchObject({
            fallback: 'contact-support',
            reason: 'manteca_action_expired',
        })
    })

    it('routes tokenless pending sessions to wait fallback and completed sessions to completed', async () => {
        respondWith(200, { session: { ...baseSession, state: 'REVIEW_PENDING' } })
        expect(await startKycAction('manteca-kyc-action:AR')).toMatchObject({
            code: 'verification_processing',
            fallback: 'wait',
        })

        respondWith(200, { session: { ...baseSession, state: 'COMPLETED' } })
        expect(await startKycAction('manteca-kyc-action:AR')).toEqual({
            data: { levelName: '', externalActionId: 'manteca-u1-AR', completed: true },
        })
    })
})
