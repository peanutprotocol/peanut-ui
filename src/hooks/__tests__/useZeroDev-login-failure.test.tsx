jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import React from 'react'
import posthog from 'posthog-js'
import { act, render, renderHook, waitFor } from '@testing-library/react'
import { useZeroDev } from '../useZeroDev'
import { clearAuthState } from '@/utils/auth.utils'
import { currentCeremonyId, stashCeremonyVerifyToken } from '@/utils/passkeyCeremony.utils'
import {
    PasskeyAccountDeletedError,
    PasskeyOptionsFailedError,
    PasskeyRateLimitedError,
    PasskeyVerifyRejectedError,
} from '@/utils/passkey-auth-capture'
import { getPasskeyErrorSetupKey } from '@/utils/webauthn.utils'
import * as passkeyCapture from '@/utils/passkey-auth-capture'
import { AccountType } from '@/interfaces/interfaces'

const mockSetIsLoggingIn = jest.fn()
const mockCaptureException = jest.fn()
const mockToWebAuthnKey = jest.fn()
const mockHydrateLoginSession = jest.fn()
const mockSetWebAuthnKey = jest.fn()
const mockUpdateUserPreferences = jest.fn()
const mockToPasskeyValidator = jest.fn()
const mockSetAuthToken = jest.fn()
const mockLogoutUser = jest.fn()
const mockGetClientForChain = jest.fn()
const mockEnsureClientForChain = jest.fn()
let mockUseRealProvider = false
let mockSavedKey: unknown
let mockAccounts: Array<{ type: AccountType }> = []
let mockUserLoaded = true

type PasskeyTestGlobals = typeof globalThis & {
    __passkeyTestIOSNative?: boolean
    __capgoPasskeyShimInstalled?: boolean
}
const passkeyTestGlobals = globalThis as PasskeyTestGlobals

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: mockUserLoaded ? { user: { userId: 'u1', username: 'alice' }, accounts: mockAccounts } : null,
        logoutUser: mockLogoutUser,
        fetchUser: jest.fn(),
        hydrateLoginSession: mockHydrateLoginSession,
    }),
}))
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () =>
        mockUseRealProvider
            ? jest.requireActual('@/context/kernelClient.context').useKernelClient()
            : {
                  setWebAuthnKey: mockSetWebAuthnKey,
                  getClientForChain: mockGetClientForChain,
                  ensureClientForChain: mockEnsureClientForChain,
              },
}))
jest.mock('@/context/loadingStates.context', () => {
    const React = jest.requireActual<typeof import('react')>('react')
    return { loadingStateContext: React.createContext({ setLoadingState: jest.fn() }) }
})
jest.mock('@/hooks/useZeroDevFlow', () => ({
    useZeroDevFlow: () => ({
        isKernelClientReady: true,
        isRegistering: false,
        isLoggingIn: false,
        isSendingUserOp: false,
        address: undefined,
    }),
    zeroDevFlowActions: {
        reset: jest.fn(),
        setIsKernelClientReady: jest.fn(),
        setIsRegistering: jest.fn(),
        setIsLoggingIn: (value: boolean) => mockSetIsLoggingIn(value),
        setIsSendingUserOp: jest.fn(),
        setAddress: jest.fn(),
    },
}))
jest.mock('@/utils/invite-stash', () => ({
    readInviteCode: () => '',
    readInviteType: () => 'DIRECT',
    clearInvite: jest.fn(),
}))
jest.mock('@/utils/general.utils', () => ({
    getFromCookie: () => null,
    removeFromCookie: jest.fn(),
    saveToCookie: jest.fn(),
    saveToLocalStorage: jest.fn(),
    updateUserPreferences: (...args: unknown[]) => mockUpdateUserPreferences(...args),
    getUserPreferences: () => ({ webAuthnKey: mockSavedKey }),
    isIntentionalLogout: () => false,
}))
jest.mock('@zerodev/passkey-validator', () => ({
    toWebAuthnKey: (...args: unknown[]) => mockToWebAuthnKey(...args),
    WebAuthnMode: { Register: 'Register', Login: 'Login' },
    PasskeyValidatorContractVersion: { V0_0_2: 'V0_0_2', V0_0_3_PATCHED: 'V0_0_3_PATCHED' },
    toPasskeyValidator: (...args: unknown[]) => mockToPasskeyValidator(...args),
}))
jest.mock('@/services/invites', () => ({ invitesApi: { acceptInvite: jest.fn() } }))
jest.mock('@/services/invite-acquisition', () => ({ settleAcceptedInviteAcquisition: jest.fn() }))
jest.mock('@/features/card/card-campaign-acquisition', () => ({ settleCardCampaignContinuation: jest.fn() }))
jest.mock('@/components/Invites/badge-campaign-context', () => ({ getPendingBadgeCampaigns: () => [] }))
jest.mock('@/services/badge-campaigns', () => ({
    claimAndSettlePendingBadgeCampaigns: jest.fn(),
    isConfirmedBadgeCampaignClaim: jest.fn(),
    isUnavailableBadgeCampaignClaim: jest.fn(),
}))
jest.mock('@/utils/auth.utils', () => ({ clearAuthState: jest.fn() }))
jest.mock('@/utils/auth-token', () => ({ setAuthToken: (...args: unknown[]) => mockSetAuthToken(...args) }))
jest.mock('@/utils/walletCredential.utils', () => ({
    ...jest.requireActual('@/utils/walletCredential.utils'),
    isStaleClientForUser: () => false,
}))
jest.mock('@sentry/nextjs', () => ({
    captureException: (...args: unknown[]) => mockCaptureException(...args),
    captureMessage: jest.fn(),
    addBreadcrumb: jest.fn(),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/utils/capacitor', () => ({
    isCapacitor: () =>
        (globalThis as typeof globalThis & { __passkeyTestIOSNative?: boolean }).__passkeyTestIOSNative === true,
    isAndroidNative: () => false,
    isIOSNative: () =>
        (globalThis as typeof globalThis & { __passkeyTestIOSNative?: boolean }).__passkeyTestIOSNative === true,
    getNativeRpId: () => 'localhost',
}))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))

