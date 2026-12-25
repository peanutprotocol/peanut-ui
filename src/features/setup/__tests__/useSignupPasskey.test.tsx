/** @jest-environment jsdom */
import * as Sentry from '@sentry/nextjs'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { usePasskeyReservationRefresh } from '@/components/Setup/redesign/Passkey/usePasskeyReservationRefresh'
import { useSignupPasskey } from '../useSignupPasskey'
import { onSignupScreen, signupControls } from '@/test-utils/signup-controls'

// A fresh mock per test: a ceremony left running by an earlier test keeps its own
// reference, so it can never add calls to the next test's count.
let mockHandleRegister = jest.fn()
const mockApiFetch = jest.fn()
const mockServerFetch = jest.fn()
const mockLogin = jest.fn()
const mockSupport = jest.fn(
    async () => ({ isSupported: true }) as { isSupported: boolean; warning?: string; warningKey?: string; fix?: string }
)
const mockOpenPasskeySettings = jest.fn(async () => {})
const mockFailureFields = jest.fn((_error: unknown) => ({}) as Record<string, unknown>)
let mockAddress: string | undefined
let mockInviteSelection = ''
let mockIsRegistering = false
const mockSetNoBackLock = jest.fn()
const mockSetScreenId = jest.fn()
const mockSetRegistrationInProgress = jest.fn()
const mockSetInviterAccepted = jest.fn()
const mockBindSignupDraft = jest.fn(async (..._args: unknown[]) => {})
const mockSaveSignupDraft = jest.fn()
const mockFetchUser = jest.fn(async () => null)
const mockNext = jest.fn()
let mockHandleNext = mockNext
let mockDeviceType = 'android'
let mockIOSNativeBridge = false
let mockAndroidNativeBridge = false
// The OS sheet's own duration for the attempt, as the telemetry wrapper records it.
let mockCeremony: { durationMs: number } | undefined
let mockUseRealTelemetry = false

