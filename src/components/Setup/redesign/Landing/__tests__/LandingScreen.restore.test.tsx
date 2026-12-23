/** @jest-environment jsdom */
// TASK-26084: 01 Landing restores a self-deleted account. A log-in that finds a deleted account inside its 30-day
// window gets the API's restore token; Restore account sends it to POST /users/restore and then logs in again.
jest.mock('@/hooks/useLogin', () => require('./landing-state').useLoginModule())
jest.mock('@/hooks/useSetupFlow', () => require('./landing-state').useSetupFlowModule())
jest.mock('@/features/setup/SetupFlowContext', () => require('./landing-state').setupFlowContextModule())
jest.mock('@/features/setup/signup-draft', () => require('./landing-state').signupDraftModule())
jest.mock('@/utils/capacitor', () => require('./landing-state').capacitorModule())
jest.mock('@/utils/native-platform', () => require('./landing-state').nativePlatformModule())
jest.mock('@/hooks/useGetDeviceType', () => require('./landing-state').deviceTypeModule())
jest.mock('@/hooks/useKeepWebBypass', () => require('./landing-state').keepWebModule())
jest.mock('@/constants/migration.consts', () => require('./landing-state').migrationModule())
jest.mock('@/components/Migration/StoreButtons', () => require('./landing-state').storeButtonsModule())
jest.mock('@/components/0_Bruddle/Toast', () => require('./landing-state').toastModule())
jest.mock('@sentry/nextjs', () => require('./landing-state').sentryModule())
jest.mock('@/utils/sentry-lazy', () => require('./landing-state').sentryModule())
jest.mock('posthog-js', () => require('./landing-state').posthogModule())
jest.mock('lottie-web/build/player/lottie_light', () => require('./landing-state').lottieModule())
jest.mock('@/components/Setup/components/SetupLanguageSwitcher', () =>
    require('./landing-state').languageSwitcherModule()
)
// the network edge: POST /users/restore
const mockServerFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({
    serverFetch: (...args: unknown[]) => mockServerFetch(...args),
    apiFetch: (...args: unknown[]) => mockServerFetch(...args),
}))

import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import posthog from 'posthog-js'
import { LandingScreen } from '@/components/Setup/redesign/Landing/LandingScreen'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { landing, resetLanding, setPlatform } from './landing-state'
import { logInButton, named, passkeyError, signUpButton, tapLogIn } from './landing-helpers'
import { msg, renderInShell } from './redesign-harness'

const offer = { token: 'restore-token', deadline: '2027-01-15T10:00:00.000Z' }
/** The PasskeyError useZeroDev throws for a deleted account, with the API's restore offer when it sent one. */
const deletedAccount = (restore: typeof offer | null = offer) =>
    Object.assign(passkeyError('ACCOUNT_DELETED'), { restore })
/** A fetch Response with only what the service reads. */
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
// the harness formats dates in UTC
const RESTORABLE = msg('setup.passkey.accountRestorable', { deadline: 'January 15, 2027' })
const restoreLabel = () => msg('setup.passkey.restoreAccount')
const restoreButton = () => screen.getByRole('button', { name: named(restoreLabel()) })
// the footer's primary label crossfades (AnimatePresence, mode wait), so a changed label lands a beat later
const findRestoreButton = () => screen.findByRole('button', { name: named(restoreLabel()) })
const expectNoRestoreButton = () =>
    waitFor(() => expect(screen.queryByRole('button', { name: named(restoreLabel()) })).toBeNull())
const callout = () => screen.getByTestId('account-deleted')
const tapRestore = async () => {
    const button = await findRestoreButton()
    await act(async () => {
        fireEvent.click(button)
    })
}
const restoreEvents = () =>
    jest
        .mocked(posthog.capture)
        .mock.calls.filter(([event]) => String(event).startsWith('account_restore_'))
        .map(([event, props]) => [event, props])

