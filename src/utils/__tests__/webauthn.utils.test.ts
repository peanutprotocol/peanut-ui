jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import posthog from 'posthog-js'
import {
    isPasskeyBusyError,
    isCeremonyTimeoutError,
    isPasskeyCleanupPendingError,
    capturePasskeySignFailure,
    classifyPasskeyError,
    getPasskeyErrorSetupKey,
    normalizeNativePasskeyError,
    normalizePasskeyServerError,
    withIOSPasskeyLoginRecovery,
} from '../webauthn.utils'
import { isIOSNative } from '@/utils/capacitor'
import { PasskeyAccountDeletedError, PasskeyOptionsFailedError, PasskeyRateLimitedError } from '../passkey-auth-capture'

jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: jest.fn() },
}))

jest.mock('@sentry/nextjs', () => ({
    captureMessage: jest.fn(),
    addBreadcrumb: jest.fn(),
}))

jest.mock('@/utils/capacitor', () => ({
    isIOSNative: jest.fn(() => false),
}))

const mockIsIOSNative = isIOSNative as jest.Mock

describe('capturePasskeySignFailure', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    test('captures passkey_sign_failed for a WebAuthn DOMException name', () => {
        const webAuthnRefused = Object.assign(
            new Error('The request is not allowed by the user agent or the platform in the current context.'),
            { name: 'NotAllowedError' }
        )
        capturePasskeySignFailure(webAuthnRefused, 'send-user-op')
        expect(posthog.capture).toHaveBeenCalledWith('passkey_sign_failed', {
            error_name: 'NotAllowedError',
            context: 'send-user-op',
        })
    })

    test('counts a ceremony guard timeout as a signing failure', () => {
        const timeout = Object.assign(new Error('passkey ceremony did not settle within 60000ms'), {
            name: 'CeremonyTimeoutError',
        })
        capturePasskeySignFailure(timeout, 'sign-user-op')
        expect(posthog.capture).toHaveBeenCalledWith('passkey_sign_failed', {
            error_name: 'CeremonyTimeoutError',
            context: 'sign-user-op',
        })
    })

    test('ignores non-WebAuthn errors so signing catches can call it unconditionally', () => {
        // The signing catch blocks see every failure (insufficient funds,
        // bundler timeouts, …) — only WebAuthn ceremony errors may emit the
        // event, or the metric becomes generic failure noise.
        capturePasskeySignFailure(new Error('insufficient funds'), 'send-user-op')
        capturePasskeySignFailure('not even an Error', 'send-user-op')
        expect(posthog.capture).not.toHaveBeenCalled()
    })
})

describe('classifyPasskeyError', () => {
    test('maps exhausted iOS ASAuthorizationError 1004 to PASSKEY_INTERRUPTED, not a false no-passkey claim', () => {
        const err = new Error(
            'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1004.)'
        )
        expect(classifyPasskeyError(err).code).toBe('PASSKEY_INTERRUPTED')
    })

    test('maps iOS ASAuthorizationError 1001 (user canceled) to LOGIN_CANCELED', () => {
        const err = new Error(
            'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)'
        )
        expect(classifyPasskeyError(err).code).toBe('LOGIN_CANCELED')
    })

    test('leaves other ASAuthorizationError codes as LOGIN_ERROR', () => {
        const err = new Error(
            'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1002.)'
        )
        expect(classifyPasskeyError(err).code).toBe('LOGIN_ERROR')
    })

    test('still maps NotAllowedError DOMException name to LOGIN_CANCELED', () => {
        const err = Object.assign(new Error('not allowed'), { name: 'NotAllowedError' })
        expect(classifyPasskeyError(err).code).toBe('LOGIN_CANCELED')
    })

    test('maps WebKit "Load failed" fetch errors to NETWORK', () => {
        const err = Object.assign(new TypeError('Load failed'), { name: 'TypeError' })
        expect(classifyPasskeyError(err).code).toBe('NETWORK')
    })

    test('falls back to LOGIN_ERROR for unknown errors', () => {
        expect(classifyPasskeyError(new Error('mystery')).code).toBe('LOGIN_ERROR')
    })

    test('maps a browser request still pending from an earlier prompt to PASSKEY_INTERRUPTED', () => {
        const err = Object.assign(new Error('A request is already pending.'), { name: 'OperationError' })
        expect(classifyPasskeyError(err).code).toBe('PASSKEY_INTERRUPTED')
    })
})