beforeEach(() => {
    jest.clearAllMocks()
    mockAccounts = []
    mockUserLoaded = true
    passkeyTestGlobals.__passkeyTestIOSNative = false
    delete passkeyTestGlobals.__capgoPasskeyShimInstalled
})

afterEach(() => {
    passkeyTestGlobals.__passkeyTestIOSNative = false
    jest.useRealTimers()
    delete passkeyTestGlobals.__capgoPasskeyShimInstalled
})

it('completes login when PostHog capture throws', async () => {
    const key = { authenticatorId: 'verified-key' }
    mockToWebAuthnKey.mockResolvedValue(key)
    mockHydrateLoginSession.mockResolvedValue({ user: { userId: 'verified-user' } })
    const capture = jest.mocked(posthog.capture)
    capture.mockImplementation(() => {
        throw new Error('analytics unavailable')
    })
    try {
        const { result } = renderHook(() => useZeroDev())
        await act(async () => {
            await result.current.handleLogin()
        })
        expect(capture).toHaveBeenCalledWith(
            'webauthn_ceremony',
            expect.objectContaining({ outcome: 'ok', attempt_id: expect.any(String) })
        )
        expect(mockSetWebAuthnKey).toHaveBeenCalledWith(key)
        expect(mockUpdateUserPreferences).toHaveBeenCalledWith('verified-user', { webAuthnKey: key })
        expect(clearAuthState).not.toHaveBeenCalled()
    } finally {
        capture.mockReset()
    }
})

it('scopes the passkey sheet to the signed-in user unless told not to', async () => {
    mockToWebAuthnKey.mockResolvedValue({ authenticatorId: 'k' })
    mockHydrateLoginSession.mockResolvedValue({ user: { userId: 'u1' } })
    const { result } = renderHook(() => useZeroDev())
    await act(async () => {
        await result.current.handleLogin()
    })
    expect(mockToWebAuthnKey.mock.calls[0][0].passkeyServerHeaders).toEqual({ 'x-username': 'alice' })
    // the Email step's "Log in to that account": the email belongs to an older account, not the one loaded
    await act(async () => {
        await result.current.handleLogin({ scopeToUser: false })
    })
    expect(mockToWebAuthnKey.mock.calls[1][0].passkeyServerHeaders).toEqual({})
})