beforeEach(() => {
    resetLanding()
    mockServerFetch.mockReset()
    jest.mocked(posthog.capture).mockClear()
})

describe('01 Landing — restore a deleted account (TASK-26084)', () => {
    it('a restorable account: the callout names the last day, Restore account leads, Sign up stays, Log in goes', async () => {
        landing.login.mockRejectedValueOnce(deletedAccount())
        renderInShell('landing', <LandingScreen />)
        await tapLogIn()

        expect(await screen.findByTestId('account-deleted')).toHaveTextContent(RESTORABLE)
        expect(await findRestoreButton()).toBeEnabled()
        expect(signUpButton()).toBeEnabled()
        expect(screen.queryByRole('button', { name: named(msg('setupRedesign.landing.loginBtn')) })).toBeNull()
        expect(restoreEvents()).toEqual([[ANALYTICS_EVENTS.ACCOUNT_RESTORE_OFFERED, { surface: 'landing' }]])
    })

    it('Restore → 200 → the normal log-in runs again and the deleted state is gone', async () => {
        let respond: (value: unknown) => void = () => {}
        mockServerFetch.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)))
        landing.login.mockRejectedValueOnce(deletedAccount()).mockResolvedValueOnce(undefined)
        renderInShell('landing', <LandingScreen />)
        await tapLogIn()
        await screen.findByTestId('account-deleted')

        await tapRestore()
        // busy while the API answers: no second tap, no Sign up
        expect(restoreButton()).toBeDisabled()
        expect(signUpButton()).toBeDisabled()
        expect(mockServerFetch).toHaveBeenCalledWith(
            '/users/restore',
            expect.objectContaining({
                method: 'POST',
                body: JSON.stringify({ token: offer.token }),
                includeAuth: false,
            })
        )

        await act(async () => respond(answer(200, { restored: true })))
        await waitFor(() => expect(screen.queryByTestId('account-deleted')).toBeNull())
        expect(landing.login).toHaveBeenCalledTimes(2)
        await expectNoRestoreButton()
        expect(logInButton()).toBeInTheDocument()
        expect(restoreEvents()).toEqual([
            [ANALYTICS_EVENTS.ACCOUNT_RESTORE_OFFERED, { surface: 'landing' }],
            [ANALYTICS_EVENTS.ACCOUNT_RESTORE_STARTED, { surface: 'landing' }],
            [ANALYTICS_EVENTS.ACCOUNT_RESTORE_SUCCEEDED, { surface: 'landing' }],
        ])
    })

    it('401: the token expired; the callout says to log in again, and that log-in offers a fresh restore', async () => {
        mockServerFetch.mockResolvedValueOnce(answer(401, { error: 'INVALID_RESTORE_TOKEN' }))
        landing.login.mockRejectedValueOnce(deletedAccount()).mockRejectedValueOnce(deletedAccount())
        renderInShell('landing', <LandingScreen />)
        await tapLogIn()
        await screen.findByTestId('account-deleted')

        await tapRestore()
        await waitFor(() => expect(callout()).toHaveTextContent(msg('setup.passkey.restoreExpired')))
        await expectNoRestoreButton()
        expect(landing.login).toHaveBeenCalledTimes(1)
        expect(restoreEvents().at(-1)).toEqual([
            ANALYTICS_EVENTS.ACCOUNT_RESTORE_FAILED,
            { surface: 'landing', reason: 'invalid_token' },
        ])

        await tapLogIn()
        await waitFor(() => expect(callout()).toHaveTextContent(RESTORABLE))
        expect(await findRestoreButton()).toBeEnabled()
    })

    it('409: the account cannot come back; today’s deleted copy, no Restore', async () => {
        mockServerFetch.mockResolvedValueOnce(answer(409, { error: 'ACCOUNT_NOT_RESTORABLE' }))
        landing.login.mockRejectedValueOnce(deletedAccount())
        renderInShell('landing', <LandingScreen />)
        await tapLogIn()
        await screen.findByTestId('account-deleted')

        await tapRestore()
        await waitFor(() => expect(callout()).toHaveTextContent(msg('setup.passkey.accountDeleted')))
        await expectNoRestoreButton()
        expect(await screen.findByRole('button', { name: named(msg('setupRedesign.landing.cta')) })).toBeEnabled()
        expect(landing.login).toHaveBeenCalledTimes(1)
        expect(restoreEvents().at(-1)).toEqual([
            ANALYTICS_EVENTS.ACCOUNT_RESTORE_FAILED,
            { surface: 'landing', reason: 'not_restorable' },
        ])
    })

    it('no answer: the callout says to check the connection, and Restore works again', async () => {
        mockServerFetch
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockResolvedValueOnce(answer(500, { error: 'boom' }))
            .mockResolvedValueOnce(answer(200, { restored: true }))
        landing.login.mockRejectedValueOnce(deletedAccount()).mockResolvedValueOnce(undefined)
        renderInShell('landing', <LandingScreen />)
        await tapLogIn()
        await screen.findByTestId('account-deleted')

        await tapRestore()
        await waitFor(() => expect(callout()).toHaveTextContent(msg('setup.passkey.restoreFailed')))
        expect(restoreButton()).toBeEnabled()
        expect(landing.sentry).toHaveBeenCalledTimes(1)

        await tapRestore()
        await waitFor(() => expect(callout()).toHaveTextContent(msg('setup.passkey.restoreFailed')))
        expect(landing.sentry).toHaveBeenCalledTimes(2)

        await tapRestore()
        await waitFor(() => expect(screen.queryByTestId('account-deleted')).toBeNull())
        expect(landing.login).toHaveBeenCalledTimes(2)
        expect(restoreEvents().filter(([event]) => event === ANALYTICS_EVENTS.ACCOUNT_RESTORE_FAILED)).toEqual([
            [ANALYTICS_EVENTS.ACCOUNT_RESTORE_FAILED, { surface: 'landing', reason: 'network' }],
            [ANALYTICS_EVENTS.ACCOUNT_RESTORE_FAILED, { surface: 'landing', reason: 'network' }],
        ])
    })

    it('not restorable (no offer, or a malformed one): today’s copy and buttons, no request', async () => {
        landing.login
            .mockRejectedValueOnce(deletedAccount(null))
            .mockRejectedValueOnce(
                Object.assign(passkeyError('ACCOUNT_DELETED'), { restore: { token: '', deadline: 'soon' } })
            )
        renderInShell('landing', <LandingScreen />)

        for (const _ of [1, 2]) {
            await tapLogIn()
            await waitFor(() => expect(callout()).toHaveTextContent(msg('setup.passkey.accountDeleted')))
            expect(screen.queryByRole('button', { name: named(restoreLabel()) })).toBeNull()
            expect(signUpButton()).toBeEnabled()
            expect(logInButton()).toBeEnabled()
        }
        expect(mockServerFetch).not.toHaveBeenCalled()
        expect(restoreEvents()).toEqual([])
    })

    it('web download-only: Restore account follows the callout, before the store buttons', async () => {
        setPlatform('web')
        mockServerFetch.mockResolvedValueOnce(answer(200, { restored: true }))
        landing.login.mockRejectedValueOnce(deletedAccount()).mockResolvedValueOnce(undefined)
        renderInShell('landing', <LandingScreen />)
        await tapLogIn(msg('migration.qr.logIn'))

        const notice = await screen.findByTestId('account-deleted')
        expect(notice).toHaveTextContent(RESTORABLE)
        const button = restoreButton()
        expect(notice.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(button.compareDocumentPosition(screen.getByTestId('store-buttons'))).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING
        )

        await tapRestore()
        await waitFor(() => expect(screen.queryByTestId('account-deleted')).toBeNull())
        expect(landing.login).toHaveBeenCalledTimes(2)
    })
})