describe('withIOSPasskeyLoginRecovery', () => {
    const authorizationFailed = () =>
        new Error(
            'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1004.)'
        )
    const verifyRejected = () =>
        Object.assign(new Error('Passkey verification was rejected'), { name: 'PasskeyVerifyRejectedError' })

    beforeEach(() => {
        mockIsIOSNative.mockReturnValue(true)
    })

    afterEach(() => {
        mockIsIOSNative.mockReturnValue(false)
        jest.useRealTimers()
    })

    test('recovers a cold-start 1004 and one rejected credential in a single bounded flow', async () => {
        jest.useFakeTimers()
        const operation = jest
            .fn<Promise<string>, []>()
            .mockRejectedValueOnce(authorizationFailed())
            .mockRejectedValueOnce(verifyRejected())
            .mockResolvedValueOnce('verified')

        const result = withIOSPasskeyLoginRecovery(operation)
        await jest.runAllTimersAsync()

        await expect(result).resolves.toBe('verified')
        expect(operation).toHaveBeenCalledTimes(3)
        expect(posthog.capture).toHaveBeenNthCalledWith(1, 'passkey_login_retry', {
            retry_reason: 'authorization_failed',
            retry_number: 1,
            native: true,
        })
        expect(posthog.capture).toHaveBeenNthCalledWith(2, 'passkey_login_retry', {
            retry_reason: 'verification_rejected',
            retry_number: 2,
            native: true,
        })
    })

    test('does not retry a real user cancellation', async () => {
        const operation = jest
            .fn<Promise<string>, []>()
            .mockRejectedValue(
                new Error(
                    'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)'
                )
            )

        await expect(withIOSPasskeyLoginRecovery(operation)).rejects.toThrow('error 1001')
        expect(operation).toHaveBeenCalledTimes(1)
    })

    test('never retries the same recovery reason twice', async () => {
        jest.useFakeTimers()
        const operation = jest.fn<Promise<string>, []>().mockRejectedValue(authorizationFailed())

        const result = withIOSPasskeyLoginRecovery(operation)
        const assertion = expect(result).rejects.toThrow('error 1004')
        await jest.runAllTimersAsync()

        await assertion
        expect(operation).toHaveBeenCalledTimes(2)
    })

    test('leaves web and Android behavior unchanged', async () => {
        mockIsIOSNative.mockReturnValue(false)
        const operation = jest.fn<Promise<string>, []>().mockRejectedValue(verifyRejected())

        await expect(withIOSPasskeyLoginRecovery(operation)).rejects.toMatchObject({
            name: 'PasskeyVerifyRejectedError',
        })
        expect(operation).toHaveBeenCalledTimes(1)
    })
})