jest.mock('@/hooks/useZeroDev', () => ({
    useZeroDev: () => ({ handleRegister: mockHandleRegister, address: mockAddress, isRegistering: mockIsRegistering }),
}))
jest.mock('@/hooks/useLogin', () => ({ useLogin: () => ({ handleLoginClick: mockLogin, isLoggingIn: false }) }))
jest.mock('@/hooks/useSetupFlow', () => ({
    postRegistrationScreen: () => 'notification-email',
    useSetupFlow: () => ({ isLoading: false, handleNext: mockHandleNext, setScreenId: mockSetScreenId }),
}))
jest.mock('@/hooks/useGetDeviceType', () => ({ useDeviceType: () => ({ deviceType: mockDeviceType }) }))
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isCapacitor: jest.fn(jest.requireActual('@/utils/capacitor').isCapacitor),
    isIOSNativeBridge: () => mockIOSNativeBridge,
    isAndroidNativeBridge: () => mockAndroidNativeBridge,
}))
jest.mock('@/features/setup/SetupFlowContext', () => ({
    useOptionalSetupFlow: () => null,
    useSetupFlowContext: () => ({
        setNoBackLockScreenId: mockSetNoBackLock,
        registrationInProgress: false,
        setRegistrationInProgress: mockSetRegistrationInProgress,
        setInviterAccepted: mockSetInviterAccepted,
        steps: [],
        inviteSelection: mockInviteSelection,
        residenceCountry: 'BR',
        nationalityCountry: '',
        fundingChannel: 'bank',
        paymentChannel: 'card',
        notificationChoices: null,
        inviterAccepted: false,
        sellScreensCountry: 'BR',
    }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'new-user', username: 'kimi' } }, fetchUser: mockFetchUser }),
}))
jest.mock('@/features/setup/signup-draft', () => ({
    bindSignupDraft: (...args: unknown[]) => mockBindSignupDraft(...args),
    saveSignupDraft: (...args: unknown[]) => mockSaveSignupDraft(...args),
}))
jest.mock('@/services/pending-invite-attribution', () => ({ settlePendingInviteAttribution: jest.fn() }))
jest.mock('@/utils/api-fetch', () => ({
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
    serverFetch: (...args: unknown[]) => mockServerFetch(...args),
}))
jest.mock('@/utils/passkeyPreflight', () => ({
    checkPasskeySupport: () => mockSupport(),
    openPasskeySettings: () => mockOpenPasskeySettings(),
}))
jest.mock('@/utils/passkey-failure-fields', () => ({
    passkeyFailureFields: (error: unknown) => mockFailureFields(error),
}))
jest.mock('@/utils/passkeyDebug', () => ({ capturePasskeyDebugInfo: jest.fn() }))
jest.mock('@/utils/webauthn-ceremony-telemetry', () => ({
    ...jest.requireActual('@/utils/webauthn-ceremony-telemetry'),
    latestCeremony: (...args: unknown[]) =>
        mockUseRealTelemetry
            ? jest.requireActual('@/utils/webauthn-ceremony-telemetry').latestCeremony(...args)
            : mockCeremony,
}))
jest.mock('@sentry/nextjs', () => ({
    captureException: jest.fn(),
    captureMessage: jest.fn(),
    addBreadcrumb: jest.fn(),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

/** The passkey screen's ceremony, recovery, and completion state. */
function Harness({ username = 'kimi' }: { username?: string }) {
    return onSignupScreen('passkey', <PasskeyHarness username={username} />)
}
function PasskeyHarness({ username }: { username: string }) {
    const passkey = useSignupPasskey(username)
    return (
        <div>
            <button disabled={passkey.isClaiming} onClick={() => void passkey.claim()}>
                Claim
            </button>
            {passkey.usernameTaken && !passkey.accountRestore.offered && (
                <button onClick={() => void passkey.logIn()}>Log in</button>
            )}
            {passkey.usernameTaken && passkey.accountRestore.offered && (
                <button disabled={passkey.accountRestore.busy} onClick={() => void passkey.restoreAccount()}>
                    Restore account
                </button>
            )}
            {passkey.usernameTaken && <output data-testid="taken">taken</output>}
            <output data-testid="restore-notice">{String(passkey.accountRestore.notice)}</output>
            {passkey.inlineError && <p role="alert">{passkey.inlineError}</p>}
            {passkey.recoveryDrawer.visible && (
                <div data-testid="login-recovery">
                    <button onClick={passkey.recoveryDrawer.onRetry}>Drawer retry</button>
                </div>
            )}
            {passkey.preflightWarning && <p data-testid="preflight">{passkey.preflightWarning}</p>}
            {passkey.isHelpOpen && (
                <div role="dialog" data-help-reason={String(passkey.helpReason)}>
                    {passkey.helpErrorName}
                </div>
            )}
            {passkey.isHelpOpen && <button onClick={passkey.retryFromHelp}>Retry</button>}
            {passkey.isHelpOpen && <button onClick={passkey.openSettings}>Open settings</button>}
            <output data-testid="inline-code">{String(passkey.inlineErrorCode)}</output>
            {passkey.isProviderUnsupportedOpen && (
                <div
                    role="dialog"
                    aria-label="Unsupported passkey provider"
                    data-platform={passkey.providerUnsupportedPlatform}
                >
                    <button onClick={passkey.retryFromProviderUnsupported}>Retry with another provider</button>
                    <button onClick={passkey.signUpInBrowser}>Sign up in a browser</button>
                </div>
            )}
        </div>
    )
}
const claim = () => fireEvent.click(screen.getByRole('button', { name: 'Claim' }))
const failedEvents = () =>
    (posthog.capture as jest.Mock).mock.calls.filter(([event]) => event === ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED)

describe('passkey error control contract', () => {
    it.each([
        ['NotAllowedError', 'LOGIN_CANCELED'],
        ['CeremonyTimeoutError', 'CEREMONY_TIMEOUT'],
        ['PasskeyServerError', 'NETWORK'],
        ['PasskeyProviderUnsupportedError', 'PASSKEY_PROVIDER_UNSUPPORTED'],
        ['UnknownPrivateErrorName', 'LOGIN_ERROR'],
    ])('reports %s as a bounded category and reports a deliberate retry again', async (name, category) => {
        mockHandleRegister.mockRejectedValue(Object.assign(new Error('private typed payload'), { name }))
        renderWithIntl(<Harness />)
        claim()
        await waitFor(() =>
            expect(signupControls(posthog.capture as jest.Mock)).toContain(`create_passkey:error:${category}`)
        )
        expect(JSON.stringify(signupControls(posthog.capture as jest.Mock))).not.toMatch(
            /private|UnknownPrivateErrorName/
        )
        expect(mockNext).not.toHaveBeenCalled()
        if (screen.queryByRole('button', { name: 'Retry' }))
            fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
        else claim()
        await waitFor(() =>
            expect(
                signupControls(posthog.capture as jest.Mock).filter(
                    (event) => event === `create_passkey:error:${category}`
                )
            ).toHaveLength(2)
        )
    })

    it('reports a visible preflight warning once across rerenders', async () => {
        mockSupport.mockResolvedValue({ isSupported: false, warning: 'private localized warning' })
        const view = renderWithIntl(<Harness />)
        await screen.findByTestId('preflight')
        view.rerender(<Harness />)
        expect(signupControls(posthog.capture as jest.Mock)).toEqual(['create_passkey:error:PASSKEY_UNSUPPORTED'])
    })

    it('reports taken usernames and Log in failure without sending the exception text', async () => {
        mockApiFetch.mockResolvedValue({ status: 200 })
        mockLogin.mockRejectedValueOnce(
            Object.assign(new Error('private login diagnostic'), { name: 'PasskeyError', code: 'ACCOUNT_DELETED' })
        )
        renderWithIntl(<Harness />)
        claim()
        fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
        await waitFor(() =>
            expect(signupControls(posthog.capture as jest.Mock)).toContain('log_in:error:ACCOUNT_DELETED')
        )
        expect(signupControls(posthog.capture as jest.Mock)).toContain('username:error:taken')
        expect(JSON.stringify(signupControls(posthog.capture as jest.Mock))).not.toMatch(/private|kimi/)
    })
})

beforeEach(() => {
    jest.clearAllMocks()
    mockAddress = undefined
    mockInviteSelection = ''
    mockIsRegistering = false
    mockHandleNext = mockNext
    mockDeviceType = 'android'
    mockIOSNativeBridge = false
    mockAndroidNativeBridge = false
    mockCeremony = undefined
    mockUseRealTelemetry = false
    mockSupport.mockImplementation(async () => ({ isSupported: true }))
    mockFailureFields.mockImplementation(() => ({}))
    // 404 = username free, so the handler proceeds to registration
    mockApiFetch.mockResolvedValue({ status: 404 })
    mockHandleRegister = jest.fn(() => new Promise(() => {}))
})

describe('signup failures before the OS sheet with real telemetry', () => {
    const credential = jest.fn()
    const optionsFetch = jest.fn()
    let telemetry: typeof import('@/utils/webauthn-ceremony-telemetry')
    let guard: typeof import('@/utils/passkeyCeremony.utils').guardPasskeyCeremony
    let originalCredentials: PropertyDescriptor | undefined
    let originalFetch: typeof window.fetch
    let originalShimInstalled: unknown

    beforeAll(() => {
        originalCredentials = Object.getOwnPropertyDescriptor(navigator, 'credentials')
        originalFetch = window.fetch
        originalShimInstalled = (globalThis as Record<string, unknown>).__capgoPasskeyShimInstalled
        Object.defineProperty(navigator, 'credentials', {
            configurable: true,
            value: { create: credential, get: credential },
        })
        ;(globalThis as Record<string, unknown>).__capgoPasskeyShimInstalled = true
        window.fetch = optionsFetch
        telemetry = jest.requireActual('@/utils/webauthn-ceremony-telemetry')
        guard = require('@/utils/passkeyCeremony.utils').guardPasskeyCeremony
        telemetry.installCeremonyTelemetry()
        require('@/utils/passkey-auth-capture').installPasskeyVerifyCapture()
    })

    beforeEach(() => {
        jest.useFakeTimers()
        jest.setSystemTime(new Date('2026-11-12T12:00:00Z'))
        mockUseRealTelemetry = true
        jest.requireMock('@/utils/capacitor').isCapacitor.mockReturnValue(true)
        credential.mockReset()
        optionsFetch.mockReset()
        telemetry.clearCeremonyLog()
        mockHandleRegister.mockImplementation(() =>
            telemetry.withCeremonyPurpose('registration', () =>
                guard(async () => {
                    await window.fetch('https://api.test/passkeys/register/options')
                    return navigator.credentials.create({})
                })
            )
        )
    })

    afterEach(() => {
        jest.clearAllTimers()
        jest.useRealTimers()
        mockUseRealTelemetry = false
        jest.requireMock('@/utils/capacitor').isCapacitor.mockImplementation(
            jest.requireActual('@/utils/capacitor').isCapacitor
        )
    })

    afterAll(() => {
        window.fetch = originalFetch
        if (originalCredentials) Object.defineProperty(navigator, 'credentials', originalCredentials)
        else Reflect.deleteProperty(navigator, 'credentials')
        ;(globalThis as Record<string, unknown>).__capgoPasskeyShimInstalled = originalShimInstalled
    })

    it.each(['rejection', 'timeout'] as const)('omits signup ceremony_ms after an options %s', async (outcome) => {
        const duration = outcome === 'rejection' ? 4_321 : 60_000
        optionsFetch.mockImplementation(() =>
            outcome === 'timeout'
                ? new Promise(() => {})
                : new Promise((_, reject) =>
                      setTimeout(
                          () => reject(Object.assign(new Error('options unavailable'), { name: 'PasskeyServerError' })),
                          duration
                      )
                  )
        )
        renderWithIntl(<Harness />)
        claim()
        await act(async () => {
            await jest.advanceTimersByTimeAsync(0)
        })
        expect(mockHandleRegister).toHaveBeenCalledTimes(1)
        expect(optionsFetch).toHaveBeenCalledTimes(1)
        await act(async () => {
            await jest.advanceTimersByTimeAsync(duration)
        })
        expect(credential).not.toHaveBeenCalled()
        expect(failedEvents()).toHaveLength(1)
        const [[, failure]] = failedEvents()
        expect(failure.error_name).toBe(outcome === 'timeout' ? 'CeremonyTimeoutError' : 'PasskeyServerError')
        expect(failure.ceremony_ms == null).toBe(true)
        const ceremonies = (posthog.capture as jest.Mock).mock.calls
            .filter(([event]) => event === 'webauthn_ceremony')
            .map(([, properties]) => properties)
        expect(ceremonies).toEqual([
            expect.objectContaining({
                purpose: 'registration',
                outcome: 'error',
                total_ms: duration,
                options_ms: duration,
            }),
        ])
        if (outcome === 'timeout') expect(ceremonies[0]).toHaveProperty('timeout_phase', 'options')
        else expect(ceremonies[0]).not.toHaveProperty('timeout_phase')
        expect(screen.getByRole('button', { name: 'Claim' })).toBeEnabled()
        expect(mockNext).not.toHaveBeenCalled()
    })
})

describe('useSignupPasskey — one tap, one ceremony', () => {
    it.each(['', 'kim', '1234', 'waytoolongname', 'has.dot'])(
        'returns invalid draft username %s to Claim without a ceremony',
        async (username) => {
            renderWithIntl(<Harness username={username} />)
            claim()
            await waitFor(() => expect(mockSetScreenId).toHaveBeenCalledWith('signup'))
            expect(mockHandleRegister).not.toHaveBeenCalled()
            expect(mockApiFetch).not.toHaveBeenCalled()
            expect(mockBindSignupDraft).not.toHaveBeenCalled()
        }
    )

    /*
     * PEANUT-UI-T09: `isRegistering` only goes true once handleRegister runs,
     * and two awaits precede it (support re-check + username lookup). Every
     * extra tap in that window used to start its own registration.
     */
    it('ignores taps that land while the pre-ceremony checks are still running', async () => {
        mockApiFetch.mockImplementation(() => new Promise<{ status: number }>(() => {}))
        renderWithIntl(<Harness />)
        claim()
        claim()
        claim()
        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))
        expect(mockHandleRegister).not.toHaveBeenCalled()
    })

    it('is busy for the whole handler, not just the ceremony', async () => {
        renderWithIntl(<Harness />)
        claim()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Claim' })).toBeDisabled())
        await waitFor(() => expect(mockHandleRegister).toHaveBeenCalledTimes(1))
        expect(mockHandleRegister).toHaveBeenCalledWith('kimi')
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.SIGNUP_PASSKEY_STARTED, {
            device_type: 'android',
        })
    })

    it('stays busy while the registration flag is up after the handler returns', () => {
        mockIsRegistering = true
        renderWithIntl(<Harness />)
        expect(screen.getByRole('button', { name: 'Claim' })).toBeDisabled()
    })
})

