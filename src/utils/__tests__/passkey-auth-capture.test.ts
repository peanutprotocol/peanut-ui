jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import {
    installPasskeyVerifyCapture,
    PasskeyAccountDeletedError,
    PasskeyOptionsFailedError,
    PasskeyRateLimitedError,
    PasskeyVerifyRejectedError,
    getLoginRetryError,
} from '../passkey-auth-capture'
import { stashCeremonyStepUpToken, stashCeremonyVerifyToken } from '@/utils/passkeyCeremony.utils'
import { isCapacitor } from '@/utils/capacitor'
import * as Sentry from '@/utils/sentry-lazy'

jest.mock('@/utils/capacitor', () => ({ isCapacitor: jest.fn(() => false) }))
jest.mock('@/utils/sentry-lazy', () => ({ withScope: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn() }))
let mockActiveCeremonyId = 7
jest.mock('@/utils/passkeyCeremony.utils', () => ({
    currentCeremonyId: () => mockActiveCeremonyId,
    stashCeremonyVerifyToken: jest.fn(),
    stashCeremonyStepUpToken: jest.fn(),
}))

const mockRecordSignupRegistration = jest.fn(async (_userId: string, _username: string) => {})
jest.mock('@/features/setup/signup-draft', () => ({
    recordSignupRegistration: (userId: string, username: string) => mockRecordSignupRegistration(userId, username),
}))

const mockIsCapacitor = isCapacitor as jest.Mock

// jsdom has no Response; the wrapper only touches ok/clone/json/text.
function jsonResponse(body: unknown, status = 200, retryAfter?: string): Response {
    const response = {
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers(retryAfter ? { 'Retry-After': retryAfter } : {}),
        json: async () => body,
        text: async () => JSON.stringify(body),
        clone: () => response,
    }
    return response as unknown as Response
}

const mockUnderlyingFetch = jest.fn()