describe('useZeroDev handleLogin — passkey-server failures keep the session', () => {
    let errorSpy: jest.SpyInstance

    beforeEach(() => {
        errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => errorSpy.mockRestore())

    it('refuses another login during the verify retry window without opening a ceremony', async () => {
        const retry = jest
            .spyOn(passkeyCapture, 'getLoginRetryError')
            .mockReturnValue(new passkeyCapture.PasskeyVerifyRetryableError(429, Date.now() + 30000))
        try {
            const { result } = renderHook(() => useZeroDev())
            await expect(result.current.handleLogin()).rejects.toMatchObject({ code: 'RATE_LIMITED' })
            await expect(result.current.handleLogin()).rejects.toMatchObject({ code: 'RATE_LIMITED' })
            expect(mockToWebAuthnKey).not.toHaveBeenCalled()
            expect(clearAuthState).not.toHaveBeenCalled()
        } finally {
            retry.mockRestore()
        }
    })

    it('finishes committed login after hydration completes', async () => {
        const key = { id: 'committed-key' }
        mockToWebAuthnKey.mockImplementationOnce(async () => {
            stashCeremonyVerifyToken('committed-jwt', currentCeremonyId())
            return key
        })
        let resolveProfile!: (value: unknown) => void
        mockHydrateLoginSession.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveProfile = resolve
                })
        )
        const { result } = renderHook(() => useZeroDev())
        let pending!: Promise<unknown>
        await act(async () => {
            pending = result.current.handleLogin()
        })
        expect(mockSetAuthToken).toHaveBeenCalledWith('committed-jwt')
        await act(async () => {
            resolveProfile({ user: { userId: 'verified-user' } })
            await pending
        })
        expect(mockHydrateLoginSession).toHaveBeenCalledWith()
        expect(mockUpdateUserPreferences).toHaveBeenCalledWith('verified-user', { webAuthnKey: key })
        expect(mockSetWebAuthnKey).toHaveBeenCalledWith(key)
        expect(clearAuthState).not.toHaveBeenCalled()
    })

    const loginRejectingWith = async (error: unknown) => {
        mockToWebAuthnKey.mockRejectedValue(error)
        const { result } = renderHook(() => useZeroDev())
        let thrown: unknown
        await act(async () => {
            try {
                await result.current.handleLogin()
            } catch (e) {
                thrown = e
            }
        })
        return thrown as Error & { code?: string }
    }

    it.each([429, 500, 503])(
        'preserves the session for retryable verify %i without automatic retry',
        async (status) => {
            const error = Object.assign(new Error('Passkey verification temporarily unavailable'), {
                name: 'PasskeyVerifyRetryableError',
                status,
                retryAt: Date.now() + 5000,
            })
            const thrown = await loginRejectingWith(error)
            expect(thrown.code).toBe(status === 429 ? 'RATE_LIMITED' : 'NETWORK')
            expect(clearAuthState).not.toHaveBeenCalled()
            expect(mockToWebAuthnKey).toHaveBeenCalledTimes(1)
            expect(mockHydrateLoginSession).not.toHaveBeenCalled()
        }
    )

    // zerodev's /login/options error-body path: @simplewebauthn's base64url
    // decoder gets an error body instead of a challenge and throws this from
    // inside the SDK. The session is untouched — the server request failed.
    it.each(["undefined is not an object (evaluating 'e.replace')", 'e.replace is not a function'])(
        'reports %s as passkey_server_failure without clearing auth state',
        async (message) => {
            const thrown = await loginRejectingWith(new TypeError(message))

            expect(thrown.name).toBe('PasskeyError')
            expect(thrown.code).toBe('NETWORK')
            expect(clearAuthState).not.toHaveBeenCalled()
            expect(mockCaptureException).toHaveBeenCalledTimes(1)
            expect(mockCaptureException).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'PasskeyServerError' }),
                expect.objectContaining({ tags: { error_type: 'passkey_server_failure' } })
            )
            expect(mockSetIsLoggingIn).toHaveBeenCalledWith(false)
        }
    )

    it('treats a plain network failure the same way', async () => {
        const thrown = await loginRejectingWith(new TypeError('Load failed'))

        expect(thrown.code).toBe('NETWORK')
        expect(clearAuthState).not.toHaveBeenCalled()
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.any(TypeError),
            expect.objectContaining({ tags: { error_type: 'passkey_server_failure' } })
        )
    })

    // TASK-24017: three transient failures used to reach LOGIN_ERROR and wipe a valid session.
    it("treats V8's wording of the options error body the same way", async () => {
        const thrown = await loginRejectingWith(
            new TypeError("Cannot read properties of undefined (reading 'replace')")
        )

        expect(thrown.code).toBe('NETWORK')
        expect(clearAuthState).not.toHaveBeenCalled()
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'PasskeyServerError' }),
            expect.objectContaining({ tags: { error_type: 'passkey_server_failure' } })
        )
    })

    it('treats a native HTTP timeout as a network failure', async () => {
        const thrown = await loginRejectingWith(new Error('Request timed out'))

        expect(thrown.code).toBe('NETWORK')
        expect(clearAuthState).not.toHaveBeenCalled()
    })

    it.each([
        'The operation couldn’t be completed. (AuthenticationServicesCore.ASCABLEClient.ClientError error 2.)',
        'Couldn’t communicate with a helper application.',
        'Unsuccessful result from folsom activity.',
    ])('treats a credential-provider failure as an interruption that keeps the session: %s', async (message) => {
        const thrown = await loginRejectingWith(new Error(message))

        expect(thrown.code).toBe('PASSKEY_INTERRUPTED')
        expect(clearAuthState).not.toHaveBeenCalled()
    })

    it('reads "User canceled the request" as a cancel, not a login failure', async () => {
        const thrown = await loginRejectingWith(new Error('User canceled the request'))

        expect(thrown.code).toBe('LOGIN_CANCELED')
        expect(clearAuthState).not.toHaveBeenCalled()
    })

    it('maps a credential missing from the local store to PASSKEY_NOT_FOUND', async () => {
        const thrown = await loginRejectingWith(
            new Error('[50156] Cannot find credential in local KeyStore or database.')
        )

        expect(thrown.code).toBe('PASSKEY_NOT_FOUND')
        expect(clearAuthState).not.toHaveBeenCalled()
    })

    it('keeps the login_error path for a rejected /login/verify', async () => {
        const thrown = await loginRejectingWith(
            new TypeError("undefined is not an object (evaluating 'loginVerifyResult.verification.verified')")
        )

        expect(thrown.code).toBe('LOGIN_ERROR')
        expect(clearAuthState).toHaveBeenCalledWith('u1')
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Login not verified' }),
            expect.objectContaining({ tags: { error_type: 'login_error' } })
        )
    })

    it('still clears auth state and reports login_error for a genuine login failure', async () => {
        const thrown = await loginRejectingWith(new TypeError('x is not a function'))

        expect(thrown.code).toBe('LOGIN_ERROR')
        expect(clearAuthState).toHaveBeenCalledWith('u1')
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.any(TypeError),
            expect.objectContaining({ tags: { error_type: 'login_error' } })
        )
        // a console mirror of the same Error reaches Sentry first, and dedupe then drops the tagged capture
        expect(errorSpy).not.toHaveBeenCalled()
    })

    it.each([
        ['NotSupportedError', 'Error connecting to Web Authentication service.', 'PASSKEY_UNSUPPORTED'],
        [
            'SecurityError',
            'The relying party ID is not a registrable domain suffix of the current domain.',
            'PASSKEY_ORIGIN',
        ],
        ['NotFoundError', 'No credential accessible to this app.', 'PASSKEY_NOT_FOUND'],
        ['InvalidStateError', 'The authenticator is in an invalid state.', 'PASSKEY_STATE'],
    ])(
        'preserves auth state when the authenticator refuses with %s before any assertion',
        async (name, message, code) => {
            const thrown = await loginRejectingWith(Object.assign(new Error(message), { name }))

            expect(thrown).toMatchObject({ name: 'PasskeyError', code })
            expect(clearAuthState).not.toHaveBeenCalled()
            expect(mockCaptureException).toHaveBeenCalledTimes(1)
            expect(mockCaptureException).toHaveBeenCalledWith(expect.objectContaining({ name }), {
                level: 'warning',
                tags: { error_type: 'login_platform_unavailable' },
            })
            expect(mockSetIsLoggingIn).toHaveBeenCalledWith(false)
        }
    )

    it('preserves auth and gives still-open guidance when native cleanup is unconfirmed', async () => {
        const thrown = await loginRejectingWith(
            Object.assign(new Error('Cleanup unconfirmed.'), { name: 'PasskeyCleanupPendingError' })
        )
        expect(thrown).toMatchObject({ name: 'PasskeyError', code: 'PASSKEY_STILL_OPEN' })
        expect(clearAuthState).not.toHaveBeenCalled()
        expect(mockSetIsLoggingIn).toHaveBeenCalledWith(false)
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ tags: { error_type: 'login_cleanup_pending' } })
        )
    })

    it('preserves auth and asks for a short wait when the previous request is still closing', async () => {
        const thrown = await loginRejectingWith(
            Object.assign(new Error('The previous passkey request is still closing'), {
                name: 'PasskeyRequestSettlingError',
            })
        )
        expect(thrown).toMatchObject({ name: 'PasskeyError', code: 'PASSKEY_SETTLING' })
        expect(clearAuthState).not.toHaveBeenCalled()
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ tags: { error_type: 'login_request_settling' } })
        )
    })

    it('shows desktop guidance, not Google Play steps, for a Mac browser NotSupportedError', async () => {
        const ua = jest
            .spyOn(window.navigator, 'userAgent', 'get')
            .mockReturnValue(
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
            )
        try {
            const thrown = await loginRejectingWith(
                Object.assign(new Error('Error connecting to Web Authentication service.'), {
                    name: 'NotSupportedError',
                })
            )

            expect(getPasskeyErrorSetupKey(thrown)).toBe('passkey.unsupportedDesktop')
            expect(clearAuthState).not.toHaveBeenCalled()
        } finally {
            ua.mockRestore()
        }
    })

    it('treats a browser request still pending from an earlier prompt as an interruption', async () => {
        const thrown = await loginRejectingWith(
            Object.assign(new Error('A request is already pending.'), { name: 'OperationError' })
        )

        expect(thrown.code).toBe('PASSKEY_INTERRUPTED')
        expect(clearAuthState).not.toHaveBeenCalled()
        expect(mockCaptureException).toHaveBeenCalledWith(expect.any(Error), {
            level: 'warning',
            tags: { error_type: 'login_interrupted' },
        })
    })

    it('preserves existing auth state after the iOS authorization retry is exhausted', async () => {
        jest.useFakeTimers()
        passkeyTestGlobals.__passkeyTestIOSNative = true
        passkeyTestGlobals.__capgoPasskeyShimInstalled = true
        mockToWebAuthnKey.mockRejectedValue(
            new Error(
                'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1004.)'
            )
        )
        const { result } = renderHook(() => useZeroDev())
        let thrown: unknown

        await act(async () => {
            const pending = result.current.handleLogin().catch((error) => {
                thrown = error
            })
            await jest.runAllTimersAsync()
            await pending
        })

        expect(thrown).toMatchObject({ name: 'PasskeyError', code: 'PASSKEY_INTERRUPTED' })
        expect(mockToWebAuthnKey).toHaveBeenCalledTimes(2)
        expect(clearAuthState).not.toHaveBeenCalled()
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({
                level: 'warning',
                tags: expect.objectContaining({ passkey_reason: 'authorization_failed' }),
            })
        )
    })

    it('gives a deleted account its own code without clearing auth state or reporting to Sentry', async () => {
        const thrown = await loginRejectingWith(new PasskeyAccountDeletedError())

        expect(thrown).toMatchObject({ name: 'PasskeyError', code: 'ACCOUNT_DELETED', restore: null })
        expect(getPasskeyErrorSetupKey(thrown)).toBe('passkey.accountDeleted')
        expect(clearAuthState).not.toHaveBeenCalled()
        expect(mockCaptureException).not.toHaveBeenCalled()
        expect(mockSetIsLoggingIn).toHaveBeenCalledWith(false)
    })

    it('passes the restore offer of a restorable deleted account on to the screen', async () => {
        const restore = { token: 'restore-token', deadline: '2027-01-15T10:00:00.000Z' }
        const thrown = await loginRejectingWith(new PasskeyAccountDeletedError(restore))

        expect(thrown).toMatchObject({ name: 'PasskeyError', code: 'ACCOUNT_DELETED', restore })
        expect(clearAuthState).not.toHaveBeenCalled()
    })

    it('does not retry a deleted account on iOS', async () => {
        passkeyTestGlobals.__passkeyTestIOSNative = true
        passkeyTestGlobals.__capgoPasskeyShimInstalled = true

        const thrown = await loginRejectingWith(new PasskeyAccountDeletedError())

        expect(thrown.code).toBe('ACCOUNT_DELETED')
        expect(mockToWebAuthnKey).toHaveBeenCalledTimes(1)
    })

    it.each(['/passkeys/login/options', '/passkeys/login/verify'])(
        'shows rate-limit copy for a 429 from %s and keeps auth state (TASK-22431)',
        async (path) => {
            const thrown = await loginRejectingWith(new PasskeyRateLimitedError(path))

            expect(thrown).toMatchObject({ name: 'PasskeyError', code: 'RATE_LIMITED' })
            expect(getPasskeyErrorSetupKey(thrown)).toBe('passkey.rateLimited')
            expect(clearAuthState).not.toHaveBeenCalled()
            expect(mockCaptureException).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'PasskeyRateLimitedError' }),
                expect.objectContaining({ tags: { error_type: 'passkey_rate_limited' } })
            )
        }
    )

    it('reports a failed /login/options as a server failure and keeps auth state', async () => {
        const thrown = await loginRejectingWith(new PasskeyOptionsFailedError('/passkeys/login/options', 500))

        expect(thrown.code).toBe('NETWORK')
        expect(getPasskeyErrorSetupKey(thrown)).toBe('passkey.serverUnreachable')
        expect(clearAuthState).not.toHaveBeenCalled()
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'PasskeyServerError',
                cause: expect.objectContaining({ name: 'PasskeyOptionsFailedError', status: 500 }),
            }),
            expect.objectContaining({ tags: { error_type: 'passkey_server_failure' } })
        )
    })
})