describe('registration success', () => {
    it('advances exactly once to notification-email, binds the draft, and locks the way back after registration', async () => {
        mockHandleRegister.mockResolvedValue(undefined)
        const view = renderWithIntl(<Harness />)
        claim()
        await waitFor(() => expect(mockHandleRegister).toHaveBeenCalledTimes(1))
        expect(mockNext).not.toHaveBeenCalled()
        mockAddress = '0x1234'
        view.rerender(<Harness />)
        await waitFor(() => expect(mockNext).toHaveBeenCalledTimes(1))
        expect(mockSetNoBackLock).toHaveBeenCalledWith('notification-email')
        expect(mockBindSignupDraft).toHaveBeenCalledWith(
            'new-user',
            expect.objectContaining({
                screenId: 'passkey',
                answers: expect.objectContaining({ username: 'kimi', residenceCountry: 'BR' }),
            })
        )
        expect(mockSetRegistrationInProgress).toHaveBeenCalledWith(true)
        expect(mockSetRegistrationInProgress).toHaveBeenLastCalledWith(false)
        expect(mockSetNoBackLock.mock.invocationCallOrder[0]).toBeLessThan(mockNext.mock.invocationCallOrder[0])
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.SIGNUP_PASSKEY_SUCCEEDED, {
            device_type: 'android',
        })
        // An exiting step gets the next step's fresh callback during the transition.
        mockHandleNext = jest.fn()
        view.rerender(<Harness />)
        expect(mockHandleNext).not.toHaveBeenCalled()
        expect(mockSetNoBackLock).toHaveBeenCalledTimes(1)
    })

    it('never advances on a stale address that was present before any tap', async () => {
        mockAddress = '0xstale'
        const view = renderWithIntl(<Harness />)
        view.rerender(<Harness />)
        await waitFor(() => expect(mockSupport).toHaveBeenCalled())
        expect(mockNext).not.toHaveBeenCalled()
        expect(mockSetNoBackLock).not.toHaveBeenCalled()
    })

    it('does not advance when an address appears after a failed registration', async () => {
        mockHandleRegister.mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }))
        const view = renderWithIntl(<Harness />)
        claim()
        await screen.findByRole('alert')
        mockAddress = '0xlate'
        view.rerender(<Harness />)
        expect(mockNext).not.toHaveBeenCalled()
        expect(mockSetNoBackLock).not.toHaveBeenCalled()
    })
})