describe('installPasskeyVerifyCapture', () => {
    const verifyBody = { verification: { verified: true }, token: 'jwt', stepUpToken: 'proof', stepUpExpiresIn: 300 }

    beforeAll(() => {
        window.fetch = mockUnderlyingFetch
        installPasskeyVerifyCapture()
    })

    beforeEach(() => {
        jest.clearAllMocks()
        mockActiveCeremonyId = 7
        mockIsCapacitor.mockReturnValue(false)
        mockUnderlyingFetch.mockResolvedValue(jsonResponse(verifyBody))
    })

    it.each(['options', 'verify'])(
        'classifies register/%s reserved username responses by code or legacy text',
        async (step) => {
            for (const body of [
                { error: 'This username is reserved', code: 'USERNAME_RESERVED' },
                { error: 'This username is reserved' },
                { error: 'A localized refusal', code: 'USERNAME_RESERVED' },
            ]) {
                mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse(body, 400))
                await expect(window.fetch(`/passkeys/register/${step}`, { method: 'POST' })).rejects.toMatchObject({
                    name: 'UsernameReserved',
                })
            }
        }
    )

    it.each(['options', 'verify'])('does not classify invalid register/%s HTTP 400 as reserved', async (step) => {
        for (const body of [{ error: 'Bad request' }, { error: 'Invalid username', code: 'USERNAME_INVALID' }]) {
            mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse(body, 400))
            const result = await window.fetch(`/passkeys/register/${step}`, { method: 'POST' }).catch((error) => error)
            expect(result.name).not.toBe('UsernameReserved')
        }
    })

    it.each(['options', 'verify'])(
        'keeps login/%s reserved-text HTTP 400 in the existing classification',
        async (step) => {
            const response = jsonResponse({ error: 'This username is reserved' }, 400)
            mockUnderlyingFetch.mockResolvedValueOnce(response)
            const pending = window.fetch(`/passkeys/login/${step}`, { method: 'POST' })
            if (step === 'verify') {
                await expect(pending).rejects.toMatchObject({ name: 'PasskeyVerifyRejectedError', status: 400 })
            } else {
                await expect(pending).rejects.toMatchObject({ name: 'PasskeyOptionsFailedError', status: 400 })
            }
        }
    )

    it('web: stashes both proofs even when the browser does not accept the response cookie', async () => {
        await window.fetch('/passkeys/login/verify', { method: 'POST' })
        expect(stashCeremonyStepUpToken).toHaveBeenCalledWith('proof', 300, 7)
        expect(stashCeremonyVerifyToken).toHaveBeenCalledWith('jwt', 7)
    })

    it('native: stashes both', async () => {
        mockIsCapacitor.mockReturnValue(true)
        await window.fetch('https://api.peanut.me/passkeys/login/verify', { method: 'POST' })
        expect(stashCeremonyVerifyToken).toHaveBeenCalledWith('jwt', 7)
        expect(stashCeremonyStepUpToken).toHaveBeenCalledWith('proof', 300, 7)
    })

    it('ignores non-passkey requests', async () => {
        await window.fetch('/users/me')
        expect(stashCeremonyStepUpToken).not.toHaveBeenCalled()
    })

    it.each([400, 401])(
        'surfaces a rejected login assertion before ZeroDev decodes the %i body as a success',
        async (status) => {
            mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ error: 'Rejected' }, status))

            await expect(window.fetch('/passkeys/login/verify', { method: 'POST' })).rejects.toMatchObject({
                name: 'PasskeyVerifyRejectedError',
                status,
            })
            expect(stashCeremonyVerifyToken).not.toHaveBeenCalled()
            expect(stashCeremonyStepUpToken).not.toHaveBeenCalled()
        }
    )

    it('surfaces a deleted account before ZeroDev decodes the 403 body as a success', async () => {
        mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ error: 'ACCOUNT_DELETED' }, 403))

        const pending = window.fetch('/passkeys/login/verify', { method: 'POST' })

        await expect(pending).rejects.toBeInstanceOf(PasskeyAccountDeletedError)
        await expect(pending).rejects.not.toBeInstanceOf(PasskeyVerifyRejectedError)
        await expect(pending).rejects.toMatchObject({ restore: null })
        expect(stashCeremonyVerifyToken).not.toHaveBeenCalled()
        expect(stashCeremonyStepUpToken).not.toHaveBeenCalled()
    })

    it('carries the restore offer of a restorable deleted account and keeps its token out of the breadcrumb', async () => {
        const restore = { token: 'restore-secret', deadline: '2027-01-15T10:00:00.000Z' }
        mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ error: 'ACCOUNT_DELETED', restore }, 403))

        await expect(window.fetch('/passkeys/login/verify', { method: 'POST' })).rejects.toMatchObject({
            name: 'PasskeyAccountDeletedError',
            restore,
        })
        const breadcrumb = jest.mocked(Sentry.addBreadcrumb).mock.calls.at(-1)?.[0]
        expect(JSON.stringify(breadcrumb)).not.toContain('restore-secret')
        expect(breadcrumb?.data?.body).toContain('"deadline":"2027-01-15T10:00:00.000Z"')
    })

    it.each([
        ['no token', { deadline: '2027-01-15T10:00:00.000Z' }],
        ['an empty token', { token: '', deadline: '2027-01-15T10:00:00.000Z' }],
        ['no deadline', { token: 'restore-secret' }],
        ['a deadline that is not a date', { token: 'restore-secret', deadline: 'soon' }],
        ['a string', 'restore-secret'],
    ])('reads a restore offer with %s as not restorable', async (_, restore) => {
        mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ error: 'ACCOUNT_DELETED', restore }, 403))

        await expect(window.fetch('/passkeys/login/verify', { method: 'POST' })).rejects.toMatchObject({
            name: 'PasskeyAccountDeletedError',
            restore: null,
        })
    })

    it('leaves any other 403 from /login/verify to the existing classification', async () => {
        const response = jsonResponse({ error: 'Forbidden' }, 403)
        mockUnderlyingFetch.mockResolvedValueOnce(response)

        await expect(window.fetch('/passkeys/login/verify', { method: 'POST' })).resolves.toBe(response)
    })

    it.each(['login', 'register'])(
        'surfaces a 500 from /passkeys/%s/options before ZeroDev reads a missing challenge',
        async (flow) => {
            mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ error: 'Internal Server Error' }, 500))

            const pending = window.fetch(`https://api.peanut.me/passkeys/${flow}/options`, { method: 'POST' })

            await expect(pending).rejects.toBeInstanceOf(PasskeyOptionsFailedError)
            await expect(pending).rejects.toMatchObject({ status: 500 })
        }
    )

    // login/verify 429 keeps its retry window (PasskeyVerifyRetryableError), tested below
    it.each(['/passkeys/login/options', '/passkeys/register/options', '/passkeys/register/verify'])(
        'surfaces a 429 from %s as rate limited, not a server or login failure (TASK-22431)',
        async (path) => {
            mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ error: 'An unexpected error occurred' }, 429))

            const pending = window.fetch(`https://api.peanut.me${path}`, { method: 'POST' })

            await expect(pending).rejects.toBeInstanceOf(PasskeyRateLimitedError)
            expect(stashCeremonyVerifyToken).not.toHaveBeenCalled()
        }
    )

    it('passes successful options responses through', async () => {
        const response = jsonResponse({ challenge: 'abc' })
        mockUnderlyingFetch.mockResolvedValueOnce(response)

        await expect(window.fetch('/passkeys/login/options', { method: 'POST' })).resolves.toBe(response)
    })

    it('turns the API refusal of a passkey layout into the typed signup error (TASK-24498)', async () => {
        mockUnderlyingFetch.mockResolvedValueOnce(
            jsonResponse({ error: 'Unsupported passkey', code: 'PASSKEY_PROVIDER_UNSUPPORTED' }, 400)
        )

        await expect(window.fetch('/passkeys/register/verify', { method: 'POST' })).rejects.toMatchObject({
            name: 'PasskeyProviderUnsupportedError',
            code: 'PASSKEY_PROVIDER_UNSUPPORTED',
        })
    })

    it('leaves any other register/verify 400 to the existing classification', async () => {
        const response = jsonResponse({ error: 'Invalid userId' }, 400)
        mockUnderlyingFetch.mockResolvedValueOnce(response)

        await expect(window.fetch('/passkeys/register/verify', { method: 'POST' })).resolves.toBe(response)
    })

    it.each([429, 500, 502, 503, 504])(
        'types verify HTTP %s as a retryable failure without retrying',
        async (status) => {
            mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ error: 'Login unavailable' }, status, '30'))
            await expect(window.fetch('/passkeys/login/verify', { method: 'POST' })).rejects.toMatchObject({
                status,
            })
            expect(mockUnderlyingFetch).toHaveBeenCalledTimes(1)
            expect(stashCeremonyVerifyToken).not.toHaveBeenCalled()
            expect(stashCeremonyStepUpToken).not.toHaveBeenCalled()
        }
    )

    it.each([
        '30',
        'Thu, 12 Nov 2026 14:00:30 GMT',
        'invalid',
        '-1',
        '99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999',
    ])('honours Retry-After with a bounded parser and no immediate replay: %s', async (header) => {
        const now = Date.parse('2026-11-12T14:00:00Z')
        const clock = jest.spyOn(Date, 'now').mockReturnValue(now)
        try {
            mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({}, 429, header))
            await expect(window.fetch('/passkeys/login/verify')).rejects.toMatchObject({
                name: 'PasskeyVerifyRetryableError',
                status: 429,
            })
            const retry = getLoginRetryError()
            const expectedDelay = header === '30' || header.includes('GMT') ? 30000 : 1000
            expect(retry?.retryAt).toBe(now + expectedDelay)
            expect(mockUnderlyingFetch).toHaveBeenCalledTimes(1)
            clock.mockReturnValue(now + expectedDelay)
            expect(getLoginRetryError()).toBeUndefined()
        } finally {
            clock.mockRestore()
        }
    })
})