it('normalises a failed /register/options to PasskeyServerError at signup', async () => {
    mockToWebAuthnKey.mockRejectedValue(new PasskeyOptionsFailedError('/passkeys/register/options', 500))
    const { result } = renderHook(() => useZeroDev())
    let thrown: unknown
    await act(async () => {
        try {
            await result.current.handleRegister('alice')
        } catch (e) {
            thrown = e
        }
    })

    expect(thrown).toMatchObject({ name: 'PasskeyServerError', cause: expect.objectContaining({ status: 500 }) })
    expect(clearAuthState).not.toHaveBeenCalled()
})
it('waits for fresh session hydration before publishing the verified wallet key and blocks a second ceremony', async () => {
    let resolveHydration!: (value: unknown) => void
    mockHydrateLoginSession.mockReturnValue(
        new Promise((resolve) => {
            resolveHydration = resolve
        })
    )
    mockToWebAuthnKey.mockResolvedValue({ authenticatorId: 'verified' })
    const { result } = renderHook(() => useZeroDev())
    let pending!: Promise<unknown>
    await act(async () => {
        pending = result.current.handleLogin()
    })
    expect(mockHydrateLoginSession).toHaveBeenCalledTimes(1)
    expect(mockSetWebAuthnKey).not.toHaveBeenCalled()
    await expect(result.current.handleLogin()).rejects.toMatchObject({
        name: 'PasskeyError',
        code: 'PASSKEY_INTERRUPTED',
    })
    expect(mockToWebAuthnKey).toHaveBeenCalledTimes(1)
    await act(async () => {
        resolveHydration({ user: { userId: 'verified-user' } })
        await pending
    })
    expect(mockSetWebAuthnKey).toHaveBeenCalledWith({ authenticatorId: 'verified' })
})