describe('passkey failures and collision recovery', () => {
    it('shows the preflight warning on mount', async () => {
        mockSupport.mockImplementation(async () => ({ isSupported: false, warning: 'Passkeys are off here.' }))
        renderWithIntl(<Harness />)
        expect(await screen.findByTestId('preflight')).toHaveTextContent('Passkeys are off here.')
    })

    it('refuses an unsupported device at tap time without a ceremony', async () => {
        renderWithIntl(<Harness />)
        await waitFor(() => expect(mockSupport).toHaveBeenCalledTimes(1))
        mockSupport.mockImplementation(async () => ({ isSupported: false, warning: 'Turn on a screen lock.' }))
        claim()
        expect(await screen.findByRole('alert')).toHaveTextContent('Turn on a screen lock.')
        expect(mockHandleRegister).not.toHaveBeenCalled()
        expect(mockApiFetch).not.toHaveBeenCalled()
        expect(failedEvents()).toEqual([
            [ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED, expect.objectContaining({ error_name: 'PreflightUnsupported' })],
        ])
        expect(screen.getByRole('button', { name: 'Claim' })).toBeEnabled()
    })

    it('sends which pre-check failed, so a missing screen lock and a missing provider stay apart', async () => {
        renderWithIntl(<Harness />)
        await waitFor(() => expect(mockSupport).toHaveBeenCalledTimes(1))
        mockSupport.mockImplementation(async () => ({
            isSupported: false,
            warning: 'preflight:nativeNoProvider',
            warningKey: 'nativeNoProvider',
        }))
        claim()
        await waitFor(() =>
            expect(failedEvents()).toEqual([
                [
                    ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED,
                    expect.objectContaining({
                        error_name: 'PreflightUnsupported',
                        preflight_warning: 'nativeNoProvider',
                    }),
                ],
            ])
        )
    })

    it('falls back to the generic copy when an unsupported device gives no warning', async () => {
        renderWithIntl(<Harness />)
        await waitFor(() => expect(mockSupport).toHaveBeenCalledTimes(1))
        mockSupport.mockImplementation(async () => ({ isSupported: false }))
        claim()
        expect(await screen.findByRole('alert')).toHaveTextContent(
            "Passkeys aren't available on this device yet. Please try again."
        )
    })

    it('routes an already registered username to Log in before any ceremony', async () => {
        mockApiFetch.mockResolvedValue({ status: 200 })
        renderWithIntl(<Harness />)
        claim()
        fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
        expect(mockLogin).toHaveBeenCalledTimes(1)
        expect(mockHandleRegister).not.toHaveBeenCalled()
        expect(failedEvents()).toEqual([
            [ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED, expect.objectContaining({ error_code: 'USERNAME_TAKEN' })],
        ])
    })

    it('recovers from a username collision after the availability check without another ceremony', async () => {
        mockHandleRegister.mockRejectedValue(
            Object.assign(new Error('Username already taken'), { name: 'UsernameTaken' })
        )
        mockApiFetch.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 200 })
        renderWithIntl(<Harness />)
        claim()
        fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
        expect(mockLogin).toHaveBeenCalledTimes(1)
        expect(mockHandleRegister).toHaveBeenCalledTimes(1)
        expect(Sentry.captureException).not.toHaveBeenCalled()
        expect(failedEvents()).toEqual([
            [ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED, expect.objectContaining({ error_code: 'USERNAME_TAKEN' })],
        ])
    })

    it('returns to Claim when registration reports a collision but the public lookup is unregistered', async () => {
        mockHandleRegister.mockRejectedValue(Object.assign(new Error('Username reserved'), { name: 'UsernameTaken' }))
        renderWithIntl(<Harness />)
        claim()
        await waitFor(() => expect(mockSetScreenId).toHaveBeenCalledWith('signup'))
        expect(screen.queryByRole('button', { name: 'Log in' })).not.toBeInTheDocument()
        expect(mockHandleRegister).toHaveBeenCalledTimes(1)
        expect(mockSetNoBackLock).not.toHaveBeenCalled()
        expect(mockBindSignupDraft).not.toHaveBeenCalled()
    })

    it('shows a curated message when Log in itself fails', async () => {
        mockApiFetch.mockResolvedValue({ status: 200 })
        mockLogin.mockRejectedValueOnce(new Error('Login exploded'))
        renderWithIntl(<Harness />)
        claim()
        fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('Login exploded')
        expect(screen.queryByTestId('login-recovery')).not.toBeInTheDocument()
    })

    it('opens the recovery drawer, not an inline error, when Log in finds no passkey', async () => {
        mockApiFetch.mockResolvedValue({ status: 200 })
        mockLogin.mockRejectedValueOnce(
            Object.assign(new Error('curated'), { name: 'PasskeyError', code: 'PASSKEY_NOT_FOUND' })
        )
        renderWithIntl(<Harness />)
        claim()
        fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
        expect(await screen.findByTestId('login-recovery')).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Drawer retry' }))
        await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(2))
    })

    // The native availability check (GET) hides deleted accounts, but /register/options still
    // holds their username, so the 409 sends the user to a Log in that cannot succeed.
    it('asks for another username when the taken username belongs to a deleted account', async () => {
        mockHandleRegister.mockRejectedValue(
            Object.assign(new Error('Username already exists'), { name: 'UsernameTaken' })
        )
        mockLogin.mockRejectedValueOnce(
            Object.assign(new Error('curated'), { name: 'PasskeyError', code: 'ACCOUNT_DELETED' })
        )
        mockApiFetch.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 200 })
        renderWithIntl(<Harness />)
        claim()
        fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'This account was deleted. Choose a different username to create a new one.'
        )
        expect(screen.queryByRole('button', { name: 'Log in' })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Restore account' })).not.toBeInTheDocument()
        expect(mockServerFetch).not.toHaveBeenCalled()
    })

    // TASK-26084: the taken username is the person's own deleted account, inside its 30-day window.
    describe('a taken username that belongs to a restorable deleted account', () => {
        const offer = { token: 'restore-token', deadline: '2027-01-15T10:00:00.000Z' }
        const answer = (status: number, body: unknown = {}) => {
            const response = {
                ok: status >= 200 && status < 300,
                status,
                headers: new Headers(),
                text: async () => JSON.stringify(body),
                json: async () => body,
                clone: () => response,
            }
            return response
        }
        const reachRestore = async () => {
            mockHandleRegister.mockRejectedValue(
                Object.assign(new Error('Username already exists'), { name: 'UsernameTaken' })
            )
            mockApiFetch.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 200 })
            renderWithIntl(<Harness />)
            claim()
            fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
            return screen.findByRole('button', { name: 'Restore account' })
        }
        const deleted = (restore: typeof offer | null = offer) =>
            Object.assign(new Error('curated'), { name: 'PasskeyError', code: 'ACCOUNT_DELETED', restore })

        it('keeps the taken screen and offers Restore account instead of another username', async () => {
            mockLogin.mockRejectedValueOnce(deleted())
            await reachRestore()

            expect(screen.getByTestId('taken')).toBeInTheDocument()
            expect(screen.getByTestId('restore-notice')).toHaveTextContent('restorable')
            expect(screen.queryByRole('alert')).not.toBeInTheDocument()
            expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.ACCOUNT_RESTORE_OFFERED, {
                surface: 'signup',
            })
        })

        it('Restore → 200 → logs in again with the passkey', async () => {
            mockLogin.mockRejectedValueOnce(deleted()).mockResolvedValueOnce(undefined)
            mockServerFetch.mockResolvedValueOnce(answer(200, { restored: true }))
            fireEvent.click(await reachRestore())

            await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(2))
            expect(mockServerFetch).toHaveBeenCalledWith(
                '/users/restore',
                expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: 'restore-token' }) })
            )
            await waitFor(() => expect(screen.getByTestId('restore-notice')).toHaveTextContent('null'))
            expect(screen.queryByRole('alert')).not.toBeInTheDocument()
            expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.ACCOUNT_RESTORE_SUCCEEDED, {
                surface: 'signup',
            })
        })

        it('401: the taken screen says the restore expired and offers Log in again', async () => {
            mockLogin.mockRejectedValueOnce(deleted())
            mockServerFetch.mockResolvedValueOnce(answer(401, { error: 'INVALID_RESTORE_TOKEN' }))
            fireEvent.click(await reachRestore())

            await waitFor(() => expect(screen.getByTestId('restore-notice')).toHaveTextContent('expired'))
            expect(screen.getByTestId('taken')).toBeInTheDocument()
            expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument()
            expect(mockLogin).toHaveBeenCalledTimes(1)
        })

        it('409: the account cannot come back, so it asks for another username as before', async () => {
            mockLogin.mockRejectedValueOnce(deleted())
            mockServerFetch.mockResolvedValueOnce(answer(409, { error: 'ACCOUNT_NOT_RESTORABLE' }))
            fireEvent.click(await reachRestore())

            expect(await screen.findByRole('alert')).toHaveTextContent(
                'This account was deleted. Choose a different username to create a new one.'
            )
            expect(screen.queryByTestId('taken')).not.toBeInTheDocument()
            expect(mockLogin).toHaveBeenCalledTimes(1)
        })

        it('no answer: Restore stays, with the connection notice', async () => {
            mockLogin.mockRejectedValueOnce(deleted())
            mockServerFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
            fireEvent.click(await reachRestore())

            await waitFor(() => expect(screen.getByTestId('restore-notice')).toHaveTextContent('restore-failed'))
            expect(screen.getByRole('button', { name: 'Restore account' })).toBeEnabled()
            expect(mockLogin).toHaveBeenCalledTimes(1)
        })
    })

    it('treats a plain NotAllowedError in a browser as a cancel the user can retry', async () => {
        mockHandleRegister.mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }))
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('alert')).toHaveTextContent('Passkey setup was cancelled. Try again when ready.')
        expect(screen.getByTestId('inline-code')).toHaveTextContent('cancelled')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Claim' })).toBeEnabled()
    })

    it('opens the help drawer for a NotAllowedError in private mode', async () => {
        const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked')
        })
        try {
            mockHandleRegister.mockRejectedValue(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
            renderWithIntl(<Harness />)
            claim()
            expect(await screen.findByRole('dialog')).toHaveTextContent('NotAllowedError')
        } finally {
            setItem.mockRestore()
        }
    })

    it.each(['NotReadableError', 'InvalidStateError', 'NotSupportedError'])(
        'opens the help drawer for %s and retries from it with one more ceremony',
        async (name) => {
            mockHandleRegister.mockRejectedValue(Object.assign(new Error('device'), { name }))
            renderWithIntl(<Harness />)
            claim()
            // NotReadableError goes through withWebAuthnRetry's backoff first
            expect(await screen.findByRole('dialog', {}, { timeout: 5000 })).toHaveTextContent(name)
            const ceremonies = mockHandleRegister.mock.calls.length
            const failures = failedEvents().length
            fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
            await waitFor(() => expect(mockHandleRegister.mock.calls.length).toBeGreaterThan(ceremonies))
            // Let the retry's backoff finish here, or its failure event lands in a later test.
            await waitFor(() => expect(failedEvents()).toHaveLength(failures + 1), { timeout: 5000 })
        },
        10000
    )

    it.each(['NotAllowedError', 'NotReadableError'])(
        'reports %s once without console or Sentry exception amplification',
        async (name) => {
            const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
            const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => {})
            try {
                mockHandleRegister.mockRejectedValue(Object.assign(new Error('expected passkey outcome'), { name }))
                renderWithIntl(<Harness />)
                claim()
                await waitFor(
                    () =>
                        expect(posthog.capture).toHaveBeenCalledWith(
                            ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED,
                            expect.objectContaining({ error_name: name })
                        ),
                    { timeout: 5000 }
                )
                expect(failedEvents()).toHaveLength(1)
                expect(Sentry.captureException).not.toHaveBeenCalled()
                expect(consoleError).not.toHaveBeenCalled()
                expect(consoleWarn).not.toHaveBeenCalled()
            } finally {
                consoleError.mockRestore()
                consoleWarn.mockRestore()
            }
        }
    )

    it('reports an unexpected registration failure once and opens the help drawer', async () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
        try {
            mockHandleRegister.mockRejectedValue(new Error('unexpected SDK failure'))
            renderWithIntl(<Harness />)
            claim()
            await waitFor(() => expect(Sentry.captureException).toHaveBeenCalledTimes(1))
            expect(failedEvents()).toHaveLength(1)
            expect(consoleError).not.toHaveBeenCalled()
            expect(screen.getByRole('dialog')).toHaveTextContent('UnknownError')
        } finally {
            consoleError.mockRestore()
        }
    })

    it.each([
        ['CeremonyConflictError', 'Something interrupted the passkey prompt. Please try again.'],
        ['PasskeyShimNotReadyError', 'The app is still getting ready for passkeys. Wait a moment and try again.'],
        ['CeremonyTimeoutError', 'This is taking longer than it should. Please try again.'],
    ])('shows the curated retry copy for %s', async (name, copy) => {
        mockHandleRegister.mockRejectedValue(Object.assign(new Error(name), { name }))
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('alert')).toHaveTextContent(copy)
        expect(Sentry.captureException).not.toHaveBeenCalled()
    })

    it('sends a timed-out registration that completed server-side to Log in, not a second ceremony', async () => {
        // free before the ceremony, registered after the timed-out verify landed
        mockApiFetch.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 200 })
        mockHandleRegister.mockRejectedValue(
            Object.assign(new Error('CeremonyTimeoutError'), { name: 'CeremonyTimeoutError' })
        )
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(mockHandleRegister).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['Device must be unlocked to perform request.', 'Unlock the device, then try again.'],
        [
            'Stolen Device Protection is enabled and biometry is required.',
            'Use Face ID or Touch ID to verify the passkey, then try again.',
        ],
        [
            'Unable to verify webcredentials association of TEAM.app with domain peanut.me. Please try again in a few seconds.',
            'Passkey verification is temporarily unavailable. Wait a few seconds and try again.',
        ],
    ])('shows specific recovery for %s', async (message, copy) => {
        mockDeviceType = 'ios'
        mockIOSNativeBridge = true
        mockHandleRegister.mockRejectedValue(
            Object.assign(new Error('The operation couldn’t be completed. ' + message), { name: 'NotAllowedError' })
        )
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('alert')).toHaveTextContent(copy)
        expect(screen.queryByText(/was cancelled/)).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Claim' })).not.toBeDisabled()
        expect(mockNext).not.toHaveBeenCalled()
    })

    it('records the platform error code that the NotAllowedError name flattens, not the message', async () => {
        mockHandleRegister.mockRejectedValue(
            Object.assign(
                new Error(
                    'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1000.)'
                ),
                { name: 'NotAllowedError' }
            )
        )
        renderWithIntl(<Harness />)
        claim()
        await screen.findByRole('alert')
        const [[, properties]] = failedEvents()
        expect(properties).toMatchObject({
            error_name: 'NotAllowedError',
            native_error_code: 'AuthorizationError:1000',
        })
        expect(JSON.stringify(properties)).not.toContain('operation couldn')
    })
})