describe('normalizePasskeyServerError', () => {
    // zerodev reads the passkey-server body with no status check, so a non-2xx
    // surfaces as one of these raw TypeErrors from inside the SDK. None of them
    // says anything about this device's passkey, so none may wipe the session.
    test.each([
        "undefined is not an object (evaluating 'e.replace')",
        'e.replace is not a function',
        "undefined is not an object (evaluating 't.replace')",
    ])('maps %s to a PasskeyServerError that classifies as NETWORK', (message) => {
        const raw = new TypeError(message)
        const normalized = normalizePasskeyServerError(raw)

        expect(normalized).toBeInstanceOf(Error)
        expect((normalized as Error).name).toBe('PasskeyServerError')
        expect((normalized as Error).cause).toBe(raw)
        expect(classifyPasskeyError(normalized).code).toBe('NETWORK')
    })

    // A rejected /login/verify is a real login failure (PEANUT-UI-R0V): it keeps
    // the LOGIN_ERROR path that clears stale auth state, just with a readable message.
    test.each([
        "undefined is not an object (evaluating 'loginVerifyResult.verification.verified')",
        "Cannot read properties of undefined (reading 'verified')",
    ])('maps %s to a plain "Login not verified" error that classifies as LOGIN_ERROR', (message) => {
        const normalized = normalizePasskeyServerError(new TypeError(message)) as Error
        expect(normalized.message).toBe('Login not verified')
        expect(classifyPasskeyError(normalized).code).toBe('LOGIN_ERROR')
    })

    test('leaves an unrelated TypeError alone so it still classifies as LOGIN_ERROR', () => {
        const raw = new TypeError('x is not a function')
        expect(normalizePasskeyServerError(raw)).toBe(raw)
        expect(classifyPasskeyError(raw).code).toBe('LOGIN_ERROR')
    })

    test('leaves non-TypeErrors alone even when the message mentions verification', () => {
        const raw = Object.assign(new Error('verification failed'), { name: 'NotAllowedError' })
        expect(normalizePasskeyServerError(raw)).toBe(raw)
        expect(normalizePasskeyServerError('not an error')).toBe('not an error')
    })

    test.each(['/passkeys/login/options', '/passkeys/register/options'])(
        'maps a failed %s to a PasskeyServerError that classifies as NETWORK',
        (path) => {
            const raw = new PasskeyOptionsFailedError(path, 500)
            const normalized = normalizePasskeyServerError(raw) as Error

            expect(normalized.name).toBe('PasskeyServerError')
            expect(normalized.cause).toBe(raw)
            expect(classifyPasskeyError(normalized).code).toBe('NETWORK')
            expect(classifyPasskeyError(raw).code).toBe('NETWORK')
        }
    )
})

describe('rate limited', () => {
    test('classifies as RATE_LIMITED with wait copy, not NETWORK (TASK-22431)', () => {
        const error = new PasskeyRateLimitedError('/passkeys/login/options')

        expect(normalizePasskeyServerError(error)).toBe(error)
        expect(classifyPasskeyError(error)).toEqual({
            code: 'RATE_LIMITED',
            message: 'Too many attempts. Wait a bit and try again.',
        })
        expect(
            getPasskeyErrorSetupKey(Object.assign(new Error(), { name: 'PasskeyError', code: 'RATE_LIMITED' }))
        ).toBe('passkey.rateLimited')
    })
})

describe('deleted account', () => {
    test('classifies as ACCOUNT_DELETED, not LOGIN_ERROR, and keeps its own copy', () => {
        const error = new PasskeyAccountDeletedError()

        expect(normalizePasskeyServerError(error)).toBe(error)
        expect(classifyPasskeyError(error)).toEqual({
            code: 'ACCOUNT_DELETED',
            message: 'This account was deleted. Sign up to create a new one.',
        })
        expect(
            getPasskeyErrorSetupKey(Object.assign(new Error(), { name: 'PasskeyError', code: 'ACCOUNT_DELETED' }))
        ).toBe('passkey.accountDeleted')
    })

    test('is never retried by the iOS login recovery', async () => {
        mockIsIOSNative.mockReturnValueOnce(true)
        const operation = jest.fn().mockRejectedValue(new PasskeyAccountDeletedError())

        await expect(withIOSPasskeyLoginRecovery(operation)).rejects.toBeInstanceOf(PasskeyAccountDeletedError)
        expect(operation).toHaveBeenCalledTimes(1)
    })
})