it('gives each iOS recovery attempt a fresh ceremony window and persists a success after 60s total', async () => {
    jest.useFakeTimers()
    passkeyTestGlobals.__passkeyTestIOSNative = true
    passkeyTestGlobals.__capgoPasskeyShimInstalled = true
    const key = { authenticatorId: 'verified-after-recovery' }
    const rejectAfter = (error: Error) =>
        new Promise<never>((_, reject) => {
            setTimeout(() => reject(error), 30_000)
        })
    mockToWebAuthnKey
        .mockReset()
        .mockImplementationOnce(() =>
            rejectAfter(
                new Error(
                    'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1004.)'
                )
            )
        )
        .mockImplementationOnce(() => rejectAfter(new PasskeyVerifyRejectedError(401)))
        .mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    setTimeout(() => {
                        stashCeremonyVerifyToken('jwt-after-recovery', currentCeremonyId())
                        resolve(key)
                    }, 30_000)
                })
        )
    mockHydrateLoginSession.mockResolvedValue({ user: { userId: 'verified-user' } })
    const { result } = renderHook(() => useZeroDev())

    await act(async () => {
        const pending = result.current.handleLogin()
        await jest.advanceTimersByTimeAsync(90_500)
        await pending
    })

    expect(mockToWebAuthnKey).toHaveBeenCalledTimes(3)
    expect(mockSetAuthToken).toHaveBeenCalledWith('jwt-after-recovery')
    expect(mockHydrateLoginSession).toHaveBeenCalledTimes(1)
    expect(mockSetWebAuthnKey).toHaveBeenCalledWith(key)
    expect(clearAuthState).not.toHaveBeenCalled()
    expect(mockCaptureException).not.toHaveBeenCalled()
})