/*
 * The iOS app ends the ceremony as a plain cancel when iCloud Passwords is off,
 * even after its own prompt sent the user to Settings — users retried ~5 times
 * and gave up on "Try again when ready".
 */
describe('repeated cancels in the iOS app', () => {
    const cancel = (message = 'cancelled') => Object.assign(new Error(message), { name: 'NotAllowedError' })
    const claimAndSettle = async () => {
        const failures = failedEvents().length
        claim()
        await waitFor(() => expect(failedEvents()).toHaveLength(failures + 1))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Claim' })).toBeEnabled())
    }

    beforeEach(() => {
        mockDeviceType = 'ios'
        mockIOSNativeBridge = true
    })

    it('keeps the first cancel quiet and opens the iCloud help on the second', async () => {
        mockHandleRegister.mockRejectedValue(cancel())
        renderWithIntl(<Harness />)

        await claimAndSettle()
        // An unclassified refusal is not a known cancel, so it never says "cancelled".
        expect(screen.getByRole('alert')).toHaveTextContent(
            'Passkey verification wasn’t completed. Try again when ready.'
        )
        expect(screen.getByTestId('inline-code')).toHaveTextContent('null')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

        await claimAndSettle()
        expect(screen.getByRole('dialog')).toHaveTextContent('PasskeyNotSaved')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(Sentry.captureException).not.toHaveBeenCalled()
    })

    it('counts a native 1001 cancel the same way and retries from the drawer', async () => {
        mockHandleRegister.mockRejectedValue(
            cancel(
                'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)'
            )
        )
        renderWithIntl(<Harness />)
        await claimAndSettle()
        await claimAndSettle()
        expect(screen.getByRole('dialog')).toHaveTextContent('PasskeyNotSaved')

        fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
        await waitFor(() => expect(mockHandleRegister).toHaveBeenCalledTimes(3))
        expect(await screen.findByRole('dialog')).toHaveTextContent('PasskeyNotSaved')
    })

    it('opens the iCloud help on the first cancel when the sheet closed in under 2 s', async () => {
        mockCeremony = { durationMs: 1500 }
        mockHandleRegister.mockRejectedValue(cancel())
        renderWithIntl(<Harness />)
        await claimAndSettle()
        expect(screen.getByRole('dialog')).toHaveTextContent('PasskeyNotSaved')
        const [[, properties]] = failedEvents()
        expect(properties).toMatchObject({ ceremony_ms: 1500, attempt: 1, native_reason: undefined })
    })

    it('keeps the two-cancel rule when the sheet stayed open for a while', async () => {
        mockCeremony = { durationMs: 3000 }
        mockHandleRegister.mockRejectedValue(cancel())
        renderWithIntl(<Harness />)
        await claimAndSettle()
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(screen.getByRole('alert')).toHaveTextContent('wasn’t completed')
    })

    it('does not count failures with a specific native reason', async () => {
        mockHandleRegister.mockRejectedValue(
            cancel('The operation couldn’t be completed. Device must be unlocked to perform request.')
        )
        renderWithIntl(<Harness />)
        await claimAndSettle()
        await claimAndSettle()
        expect(screen.getByRole('alert')).toHaveTextContent('Unlock the device, then try again.')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it.each([
        ['iPhone Safari', 'ios'],
        ['Android', 'android'],
    ])('leaves %s cancels inline however often they repeat', async (_, deviceType) => {
        mockDeviceType = deviceType
        mockIOSNativeBridge = false
        mockHandleRegister.mockRejectedValue(cancel())
        renderWithIntl(<Harness />)
        await claimAndSettle()
        await claimAndSettle()
        await claimAndSettle()
        expect(screen.getByRole('alert')).toHaveTextContent('Passkey setup was cancelled. Try again when ready.')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
})

/*
 * TASK-24017: the plugin reports an Android phone that cannot create a passkey
 * (no screen lock, no Google account, no credential provider) with the same
 * NotAllowedError name as a dismissal, and a provider crash with no name at all.
 */
describe('Android failures that are not cancels', () => {
    // TASK-24498: the facts the refusal carries, keys only, never the challenge or the origin.
    const providerRefusal = () =>
        Object.assign(new Error('Unsupported passkey provider'), {
            name: 'PasskeyProviderUnsupportedError',
            code: 'PASSKEY_PROVIDER_UNSUPPORTED',
            challengeOffset: 41,
            clientDataKeys: ['androidPackageName', 'challenge', 'origin', 'type'],
            backupEligible: false,
        })

    it('opens the unsupported-provider drawer without signup completion or a generic help drawer', async () => {
        mockAndroidNativeBridge = true
        mockHandleRegister.mockRejectedValue(providerRefusal())
        const view = renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('dialog', { name: 'Unsupported passkey provider' })).toHaveAttribute(
            'data-platform',
            'android-app'
        )
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Claim' })).toBeEnabled()
        expect(failedEvents()).toEqual([
            [
                ANALYTICS_EVENTS.SIGNUP_PASSKEY_FAILED,
                expect.objectContaining({
                    error_code: 'PASSKEY_PROVIDER_UNSUPPORTED',
                    challenge_offset: 41,
                    backup_eligible: false,
                    client_data_keys: ['androidPackageName', 'challenge', 'origin', 'type'],
                }),
            ],
        ])
        // One constant message, so every such phone groups into one Sentry issue.
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
        expect(Sentry.captureMessage).toHaveBeenCalledWith(
            'Passkey provider writes an unsupported clientDataJSON layout',
            {
                level: 'warning',
                tags: { error_type: 'passkey_provider_unsupported', challenge_offset: 41 },
                extra: { clientDataKeys: ['androidPackageName', 'challenge', 'origin', 'type'], backupEligible: false },
            }
        )
        expect(Sentry.captureException).not.toHaveBeenCalled()
        expect(mockHandleRegister).toHaveBeenCalledTimes(1)
        // A delayed address must not turn this rejected attempt into a completed signup.
        mockAddress = '0xlate-after-incompatible-provider'
        view.rerender(<Harness />)
        expect(mockNext).not.toHaveBeenCalled()
        expect(mockSetNoBackLock).not.toHaveBeenCalled()
        expect(posthog.capture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.SIGNUP_PASSKEY_SUCCEEDED, expect.anything())
    })

    it('retries from the unsupported-provider drawer with one more ceremony', async () => {
        mockHandleRegister.mockRejectedValue(providerRefusal())
        renderWithIntl(<Harness />)
        claim()
        fireEvent.click(await screen.findByRole('button', { name: 'Retry with another provider' }))

        await waitFor(() => expect(mockHandleRegister).toHaveBeenCalledTimes(2))
        expect(failedEvents()).toHaveLength(2)
    })

    it('guides an API refusal outside the Android app with the iOS and web drawer', async () => {
        mockHandleRegister.mockRejectedValue(
            Object.assign(new Error('Unsupported passkey provider'), {
                name: 'PasskeyProviderUnsupportedError',
                code: 'PASSKEY_PROVIDER_UNSUPPORTED',
            })
        )
        renderWithIntl(<Harness />)
        claim()

        expect(await screen.findByRole('dialog', { name: 'Unsupported passkey provider' })).toHaveAttribute(
            'data-platform',
            'other'
        )
    })

    it('keeps the drawer open, with no error box, when the browser does not open', async () => {
        const open = jest.spyOn(window, 'open').mockImplementation(() => {
            throw new Error('No Activity found to handle Intent')
        })
        try {
            mockAndroidNativeBridge = true
            mockHandleRegister.mockRejectedValue(providerRefusal())
            renderWithIntl(<Harness />)
            claim()
            fireEvent.click(await screen.findByRole('button', { name: 'Sign up in a browser' }))

            await waitFor(() =>
                expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
                    tags: { error_type: 'passkey_provider_browser_open_failed' },
                })
            )
            expect(screen.getByRole('dialog', { name: 'Unsupported passkey provider' })).toBeInTheDocument()

            // A second tap that works closes the drawer.
            open.mockReturnValue(window)
            fireEvent.click(screen.getByRole('button', { name: 'Sign up in a browser' }))
            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
        } finally {
            open.mockRestore()
        }
    })

    it('opens web signup with the keep-web hatch in the browser, where the browser writes the signed note', async () => {
        const open = jest.spyOn(window, 'open').mockReturnValue(window)
        try {
            mockAndroidNativeBridge = true
            mockHandleRegister.mockRejectedValue(providerRefusal())
            renderWithIntl(<Harness />)
            claim()
            fireEvent.click(await screen.findByRole('button', { name: 'Sign up in a browser' }))

            await waitFor(() =>
                expect(open).toHaveBeenCalledWith(
                    expect.stringMatching(/\/setup\?keep-web=walnut-still-cracks$/),
                    '_blank'
                )
            )
            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
            expect(mockHandleRegister).toHaveBeenCalledTimes(1)
        } finally {
            open.mockRestore()
        }
    })

    it('takes an inviter typed with no invite link along to the browser (TASK-25789)', async () => {
        const open = jest.spyOn(window, 'open').mockReturnValue(window)
        try {
            mockInviteSelection = 'bobby'
            mockAndroidNativeBridge = true
            mockHandleRegister.mockRejectedValue(providerRefusal())
            renderWithIntl(<Harness />)
            claim()
            fireEvent.click(await screen.findByRole('button', { name: 'Sign up in a browser' }))

            await waitFor(() =>
                expect(open).toHaveBeenCalledWith(
                    expect.stringMatching(/\/setup\?keep-web=walnut-still-cracks&code=bobby$/),
                    '_blank'
                )
            )
            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
        } finally {
            open.mockRestore()
        }
    })

    describe('the username hold when signup moves to the browser', () => {
        const HOLD_KEY = 'peanut:username-hold:v1'
        const HOLD = 'h'.repeat(43)
        const holdCalls = () =>
            mockApiFetch.mock.calls
                .filter(([path]) => path === '/users/username/reservations')
                .map(([, options]) => [options.method, options.headers['x-username-hold']])
        /** 03 as PasskeyScreen wires it: the hook plus the hold it renews on arrival. */
        function Screen() {
            usePasskeyReservationRefresh('kimi', false)
            return <Harness />
        }
        let open: jest.SpyInstance
        // What the server answers to a reservation; the username lookup stays 404 (free).
        let reservation: { status: number; code?: string }

        beforeEach(() => {
            open = jest.spyOn(window, 'open').mockReturnValue(window)
            localStorage.setItem(HOLD_KEY, HOLD)
            reservation = { status: 200 }
            mockApiFetch.mockImplementation(async (path: string, options: { method: string }) => {
                if (path !== '/users/username/reservations') return { status: 404 }
                if (options.method === 'DELETE') return { ok: true, status: 204 }
                const { status, code } = reservation
                return {
                    ok: status === 200,
                    status,
                    json: async () => ({ code }),
                    text: async () => JSON.stringify({ code }),
                }
            })
            mockAndroidNativeBridge = true
            mockHandleRegister.mockRejectedValue(providerRefusal())
        })
        afterEach(() => {
            open.mockRestore()
            localStorage.removeItem(HOLD_KEY)
        })

        const signUpInBrowser = async () =>
            fireEvent.click(await screen.findByRole('button', { name: 'Sign up in a browser' }))

        it('is released with this device’s token, only once the browser is open', async () => {
            open.mockImplementation(() => {
                expect(holdCalls()).toEqual([])
                return window
            })
            renderWithIntl(<Harness />)
            claim()
            await signUpInBrowser()
            await waitFor(() => expect(holdCalls()).toEqual([['DELETE', HOLD]]))
            await waitFor(() => expect(localStorage.getItem(HOLD_KEY)).toBeNull())
            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
        })

        it('keeps the browser button after two failed releases, and a second tap releases the username', async () => {
            const answer = mockApiFetch.getMockImplementation()
            mockApiFetch.mockResolvedValue({ ok: false, status: 500 })
            renderWithIntl(<Harness />)
            claim()
            await signUpInBrowser()
            await waitFor(() => expect(holdCalls()).toHaveLength(2))
            await act(async () => {})
            expect(screen.getByRole('button', { name: 'Sign up in a browser' })).toBeInTheDocument()

            mockApiFetch.mockImplementation(answer)
            await signUpInBrowser()
            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
            expect(holdCalls()).toEqual(Array(3).fill(['DELETE', HOLD]))
            expect(localStorage.getItem(HOLD_KEY)).toBeNull()
            expect(open).toHaveBeenCalledTimes(2)
        })

        it('is kept when the server does not confirm the release, so the app can still use the username', async () => {
            mockApiFetch.mockResolvedValue({ ok: false, status: 500 })
            renderWithIntl(<Harness />)
            claim()
            await signUpInBrowser()
            await waitFor(() =>
                expect(holdCalls()).toEqual([
                    ['DELETE', HOLD],
                    ['DELETE', HOLD],
                ])
            )
            expect(localStorage.getItem(HOLD_KEY)).toBe(HOLD)
        })

        it('is kept when the browser does not open', async () => {
            open.mockImplementation(() => {
                throw new Error('No Activity found to handle Intent')
            })
            renderWithIntl(<Harness />)
            claim()
            await signUpInBrowser()
            await waitFor(() => expect(Sentry.captureException).toHaveBeenCalled())
            expect(holdCalls()).toEqual([])
            expect(localStorage.getItem(HOLD_KEY)).toBe(HOLD)
        })

        it('is not taken back while the screen stays up behind the browser, and the app can still register', async () => {
            const view = renderWithIntl(<Screen />)
            claim()
            await signUpInBrowser()
            await waitFor(() => expect(holdCalls().map(([method]) => method)).toEqual(['POST', 'DELETE']))
            view.rerender(<Screen />)
            claim()
            await waitFor(() => expect(mockHandleRegister).toHaveBeenCalledTimes(2))
            expect(holdCalls().map(([method]) => method)).toEqual(['POST', 'DELETE'])
            expect(mockSetScreenId).not.toHaveBeenCalled()
        })

        it('sends a reopened app back to 02 when the browser signup holds the username by then', async () => {
            const view = renderWithIntl(<Screen />)
            claim()
            await signUpInBrowser()
            await waitFor(() => expect(holdCalls().map(([method]) => method)).toEqual(['POST', 'DELETE']))
            view.unmount()

            reservation = { status: 409, code: 'USERNAME_RESERVED' }
            renderWithIntl(<Screen />)
            await waitFor(() => expect(mockSetScreenId).toHaveBeenCalledWith('signup'))
            const [, , [, reopenedToken]] = holdCalls()
            expect(reopenedToken).not.toBe(HOLD)
        })
    })

    it('opens the Android help drawer on the first "no create options" failure', async () => {
        mockHandleRegister.mockRejectedValue(
            Object.assign(new Error('No create options available.'), { name: 'NotAllowedError' })
        )
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('dialog')).toHaveTextContent('NotAllowedError')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        const [[, properties]] = failedEvents()
        expect(properties).toMatchObject({ native_reason: 'setup_required', attempt: 1 })
        // the bounded diagnostic, not the generic passkey_setup_error exception
        expect(Sentry.captureException).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ tags: expect.objectContaining({ passkey_reason: 'setup_required' }) })
        )
    })

    it('shows the interrupted message for a credential-provider failure', async () => {
        mockHandleRegister.mockRejectedValue(new Error('Unsuccessful result from folsom activity.'))
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Something interrupted the passkey prompt. Please try again.'
        )
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        const [[, properties]] = failedEvents()
        expect(properties).toMatchObject({ native_reason: 'provider_failed', error_code: 'PASSKEY_INTERRUPTED' })
    })

    it('reports a passkey-server error body as unreachable servers, not a device problem', async () => {
        mockHandleRegister.mockRejectedValue(
            Object.assign(new Error('Passkey server request failed'), { name: 'PasskeyServerError' })
        )
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t reach Peanut’s servers.')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(Sentry.captureException).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ tags: { error_type: 'passkey_server_failure' } })
        )
    })

    it('shows rate-limit copy, not unreachable servers, when the API answers 429 (TASK-22431)', async () => {
        mockHandleRegister.mockRejectedValue(
            Object.assign(new Error('Passkey /passkeys/register/options was rate limited'), {
                name: 'PasskeyRateLimitedError',
            })
        )
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a bit and try again.')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(Sentry.captureException).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ tags: { error_type: 'passkey_rate_limited' } })
        )
    })

    it('counts attempts across retries on the same step', async () => {
        mockHandleRegister.mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }))
        renderWithIntl(<Harness />)
        claim()
        await waitFor(() => expect(failedEvents()).toHaveLength(1))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Claim' })).toBeEnabled())
        claim()
        await waitFor(() => expect(failedEvents()).toHaveLength(2))
        expect(failedEvents().map(([, properties]) => properties.attempt)).toEqual([1, 2])
    })
})