describe('getPasskeyErrorSetupKey', () => {
    const passkeyError = (code: string) =>
        Object.assign(new Error('curated english copy'), { name: 'PasskeyError', code })

    test('maps a known PasskeyError code to its translated setup.* catalog key', () => {
        expect(getPasskeyErrorSetupKey(passkeyError('LOGIN_CANCELED'))).toBe('passkey.notCompleted')
        expect(getPasskeyErrorSetupKey(passkeyError('CEREMONY_TIMEOUT'))).toBe('passkey.tookTooLong')
        expect(getPasskeyErrorSetupKey(passkeyError('PASSKEY_NOT_READY'))).toBe('passkey.notReady')
        expect(getPasskeyErrorSetupKey(passkeyError('PASSKEY_STATE'))).toBe('passkey.deviceState')
        expect(getPasskeyErrorSetupKey(passkeyError('PASSKEY_INTERRUPTED'))).toBe('passkey.interrupted')
        expect(getPasskeyErrorSetupKey(passkeyError('NETWORK'))).toBe('passkey.serverUnreachable')
        expect(getPasskeyErrorSetupKey(passkeyError('PASSKEY_ORIGIN'))).toBe('passkey.origin')
        expect(getPasskeyErrorSetupKey(passkeyError('LOGIN_ERROR'))).toBe('passkey.loginError')
    })

    test.each([
        [
            'Mac Chrome',
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36',
            'passkey.unsupportedDesktop',
        ],
        [
            'Android',
            'Mozilla/5.0 (Linux; Android 13; M2012K10C) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36',
            'passkey.unsupported',
        ],
        [
            'iPhone',
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1',
            'passkey.unsupportedIos',
        ],
    ])('gives %s its own unsupported-passkey guidance', (_platform, userAgent, key) => {
        const ua = jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent)
        try {
            expect(getPasskeyErrorSetupKey(passkeyError('PASSKEY_UNSUPPORTED'))).toBe(key)
        } finally {
            ua.mockRestore()
        }
    })

    test('returns undefined for non-PasskeyError failures and unknown codes', () => {
        expect(getPasskeyErrorSetupKey(new Error('boom'))).toBeUndefined()
        expect(getPasskeyErrorSetupKey(passkeyError('SOME_FUTURE_CODE'))).toBeUndefined()
        expect(getPasskeyErrorSetupKey(undefined)).toBeUndefined()
    })
})

describe('normalizeNativePasskeyError', () => {
    // @capgo/capacitor-passkey rejects with a bare CapacitorException: the
    // Android plugin flattens every non-DOM CreateCredentialException to
    // code "UnknownError", and the JS shim passes the Error through without
    // ever setting `name`. Callers switch on `err.name`, so without this the
    // whole native failure surface collapses into "unexpected error".
    const capacitorRejection = (message: string, code?: string, dataName?: string) =>
        Object.assign(new Error(message), { code, data: dataName ? { name: dataName } : undefined })

    test('maps an Android Credential Manager cancellation to NotAllowedError', () => {
        const err = normalizeNativePasskeyError(
            capacitorRejection('User cancelled the selector', 'UnknownError', 'UnknownError')
        )
        expect((err as Error).name).toBe('NotAllowedError')
        expect(classifyPasskeyError(err).code).toBe('LOGIN_CANCELED')
    })

    test('recovers a DOM name the plugin did preserve', () => {
        const err = normalizeNativePasskeyError(
            capacitorRejection('The device does not support passkeys.', 'NotSupportedError', 'NotSupportedError')
        )
        expect((err as Error).name).toBe('NotSupportedError')
        expect(classifyPasskeyError(err).code).toBe('PASSKEY_UNSUPPORTED')
    })

    test('distinguishes a credential inaccessible to this app from cancellation', () => {
        const err = normalizeNativePasskeyError(capacitorRejection('No matching passkey was found.', 'NotFoundError'))
        expect((err as Error).name).toBe('NotFoundError')
        expect(classifyPasskeyError(err).code).toBe('PASSKEY_NOT_FOUND')
    })

    test('leaves an unattributable native failure alone rather than guessing', () => {
        const err = normalizeNativePasskeyError(capacitorRejection('Passkey registration failed.', 'UnknownError'))
        expect((err as Error).name).toBe('Error')
        expect(classifyPasskeyError(err).code).toBe('LOGIN_ERROR')
    })

    test('never renames an error that already carries a real name', () => {
        const guardError = Object.assign(new Error('another passkey ceremony is already in progress'), {
            name: 'CeremonyConflictError',
        })
        expect((normalizeNativePasskeyError(guardError) as Error).name).toBe('CeremonyConflictError')
    })
})