it.each(['options', 'verify'])(
    'preserves register/%s username conflicts before the SDK can decode an error body',
    async (step) => {
        mockUnderlyingFetch.mockResolvedValueOnce(
            jsonResponse({ error: 'Username already exists', code: 'USERNAME_TAKEN' }, 409)
        )
        await expect(window.fetch(`/passkeys/register/${step}`, { method: 'POST' })).rejects.toMatchObject({
            name: 'UsernameTaken',
        })
    }
)

it.each([
    ['3600', 60_000],
    ['Thu, 12 Nov 2026 15:00:00 GMT', 60_000],
    ['5', 5_000],
    ['Thu, 12 Nov 2026 14:00:05 GMT', 5_000],
    ['0', 1_000],
    ['Thu, 12 Nov 2026 13:59:59 GMT', 1_000],
] as const)('bounds login verify Retry-After %s to %i ms', async (header, expectedDelay) => {
    jest.clearAllMocks()
    const now = Date.parse('2026-11-12T14:00:00Z')
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now)
    try {
        mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({}, 429, header))
        await expect(window.fetch('/passkeys/login/verify', { method: 'POST' })).rejects.toMatchObject({
            name: 'PasskeyVerifyRetryableError',
        })
        expect(getLoginRetryError()?.retryAt).toBe(now + expectedDelay)
        expect(mockUnderlyingFetch).toHaveBeenCalledTimes(1)
        clock.mockReturnValue(now + expectedDelay - 1)
        expect(getLoginRetryError()).toBeDefined()
        clock.mockReturnValue(now + expectedDelay)
        expect(getLoginRetryError()).toBeUndefined()
    } finally {
        clock.mockRestore()
    }
})

it('records only a verified registration receipt before releasing the response to the SDK', async () => {
    mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ verified: true, token: 'jwt' }))
    await window.fetch('/passkeys/register/verify', {
        method: 'POST',
        body: JSON.stringify({ userId: btoa('new-user'), username: 'kimchi.peanut.wallet' }),
    })
    expect(mockRecordSignupRegistration).toHaveBeenCalledWith('new-user', 'kimchi.peanut.wallet')
    mockRecordSignupRegistration.mockClear()
    mockUnderlyingFetch.mockResolvedValueOnce(jsonResponse({ verified: false }))
    await window.fetch('/passkeys/register/verify', {
        method: 'POST',
        body: JSON.stringify({ userId: btoa('other'), username: 'kimchi.peanut.wallet' }),
    })
    expect(mockRecordSignupRegistration).not.toHaveBeenCalled()
})

it('retains the receipt for a late verified registration without changing proof ceremony ownership', async () => {
    let resolve!: (response: Response) => void
    mockUnderlyingFetch.mockImplementationOnce(
        () =>
            new Promise((done) => {
                resolve = done
            })
    )
    mockActiveCeremonyId = 7
    const pending = window.fetch('/passkeys/register/verify', {
        method: 'POST',
        body: JSON.stringify({ userId: btoa('late-user'), username: 'kimchi.peanut.wallet' }),
    })
    mockActiveCeremonyId = 8
    resolve(jsonResponse({ verified: true, token: 'late-jwt' }))
    await pending
    expect(mockRecordSignupRegistration).toHaveBeenCalledWith('late-user', 'kimchi.peanut.wallet')
    expect(stashCeremonyVerifyToken).toHaveBeenCalledWith('late-jwt', 7)
})