it('shows still-open guidance, without a retry drawer, when native still holds the old request', async () => {
    mockHandleRegister.mockRejectedValue(
        Object.assign(new Error('Passkey cleanup is unconfirmed'), { name: 'PasskeyCleanupPendingError' })
    )
    renderWithIntl(<Harness />)
    claim()
    expect(await screen.findByRole('alert')).toHaveTextContent(
        'The last passkey request is still open on this phone. Close any passkey window and try again.'
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mockNext).not.toHaveBeenCalled()
})

it('asks for a short wait when the previous passkey request is still closing', async () => {
    mockHandleRegister.mockRejectedValue(
        Object.assign(new Error('A previous passkey flow is still pending'), { name: 'PasskeyRequestSettlingError' })
    )
    renderWithIntl(<Harness />)
    claim()
    expect(await screen.findByRole('alert')).toHaveTextContent(
        'The last passkey prompt is still closing. Wait a few seconds and try again.'
    )
    expect(mockNext).not.toHaveBeenCalled()
})

it('protects navigation before asynchronous preflight settles and releases it on refusal', async () => {
    let resolve!: (value: { isSupported: boolean; warning?: string }) => void
    mockSupport.mockReturnValue(
        new Promise((done) => {
            resolve = done
        })
    )
    renderWithIntl(<Harness />)
    claim()
    expect(mockSetRegistrationInProgress).toHaveBeenCalledWith(true)
    resolve({ isSupported: false })
    await waitFor(() => expect(mockSetRegistrationInProgress).toHaveBeenLastCalledWith(false))
    expect(mockHandleRegister).not.toHaveBeenCalled()
})