describe('isPasskeyBusyError', () => {
    it('matches an open prompt across platforms, wrapped or not', () => {
        const ios = Object.assign(new Error('Another passkey request is already in progress'), {
            name: 'InvalidStateError',
        })
        expect(isPasskeyBusyError(ios)).toBe(true)
        expect(isPasskeyBusyError(new Error('A request is already pending.'))).toBe(true)
        expect(isPasskeyBusyError(new Error('sign failed', { cause: ios }))).toBe(true)
    })

    it('matches our own CeremonyConflictError by name, whatever its message says', () => {
        const conflict = Object.assign(new Error('ceremony busy'), { name: 'CeremonyConflictError' })
        expect(isPasskeyBusyError(conflict)).toBe(true)
        expect(isPasskeyBusyError(new Error('sign failed', { cause: conflict }))).toBe(true)
    })

    it('does not match other passkey failures', () => {
        expect(isPasskeyBusyError(new Error('The operation either timed out or was not allowed'))).toBe(false)
        expect(isPasskeyBusyError('already in progress')).toBe(false)
    })
})

describe('isCeremonyTimeoutError', () => {
    const timeout = Object.assign(new Error('Passkey flow has expired'), { name: 'CeremonyTimeoutError' })

    it('matches by name, one level of cause, or the guard text when a wrapper drops the name', () => {
        expect(isCeremonyTimeoutError(timeout)).toBe(true)
        expect(isCeremonyTimeoutError(new Error('sign failed', { cause: timeout }))).toBe(true)
        expect(isCeremonyTimeoutError(new Error('passkey ceremony did not settle within 180001ms'))).toBe(true)
    })

    it('does not match a dismissed prompt or a network timeout', () => {
        expect(isCeremonyTimeoutError(Object.assign(new Error('x'), { name: 'NotAllowedError' }))).toBe(false)
        expect(isCeremonyTimeoutError(new Error('Request timed out after 10000ms'))).toBe(false)
    })
})

describe('isPasskeyCleanupPendingError', () => {
    const cleanup = Object.assign(new Error('Passkey cleanup is unconfirmed; restart the app'), {
        name: 'PasskeyCleanupPendingError',
    })

    it('matches the controller and scope errors by name, wrapped or not', () => {
        const scope = Object.assign(new Error('A previous passkey flow is still pending'), {
            name: 'PasskeyCleanupPendingError',
        })
        expect(isPasskeyCleanupPendingError(cleanup)).toBe(true)
        expect(isPasskeyCleanupPendingError(scope)).toBe(true)
        expect(isPasskeyCleanupPendingError(new Error('sign failed', { cause: cleanup }))).toBe(true)
    })

    it('matches the controller message when a wrapper drops the name', () => {
        expect(isPasskeyCleanupPendingError(new Error('Passkey cleanup is unconfirmed; restart the app'))).toBe(true)
    })

    it('is distinct from a busy prompt the user can close and retry', () => {
        const conflict = Object.assign(new Error('A previous passkey flow is still pending'), {
            name: 'CeremonyConflictError',
        })
        expect(isPasskeyCleanupPendingError(conflict)).toBe(false)
        expect(isPasskeyBusyError(cleanup)).toBe(false)
    })
})