it.each(['login', 'registration'])(
    'persists the %s credential for the hydrated user before any kernel build',
    async (mode) => {
        const key = { authenticatorId: 'new-native-key' }
        mockToWebAuthnKey.mockResolvedValue(key)
        mockHydrateLoginSession.mockResolvedValue({ user: { userId: 'verified-user' } })
        mockSetWebAuthnKey.mockImplementation(() => {
            expect(mockUpdateUserPreferences).toHaveBeenCalledWith('verified-user', { webAuthnKey: key })
        })
        const { result } = renderHook(() => useZeroDev())
        await act(async () => {
            if (mode === 'login') await result.current.handleLogin()
            else await result.current.handleRegister('new-user')
        })
        expect(mockUpdateUserPreferences).toHaveBeenCalledWith('verified-user', { webAuthnKey: key })
        expect(mockUpdateUserPreferences).not.toHaveBeenCalledWith('u1', expect.anything())
    }
)

jest.mock('@zerodev/sdk', () => ({
    createKernelAccount: jest.fn(),
    createKernelAccountClient: jest.fn(),
    createZeroDevPaymasterClient: jest.fn(),
    createKernelMigrationAccount: jest.fn(),
    getEntryPoint: () => ({ address: '0x0000000071727De22E5E9d8BAf0edAc6f37da032', version: '0.7' }),
    KERNEL_V3_1: '0.3.1',
}))
jest.mock('@zerodev/ecdsa-validator', () => ({ signerToEcdsaValidator: jest.fn() }))
jest.mock('@/constants/zerodev.consts', () => ({
    ...jest.requireActual('@/constants/zerodev.consts'),
    assertZeroDevRpcUrls: jest.fn(),
    assertZeroDevBundlerUrl: jest.fn(),
}))
jest.mock('@/app/actions/clients', () => {
    const { PEANUT_WALLET_CHAIN } = jest.requireActual('@/constants/zerodev.consts')
    return {
        PUBLIC_CLIENTS_BY_CHAIN: {
            [PEANUT_WALLET_CHAIN.id]: {
                client: {},
                chain: PEANUT_WALLET_CHAIN,
                bundlerUrl: 'https://bundler.test',
                paymasterUrl: 'https://paymaster.test',
            },
        },
    }
})
jest.mock('@/utils/retry.utils', () => ({ retryAsync: (fn: () => Promise<unknown>) => fn() }))
jest.mock('@/utils/reconnect.utils', () => ({ onReconnect: () => jest.fn() }))
jest.mock('@/utils/native-webauthn', () => ({ createNativeSignMessageCallback: jest.fn() }))
jest.mock('@/dev/fixtures/active', () => ({ ensureActiveFixture: () => null }))
jest.mock('@/constants/harness.consts', () => ({
    ...jest.requireActual('@/constants/harness.consts'),
    HARNESS_ENABLED: false,
}))