it('does not call an unknown collision lookup an available username', async () => {
    mockApiFetch.mockResolvedValueOnce({ status: 404 }).mockResolvedValue({ status: 503 })
    mockHandleRegister.mockRejectedValue(Object.assign(new Error('taken'), { name: 'UsernameTaken' }))
    renderWithIntl(<Harness />)
    claim()
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t reach Peanut’s servers')
    expect(mockSetScreenId).not.toHaveBeenCalled()
    expect(mockHandleRegister).toHaveBeenCalledTimes(1)
})

it('does not repeat an uncertain registration while the reconciliation lookup is unavailable', async () => {
    mockApiFetch.mockResolvedValueOnce({ status: 404 }).mockResolvedValue({ status: 503 })
    mockHandleRegister.mockRejectedValue(new Error('Session hydration failed'))
    renderWithIntl(<Harness />)
    claim()
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t reach Peanut’s servers')
    expect(mockHandleRegister).toHaveBeenCalledTimes(1)
})

/*
 * TASK-25047: the Android app. Samsung Pass or another provider can open in front of Google Password Manager and
 * end the sheet as a cancel, so a second cancel gets the steps to pick another manager. Only a reason the native
 * layer names as a cancel says "cancelled"; any other NotAllowedError says "not completed" and opens the help.
 */