it.each(['login', 'registration'])(
    'restores the %s key after an RPC outage and remount with no cookie',
    async (mode) => {
        const { KernelClientProvider } = jest.requireActual('@/context/kernelClient.context')
        const key = {
            pubX: 1n,
            pubY: 2n,
            authenticatorId: 'native-key',
            authenticatorIdHash: '0x01',
            rpID: 'localhost',
        }
        mockUseRealProvider = true
        mockSavedKey = undefined
        mockUpdateUserPreferences.mockImplementation((_id, patch) => {
            mockSavedKey = patch.webAuthnKey
        })
        mockToWebAuthnKey.mockResolvedValue(key)
        mockHydrateLoginSession.mockResolvedValue({ user: { userId: 'u1' } })
        mockToPasskeyValidator.mockRejectedValue(new Error('fetch failed: bundler unreachable'))
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        let flow!: ReturnType<typeof useZeroDev>
        let kernel!: ReturnType<typeof import('@/context/kernelClient.context').useKernelClient>
        function Probe() {
            kernel = jest.requireActual('@/context/kernelClient.context').useKernelClient()
            flow = useZeroDev()
            return null
        }
        try {
            const first = render(
                <KernelClientProvider>
                    <Probe />
                </KernelClientProvider>
            )
            await act(async () => {
                if (mode === 'login') await flow.handleLogin()
                else await flow.handleRegister('alice')
            })
            await waitFor(() =>
                expect(mockCaptureException).toHaveBeenCalledWith(expect.any(Error), {
                    tags: { error_type: 'kernel_client_init_failed' },
                })
            )
            expect(mockSavedKey).toEqual(key)
            first.unmount()
            mockToPasskeyValidator.mockReset().mockResolvedValue({})
            const sdk = jest.requireMock('@zerodev/sdk')
            sdk.createKernelAccount.mockResolvedValue({ address: '0x1111111111111111111111111111111111111111' })
            sdk.createKernelAccountClient.mockImplementation(({ account }: { account: object }) => ({
                account,
                sendUserOperation: jest.fn(),
            }))
            mockCaptureException.mockClear()
            render(
                <KernelClientProvider>
                    <Probe />
                </KernelClientProvider>
            )
            await waitFor(() => expect(mockToPasskeyValidator).toHaveBeenCalled())
            expect(mockToPasskeyValidator.mock.calls[0][1].webAuthnKey).toEqual(key)
            const { PEANUT_WALLET_CHAIN } = jest.requireActual('@/constants/zerodev.consts')
            await waitFor(() => expect(kernel.getClientForChain(String(PEANUT_WALLET_CHAIN.id))).toBeDefined())
            expect(mockCaptureException).not.toHaveBeenCalled()
        } finally {
            mockUseRealProvider = false
            mockSavedKey = undefined
            mockUpdateUserPreferences.mockReset()
            warn.mockRestore()
        }
    }
)

// TASK-24017: a /register/options error body throws the same decoder TypeError as
// login's; signup used to show the generic device drawer for it.
it('normalises a /register/options error body to PasskeyServerError at signup', async () => {
    mockToWebAuthnKey.mockRejectedValue(new TypeError("Cannot read properties of undefined (reading 'challenge')"))
    const { result } = renderHook(() => useZeroDev())
    let thrown: unknown
    await act(async () => {
        try {
            await result.current.handleRegister('alice')
        } catch (e) {
            thrown = e
        }
    })

    expect((thrown as Error).name).toBe('PasskeyServerError')
    expect(clearAuthState).not.toHaveBeenCalled()
})

it('retains a newly registered key if API session hydration fails', async () => {
    const { PasskeyServerError } = jest.requireActual('@/utils/webauthn.utils')
    const { saveToCookie } = jest.requireMock('@/utils/general.utils')
    const { WEB_AUTHN_COOKIE_KEY } = jest.requireActual('@/constants/auth.consts')
    const key = { authenticatorId: 'created-before-api-outage' }
    mockToWebAuthnKey.mockResolvedValue(key)
    mockHydrateLoginSession.mockRejectedValue(new PasskeyServerError(new Error('Session hydration timed out')))
    const { result } = renderHook(() => useZeroDev())
    await act(async () => {
        await expect(result.current.handleRegister('alice')).rejects.toMatchObject({ name: 'PasskeyServerError' })
    })
    expect(saveToCookie).toHaveBeenCalledWith(WEB_AUTHN_COOKIE_KEY, key, 90)
    expect(mockUpdateUserPreferences).not.toHaveBeenCalled()
    expect(mockSetWebAuthnKey).not.toHaveBeenCalled()
    const { zeroDevFlowActions } = jest.requireMock('@/hooks/useZeroDevFlow')
    expect(zeroDevFlowActions.setIsRegistering).toHaveBeenCalledWith(false)
})