describe('Android app: cancels, timeouts and the pre-check', () => {
    const fail = (message: string, name = 'NotAllowedError') => Object.assign(new Error(message), { name })
    const claimAndSettle = async () => {
        const failures = failedEvents().length
        claim()
        await waitFor(() => expect(failedEvents()).toHaveLength(failures + 1))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Claim' })).toBeEnabled())
    }
    const helpReason = () => screen.queryByRole('dialog')?.getAttribute('data-help-reason') ?? null

    beforeEach(() => {
        mockDeviceType = 'android'
        mockAndroidNativeBridge = true
    })

    it('keeps the first real cancel inline as cancelled and opens the password-manager help on the second', async () => {
        mockHandleRegister.mockRejectedValue(fail('User cancelled the selector'))
        renderWithIntl(<Harness />)

        await claimAndSettle()
        expect(screen.getByRole('alert')).toHaveTextContent('Passkey setup was cancelled. Try again when ready.')
        expect(screen.getByTestId('inline-code')).toHaveTextContent('cancelled')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

        await claimAndSettle()
        expect(helpReason()).toBe('android-cancel')

        fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
        await waitFor(() => expect(mockHandleRegister).toHaveBeenCalledTimes(3))
        await waitFor(() => expect(failedEvents()).toHaveLength(3))
    })

    it('says "not completed", never "cancelled", for an unclassified NotAllowedError and opens the help at once', async () => {
        mockHandleRegister.mockRejectedValue(fail('Something the plugin did not name'))
        renderWithIntl(<Harness />)
        await claimAndSettle()
        expect(helpReason()).toBe('android-cancel')
        expect(screen.getByRole('alert')).toHaveTextContent(
            'Passkey verification wasn’t completed. Try again when ready.'
        )
        expect(screen.getByTestId('inline-code')).toHaveTextContent('null')
    })

    it('keeps the Android setup screen for "no create options", not the cancel help', async () => {
        mockHandleRegister.mockRejectedValue(fail('No create options available.'))
        renderWithIntl(<Harness />)
        await claimAndSettle()
        expect(helpReason()).toBe('android-setup')
    })

    it.each([
        ['sheet_hung', 'took-too-long'],
        ['left_app', 'left-app'],
        [undefined, 'took-too-long'],
    ])('maps a ceremony timeout with outcome %s to the %s screen', async (outcome, reason) => {
        mockHandleRegister.mockRejectedValue(
            Object.assign(fail('CeremonyTimeoutError', 'CeremonyTimeoutError'), outcome ? { outcome } : {})
        )
        renderWithIntl(<Harness />)
        await claimAndSettle()
        expect(helpReason()).toBe(reason)
        // Back from the screen leaves the inline line on the hero.
        expect(screen.getByRole('alert')).toHaveTextContent('This is taking longer than it should.')
        expect(screen.getByTestId('inline-code')).toHaveTextContent('null')
    })

    it('keeps the inline timeout line, with no screen, outside the Android app', async () => {
        mockAndroidNativeBridge = false
        mockHandleRegister.mockRejectedValue(fail('CeremonyTimeoutError', 'CeremonyTimeoutError'))
        renderWithIntl(<Harness />)
        await claimAndSettle()
        expect(helpReason()).toBeNull()
        expect(screen.getByRole('alert')).toHaveTextContent('This is taking longer than it should.')
    })

    it('still sends a timed-out registration that completed server-side to Log in before any timeout screen', async () => {
        mockApiFetch.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 200 })
        mockHandleRegister.mockRejectedValue(
            Object.assign(fail('CeremonyTimeoutError', 'CeremonyTimeoutError'), { outcome: 'left_app' })
        )
        renderWithIntl(<Harness />)
        claim()
        expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument()
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it.each([
        ['nativeScreenLock', 'screen-lock', 'Passkeys need a screen lock on this phone.'],
        ['nativeNoProvider', 'no-provider', 'Passkeys need a password manager on this phone.'],
    ])('shows the %s pre-check screen on mount; Open settings opens them', async (warningKey, reason, copy) => {
        mockSupport.mockResolvedValue({
            isSupported: false,
            warning: `preflight:${warningKey}`,
            warningKey,
            fix: 'security-settings',
        })
        renderWithIntl(<Harness />)
        await waitFor(() => expect(helpReason()).toBe(reason))
        expect(screen.getByTestId('preflight')).toHaveTextContent(copy)
        fireEvent.click(screen.getByRole('button', { name: 'Open settings' }))
        expect(mockOpenPasskeySettings).toHaveBeenCalledTimes(1)
    })

    it('re-runs the check from Try again on the pre-check screen and starts the ceremony once it passes', async () => {
        mockSupport.mockResolvedValue({
            isSupported: false,
            warning: 'preflight:nativeScreenLock',
            warningKey: 'nativeScreenLock',
            fix: 'security-settings',
        })
        renderWithIntl(<Harness />)
        await waitFor(() => expect(helpReason()).toBe('screen-lock'))

        mockSupport.mockResolvedValue({ isSupported: true })
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
        await waitFor(() => expect(mockHandleRegister).toHaveBeenCalledTimes(1))
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('opens the pre-check screen when the tap re-check finds no screen lock', async () => {
        renderWithIntl(<Harness />)
        await act(async () => {})
        mockSupport.mockResolvedValue({
            isSupported: false,
            warning: 'preflight:nativeScreenLock',
            warningKey: 'nativeScreenLock',
            fix: 'security-settings',
        })
        claim()
        await waitFor(() => expect(helpReason()).toBe('screen-lock'))
        expect(mockHandleRegister).not.toHaveBeenCalled()
    })

    it('keeps a pre-check warning without a settings fix inline, with no screen', async () => {
        mockSupport.mockResolvedValue({
            isSupported: false,
            warning: 'preflight:nativeAndroid',
            warningKey: 'nativeAndroid',
        })
        renderWithIntl(<Harness />)
        await screen.findByTestId('preflight')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('adds the native diagnostic fields to signup_passkey_failed and keeps its own fields', async () => {
        mockFailureFields.mockImplementation(() => ({
            native_error_code: 'android:CreateCredentialCancellationException',
            native_exception: 'CreateCredentialCancellationException',
            device_model: 'SM-A146B',
            android_version: '14',
            play_services_version: '24.40.33',
        }))
        mockHandleRegister.mockRejectedValue(fail('User cancelled the selector'))
        renderWithIntl(<Harness />)
        await claimAndSettle()
        const [[, properties]] = failedEvents()
        expect(mockFailureFields).toHaveBeenCalledWith(expect.objectContaining({ name: 'NotAllowedError' }))
        expect(properties).toMatchObject({
            error_name: 'NotAllowedError',
            native_reason: 'canceled',
            attempt: 1,
            native_error_code: 'android:CreateCredentialCancellationException',
            native_exception: 'CreateCredentialCancellationException',
            device_model: 'SM-A146B',
            android_version: '14',
            play_services_version: '24.40.33',
        })
    })
})