describe('useZeroDev handleSendUserOpEncoded — stale credential cleanup', () => {
    const calls = [{ to: '0x0000000000000000000000000000000000000001' as const, value: 0n, data: '0x' as const }]
    let errorSpy: jest.SpyInstance
    let client: {
        account: { encodeCalls: jest.Mock; signUserOperation: jest.Mock }
        prepareUserOperation: jest.Mock
        sendUserOperation: jest.Mock
        waitForUserOperationReceipt: jest.Mock
    }

    beforeEach(() => {
        errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
        // a signed-in wallet user: the only case where a stale key means a stale session
        mockAccounts = [{ type: AccountType.PEANUT_WALLET }]
        client = {
            account: {
                encodeCalls: jest.fn().mockResolvedValue('0xencoded'),
                signUserOperation: jest.fn().mockResolvedValue('0xsignature'),
            },
            prepareUserOperation: jest.fn().mockResolvedValue({ callData: '0xencoded' }),
            sendUserOperation: jest.fn(),
            waitForUserOperationReceipt: jest.fn(),
        }
        mockGetClientForChain.mockReturnValue(client)
        mockEnsureClientForChain.mockResolvedValue(undefined)
    })

    afterEach(() => errorSpy.mockRestore())

    describe.each(['prepare', 'sign', 'send'] as const)('%s failure', (stage) => {
        const sendRejectingWith = async (error: unknown) => {
            const failingCall =
                stage === 'prepare'
                    ? client.prepareUserOperation
                    : stage === 'sign'
                      ? client.account.signUserOperation
                      : client.sendUserOperation
            failingCall.mockRejectedValue(error)
            const { result } = renderHook(() => useZeroDev())
            let thrown: unknown
            await act(async () => {
                try {
                    await result.current.handleSendUserOpEncoded(calls, '42161')
                } catch (error) {
                    thrown = error
                }
            })
            return thrown
        }

        it.each(['UserOperation reverted with reason: AA24 signature error', 'wapk: unauthorized'])(
            'clears the saved credential and logs out for %s',
            async (message) => {
                const error = new Error(message)
                const thrown = await sendRejectingWith(error)

                expect(thrown).toMatchObject({
                    message: 'Your session has expired. Please log in again.',
                    isStaleKeyError: true,
                    cause: error,
                })
                expect(mockUpdateUserPreferences).toHaveBeenCalledTimes(1)
                expect(mockUpdateUserPreferences).toHaveBeenCalledWith('u1', { webAuthnKey: undefined })
                expect(mockLogoutUser).toHaveBeenCalledTimes(1)
                expect(mockUpdateUserPreferences.mock.invocationCallOrder[0]).toBeLessThan(
                    mockLogoutUser.mock.invocationCallOrder[0]
                )
                expect(client.waitForUserOperationReceipt).not.toHaveBeenCalled()
                const { zeroDevFlowActions } = jest.requireMock('@/hooks/useZeroDevFlow')
                expect(zeroDevFlowActions.setIsSendingUserOp).toHaveBeenLastCalledWith(false)
            }
        )

        // TASK-23931: at signup's Confirm & finish the key is fresh, and AA24
        // can come from a clientDataJSON layout the validator cannot read
        it.each(['UserOperation reverted with reason: AA24 signature error', 'wapk: unauthorized'])(
            'keeps the session and the saved key when no wallet account exists yet, for %s',
            async (message) => {
                mockAccounts = []
                const error = new Error(message)
                expect(await sendRejectingWith(error)).toBe(error)

                expect(mockLogoutUser).not.toHaveBeenCalled()
                expect(mockUpdateUserPreferences).not.toHaveBeenCalled()
                expect(client.waitForUserOperationReceipt).not.toHaveBeenCalled()
                const { zeroDevFlowActions } = jest.requireMock('@/hooks/useZeroDevFlow')
                expect(zeroDevFlowActions.setIsSendingUserOp).toHaveBeenLastCalledWith(false)
            }
        )

        it('still logs out on AA24 while the user is not loaded yet', async () => {
            mockUserLoaded = false
            const error = new Error('UserOperation reverted with reason: AA24 signature error')

            expect(await sendRejectingWith(error)).toMatchObject({ isStaleKeyError: true, cause: error })
            expect(mockLogoutUser).toHaveBeenCalledTimes(1)
        })

        it.each(['401 unauthorized', 'network request failed'])(
            'preserves the saved credential for %s',
            async (message) => {
                const error = new Error(message)
                expect(await sendRejectingWith(error)).toBe(error)

                expect(mockUpdateUserPreferences).not.toHaveBeenCalled()
                expect(mockLogoutUser).not.toHaveBeenCalled()
                expect(client.waitForUserOperationReceipt).not.toHaveBeenCalled()
                const { zeroDevFlowActions } = jest.requireMock('@/hooks/useZeroDevFlow')
                expect(zeroDevFlowActions.setIsSendingUserOp).toHaveBeenLastCalledWith(false)
            }
        )
    })
})

// Native conditions cannot invalidate an existing working login.
it.each([
    ['Device must be unlocked to perform request.', 'PASSKEY_DEVICE_LOCKED'],
    ['Stolen Device Protection is enabled and biometry is required.', 'PASSKEY_BIOMETRY_REQUIRED'],
    [
        'Unable to verify webcredentials association of TEAM.app with domain peanut.me. Please try again in a few seconds.',
        'PASSKEY_ASSOCIATION_UNAVAILABLE',
    ],
    ['Application with identifier TEAM.app is not associated with domain peanut.me', 'PASSKEY_ORIGIN'],
])('preserves the session after %s', async (message, code) => {
    const { result } = renderHook(() => useZeroDev())
    mockToWebAuthnKey.mockRejectedValue(
        Object.assign(new Error('The operation couldn’t be completed. ' + message), { name: 'NotAllowedError' })
    )
    await act(async () => {
        await expect(result.current.handleLogin()).rejects.toMatchObject({ name: 'PasskeyError', code })
    })
    expect(clearAuthState).not.toHaveBeenCalled()
    expect(mockSetIsLoggingIn).toHaveBeenCalledWith(false)
})

it('propagates abandoned SDK cleanup to signup instead of treating pending as success', async () => {
    const failure = Object.assign(new Error('A previous passkey flow is still pending'), {
        name: 'PasskeyCleanupPendingError',
    })
    mockToWebAuthnKey.mockRejectedValue(failure)
    const { result } = renderHook(() => useZeroDev())
    await expect(result.current.handleRegister('new-user')).rejects.toBe(failure)
    expect(mockHydrateLoginSession).not.toHaveBeenCalled()
    expect(mockSetWebAuthnKey).not.toHaveBeenCalled()
})
