jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * AdditionalVerificationView — the "what to expect" screen in front of
 * Bridge's hosted verification (Persona).
 *
 * Persona serves X-Frame-Options: SAMEORIGIN and cannot be embedded, so the
 * handoff opens a real top-level page (native: the in-app browser) — and the
 * tab has to be reserved INSIDE the click, before the ~800ms start-action
 * round-trip, or Safari blocks it. The prep copy exists because Persona keeps
 * no partial progress: a user who leaves mid-check to find a document
 * restarts from step one.
 */
import React from 'react'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { railVerdict } from '@/utils/capability-gate'
import { act, screen, fireEvent, waitFor } from '@testing-library/react'
import { renderWithIntl as render } from '@/test-utils/intl'
import type { NextAction, RailCapability } from '@/types/capabilities'
import { AdditionalVerificationView } from '../AdditionalVerificationView'

const hostedAction: NextAction = {
    key: 'bridge-hosted',
    kind: 'bridge-hosted',
    purpose: 'bridge-additional-verification',
    requirementKey: 'kyc_approval',
}

const mockFetchUser = jest.fn(() => Promise.resolve(null))
const mockStartHosted = jest.fn<Promise<{ url?: string; error?: string }>, []>()
const mockRefreshKyc = jest.fn(() => Promise.resolve({ expedited: true }))
const mockMarkSubmitted = jest.fn()
jest.mock('@/hooks/useSubmissionWindow', () => ({ markSubmitted: () => mockMarkSubmitted() }))
let mockReservedTab: { location: { href: string }; close: jest.Mock; closed: boolean; opener: unknown }
const mockAssignHref = jest.fn()
let mockWindowOpen: jest.SpyInstance

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'user-1' },
            capabilities: mockCapabilityBlock(),
            identityVerification: { status: 'verified' },
        },
        fetchUser: mockFetchUser,
        logoutUser: jest.fn(),
    }),
}))
jest.mock('@/app/actions/sumsub', () => ({
    startHostedVerification: () => mockStartHosted(),
    refreshKycState: () => mockRefreshKyc(),
}))
const mockOpenExternalUrl = jest.fn<Promise<void>, [string]>()
let mockIsCapacitor = false
jest.mock('@/utils/capacitor', () => ({
    isNativeBridge: () => mockIsCapacitor,
    isAndroidNative: () => false,
    isCapacitor: () => false,
    openExternalUrl: (url: string) => mockOpenExternalUrl(url),
}))
const mockBrowserListener = { remove: jest.fn() }
const mockBrowserAddListener = jest.fn<Promise<{ remove: jest.Mock }>, [string, () => void]>(() =>
    Promise.resolve(mockBrowserListener)
)
jest.mock(
    '@capacitor/browser',
    () => ({
        Browser: { addListener: (event: string, cb: () => void) => mockBrowserAddListener(event, cb) },
    }),
    { virtual: true }
)
const mockRouterReplace = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: mockRouterReplace, back: jest.fn() }),
    // NavHeader mounts the maintenance Banner, which reads the pathname
    usePathname: () => '/kyc/additional-verification',
}))
let mockNextActions: NextAction[] = []
let mockRails: RailCapability[] = []
let mockCapabilitiesLoading = false
const mockCapabilityBlock = () => {
    const rails: RailCapability[] = mockRails.length
        ? mockRails
        : mockNextActions.map((action) => ({
              id: 'bridge.sepa_eu',
              provider: 'bridge',
              method: 'SEPA_EU',
              channel: 'bank',
              country: 'EU',
              currency: 'EUR',
              status: action.effectiveDate ? 'enabled' : 'requires-info',
              resolved: { status: action.effectiveDate ? 'enabled' : 'fixable', nextAction: action },
          }))
    const byKey = new Map(mockNextActions.map((action) => [action.key, action]))
    return withFeatureReport(
        {
            rails: rails.map((rail) => ({ ...rail, resolved: railVerdict(rail, byKey) })),
            nextActions: mockNextActions,
            restrictions: [],
        },
        { identity: { status: 'verified' } }
    )
}
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: mockCapabilityBlock(),
        nextActions: mockNextActions,
        rails: mockRails,
        isLoading: mockCapabilitiesLoading,
    }),
}))

const startVerification = () => fireEvent.click(screen.getByRole('button', { name: /i have these, start/i }))

describe('AdditionalVerificationView', () => {
    beforeEach(() => {
        mockNextActions = [hostedAction]
        mockRails = []
        mockCapabilitiesLoading = false
        mockMarkSubmitted.mockClear()
        mockRefreshKyc.mockImplementation(() => Promise.resolve({ expedited: true }))
        mockRouterReplace.mockReset()
        mockFetchUser.mockReset()
        mockFetchUser.mockResolvedValue(null)
        mockRefreshKyc.mockClear()
        mockStartHosted.mockReset()
        mockOpenExternalUrl.mockReset()
        mockOpenExternalUrl.mockResolvedValue(undefined)
        mockIsCapacitor = false
        mockAssignHref.mockReset()
        // jsdom refuses real navigation; capture the same-tab fallback instead.
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: {
                get href() {
                    return 'http://localhost/profile/accounts/additional'
                },
                set href(value: string) {
                    mockAssignHref(value)
                },
            },
        })
        mockBrowserAddListener.mockClear()
        mockBrowserAddListener.mockReturnValue(Promise.resolve(mockBrowserListener))
        mockBrowserListener.remove.mockClear()
        mockReservedTab = { location: { href: '' }, close: jest.fn(), closed: false, opener: {} }
        mockWindowOpen = jest.spyOn(window, 'open').mockReturnValue(mockReservedTab as unknown as Window)
        mockWindowOpen.mockClear()
    })

    it('states the single-session constraint and the documents BEFORE anything is fetched', () => {
        render(<AdditionalVerificationView />)

        expect(screen.getByTestId('hosted-prep-screen')).toHaveAttribute('data-ground', 'pink')
        expect(screen.getByRole('heading', { name: 'Additional verification' })).toBeInTheDocument()
        expect(screen.getByTestId('kyc-prep-single-session')).toHaveTextContent(/start again from the first step/i)
        const checklist = screen.getByTestId('kyc-prep-checklist')
        expect(checklist).toHaveTextContent(/valid photo id/i)
        expect(checklist).toHaveTextContent(/proof of address/i)
        expect(screen.getByTestId('kyc-prep-single-session')).toHaveTextContent(/usually takes a few minutes/i)
        // the duration lives in the callout, with the reviewer caveat Hugo
        // asked back (FEEDBACK #55): a reviewed check takes days, not minutes
        expect(screen.getByTestId('kyc-prep-single-session')).toHaveTextContent(/1 to 3 business days/i)
        expect(checklist).not.toHaveTextContent(/how long|5 minutes/i)
        expect(mockStartHosted).not.toHaveBeenCalled()
        expect(mockWindowOpen).not.toHaveBeenCalled()
    })

    it('the warning comes before the document list, so it is read before the pinned start button is tapped', () => {
        render(<AdditionalVerificationView />)

        const checklist = screen.getByTestId('kyc-prep-checklist')
        const warning = screen.getByTestId('kyc-prep-single-session')
        const items = [...checklist.children]
        expect(items.indexOf(warning)).toBeLessThan(items.findIndex((el) => /valid photo id/i.test(el.textContent!)))
    })

    it('reserves a tab IN the click, then navigates it — never an iframe', async () => {
        // bridge.withpersona.com sends X-Frame-Options: SAMEORIGIN — embedding
        // it rendered "refused to connect" for every user in prod. And the tab
        // must be reserved inside the user gesture: after the ~800ms
        // start-action round-trip, window.open() is popup-blocked on Safari.
        let resolveUrl: (v: { url: string }) => void = () => {}
        mockStartHosted.mockReturnValue(new Promise((r) => (resolveUrl = r)))
        render(<AdditionalVerificationView />)

        startVerification()
        // Reserved synchronously, BEFORE the URL exists.
        expect(mockWindowOpen).toHaveBeenCalledWith('', '_blank')
        expect(mockReservedTab.location.href).toBe('')

        resolveUrl({ url: 'https://bridge.withpersona.com/verify?x=1' })
        await waitFor(() => expect(mockReservedTab.location.href).toBe('https://bridge.withpersona.com/verify?x=1'))
        expect(document.querySelector('iframe')).toBeNull()
        expect(mockReservedTab.close).not.toHaveBeenCalled()
    })

    it('a blocked pop-up falls back to same-tab navigation', async () => {
        // A post-await window.open would be blocked and its null return is
        // unobservable; same-tab navigation is never gesture-gated.
        mockWindowOpen.mockReturnValue(null)
        mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
        render(<AdditionalVerificationView />)

        startVerification()
        await waitFor(() => expect(mockAssignHref).toHaveBeenCalledWith('https://bridge.withpersona.com/verify?x=1'))
        expect(mockOpenExternalUrl).not.toHaveBeenCalled()
    })

    it('a REJECTED start-action closes the tab and unsticks the button (transport-layer failure)', async () => {
        // The action body catches its own errors, but the server action itself
        // can reject — dropped network, or a deploy invalidating the action id.
        mockStartHosted.mockRejectedValue(new Error('Failed to find Server Action'))
        render(<AdditionalVerificationView />)

        startVerification()
        expect(await screen.findByText(/couldn't start the verification/i)).toBeInTheDocument()
        expect(mockReservedTab.close).toHaveBeenCalledTimes(1)
        // Not stranded on "Loading..." — the button is tappable again.
        expect(screen.getByRole('button', { name: /i have these, start/i })).toBeEnabled()
        expect(mockAssignHref).not.toHaveBeenCalled()
    })

    it('a tab closed mid-fetch falls back instead of silently navigating a dead window', async () => {
        mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
        mockReservedTab.closed = true
        render(<AdditionalVerificationView />)

        startVerification()
        await waitFor(() => expect(mockAssignHref).toHaveBeenCalledWith('https://bridge.withpersona.com/verify?x=1'))
        expect(mockReservedTab.location.href).toBe('')
        expect(mockReservedTab.close).toHaveBeenCalled()
    })

    it('severs window.opener on the reserved tab (reverse tabnabbing)', () => {
        mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
        render(<AdditionalVerificationView />)

        startVerification()
        expect(mockReservedTab.opener).toBeNull()
    })

    it('native (Capacitor) skips the tab reservation and uses the in-app browser', async () => {
        mockIsCapacitor = true
        mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
        render(<AdditionalVerificationView />)

        startVerification()
        await waitFor(() =>
            expect(mockOpenExternalUrl).toHaveBeenCalledWith('https://bridge.withpersona.com/verify?x=1')
        )
        expect(mockWindowOpen).not.toHaveBeenCalled()
    })

    it('native waits on the in-app browser close event, not visibilitychange', async () => {
        mockIsCapacitor = true
        mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
        render(<AdditionalVerificationView />)

        startVerification()
        await waitFor(() =>
            expect(mockBrowserAddListener).toHaveBeenCalledWith('browserFinished', expect.any(Function))
        )

        // Android WebViews may never fire visibilitychange on resume.
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        expect(mockFetchUser).not.toHaveBeenCalled()

        const onFinished = mockBrowserAddListener.mock.calls[0][1]
        onFinished()
        await waitFor(() => expect(mockFetchUser).toHaveBeenCalled())
        // the return also asks the API to re-read the provider (settle window)
        await waitFor(() => expect(mockRefreshKyc).toHaveBeenCalledTimes(1))
    })

    it('closes the reserved tab when the hosted URL never arrives', async () => {
        mockStartHosted.mockResolvedValue({ error: 'Action not allowed for this user' })
        render(<AdditionalVerificationView />)

        startVerification()
        expect(await screen.findByText(/couldn't start the verification/i)).toBeInTheDocument()
        await waitFor(() => expect(mockReservedTab.close).toHaveBeenCalledTimes(1))
    })

    it('start-action failure surfaces FRIENDLY copy (never the raw server error) and resyncs the user', async () => {
        mockStartHosted.mockResolvedValue({ error: 'Action not allowed for this user' })
        render(<AdditionalVerificationView />)

        startVerification()
        expect(await screen.findByText(/couldn't start the verification/i)).toBeInTheDocument()
        expect(screen.queryByText('Action not allowed for this user')).not.toBeInTheDocument()
        expect(mockOpenExternalUrl).not.toHaveBeenCalled()
        expect(mockFetchUser).toHaveBeenCalledTimes(1)
    })

    it('refetches the user when they come back to the app (nothing polls a requires-info rail)', async () => {
        mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
        render(<AdditionalVerificationView />)

        startVerification()
        await waitFor(() => expect(mockReservedTab.location.href).toContain('withpersona'))
        expect(mockFetchUser).not.toHaveBeenCalled()

        // Leaving the app fires visibilitychange too — only the return refetches.
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        expect(mockFetchUser).not.toHaveBeenCalled()

        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        await waitFor(() => expect(mockFetchUser).toHaveBeenCalled())
        await waitFor(() => expect(mockRefreshKyc).toHaveBeenCalledTimes(1))

        // NOT one-shot: a later switch-back refetches again — inside the open
        // settle window it does not open a second one.
        const fetches = mockFetchUser.mock.calls.length
        document.dispatchEvent(new Event('visibilitychange'))
        await waitFor(() => expect(mockFetchUser.mock.calls.length).toBeGreaterThan(fetches))
        expect(mockRefreshKyc).toHaveBeenCalledTimes(1)
    })

    it('when the app collects the item itself, the screen points at the upload, not at "done"', () => {
        // The hosted task stands down beside a Sumsub step (selectBridgeTasks);
        // a deep link here must not read "nothing left to do" to a user whose
        // rail is still blocked on a document.
        mockNextActions = [{ key: 'sumsub:proof_of_address', kind: 'sumsub', purpose: 'unlock-bridge' }, hostedAction]
        mockRails = [
            {
                id: 'bridge.sepa_eu',
                provider: 'bridge',
                method: 'SEPA_EU',
                channel: 'bank',
                country: 'EU',
                currency: 'EUR',
                status: 'requires-info',
                blockingActions: ['sumsub:proof_of_address'],
            },
        ]
        render(<AdditionalVerificationView />)
        expect(screen.getByTestId('hosted-task-native-instead')).toHaveTextContent(/upload the document in the app/i)
        expect(screen.queryByTestId('hosted-task-done')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /go to verification/i }))
        expect(mockRouterReplace).toHaveBeenCalledWith('/settings/verification?verification=accounts')
    })

    describe('the selfie Bridge takes in place of the proof of address (TASK-25642)', () => {
        const selfieAction: NextAction = {
            key: 'bridge-hosted',
            kind: 'bridge-hosted',
            purpose: 'bridge-hosted-selfie',
            requirementKey: 'selfie_verification',
            currency: 'EUR',
        }
        const poaRail: RailCapability = {
            id: 'bridge.sepa_eu',
            provider: 'bridge',
            method: 'SEPA_EU',
            channel: 'bank',
            country: 'EU',
            currency: 'EUR',
            status: 'requires-info',
            blockingActions: ['sumsub:proof_of_address'],
        }
        beforeEach(() => {
            mockNextActions = [
                {
                    key: 'sumsub:proof_of_address',
                    kind: 'sumsub',
                    purpose: 'unlock-bridge',
                    levelKey: 'proof_of_address',
                },
                selfieAction,
            ]
            mockRails = [poaRail]
        })

        it('beside the upload, offers the selfie on the provider page with a return hint and asks for nothing else', () => {
            render(<AdditionalVerificationView />)
            expect(screen.getByTestId('hosted-prep-screen')).toHaveAttribute('data-ground', 'pink')
            expect(screen.getByRole('heading', { name: 'Take a quick selfie' })).toBeInTheDocument()
            expect(screen.queryByTestId('hosted-task-native-instead')).not.toBeInTheDocument()
            expect(
                screen.getByText(/our provider accepts a selfie on its page in place of the proof of address/i)
            ).toBeInTheDocument()
            expect(screen.getByTestId('hosted-selfie-return-hint')).toHaveTextContent(
                /close the browser page to return to peanut/i
            )
            // the selfie replaces the document: no proof of address and no ID on the list
            expect(screen.getByText('Live photo')).toBeInTheDocument()
            expect(screen.queryByText('Proof of address')).not.toBeInTheDocument()
            expect(screen.queryByText('Valid photo ID')).not.toBeInTheDocument()
            // nothing to look for, so no warning about stepping away to find a document
            expect(screen.queryByTestId('kyc-prep-single-session')).not.toBeInTheDocument()
            expect(screen.queryByRole('button', { name: /i have these, start/i })).not.toBeInTheDocument()
            expect(screen.getByRole('button', { name: 'Continue verification' })).toBeEnabled()
        })

        it('shows Selfie received while Bridge is still reviewing after the selfie task clears', () => {
            const { rerender } = render(<AdditionalVerificationView />)
            mockNextActions = []
            mockRails = [
                {
                    id: 'bridge.sepa_eu',
                    provider: 'bridge',
                    method: 'SEPA_EU',
                    channel: 'bank',
                    country: 'EU',
                    currency: 'EUR',
                    status: 'pending',
                },
            ]
            rerender(<AdditionalVerificationView />)
            const card = screen.getByTestId('hosted-task-done')
            expect(card).toHaveAttribute('data-state', 'selfieInReview')
            expect(card).toHaveTextContent('Selfie received')
            expect(card).toHaveTextContent(/our provider is reviewing your request/i)
            expect(card).not.toHaveTextContent(/nothing left to do here/i)
        })

        it('shows Bank accounts available and routes to /add-money when Bridge approved', () => {
            mockNextActions = []
            mockRails = [
                {
                    id: 'bridge.sepa_eu',
                    provider: 'bridge',
                    method: 'SEPA_EU',
                    channel: 'bank',
                    country: 'EU',
                    currency: 'EUR',
                    status: 'enabled',
                },
            ]
            render(<AdditionalVerificationView />)
            const card = screen.getByTestId('hosted-task-done')
            expect(card).toHaveAttribute('data-state', 'ready')
            expect(card).toHaveTextContent('Bank accounts available')
            fireEvent.click(screen.getByRole('button', { name: 'Open an account' }))
            expect(mockRouterReplace).toHaveBeenCalledWith('/add-money')
        })

        it('starts the hosted check, which the API opens on the dedicated link', async () => {
            mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
            render(<AdditionalVerificationView />)
            await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue verification' })))
            expect(mockStartHosted).toHaveBeenCalledTimes(1)
        })
    })

    it('coming back holds the CTA while the provider is asked, and the task clearing ends it', async () => {
        jest.useFakeTimers()
        try {
            mockIsCapacitor = true
            mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
            const { rerender } = render(<AdditionalVerificationView />)

            startVerification()
            await waitFor(() =>
                expect(mockBrowserAddListener).toHaveBeenCalledWith('browserFinished', expect.any(Function))
            )
            const onFinished = mockBrowserAddListener.mock.calls[0][1]
            await act(async () => {
                onFinished()
            })
            expect(screen.getByTestId('hosted-settling')).toBeInTheDocument()
            expect(screen.getByRole('button', { name: /i have these, start/i })).toBeDisabled()
            expect(mockRefreshKyc).toHaveBeenCalledTimes(1)

            expect(mockMarkSubmitted).toHaveBeenCalledTimes(1)
            // the second nudge lands at 20s while the task is still pending
            await act(async () => {
                jest.advanceTimersByTime(20_000)
            })
            expect(mockRefreshKyc).toHaveBeenCalledTimes(2)
            expect(mockMarkSubmitted).toHaveBeenCalledTimes(2)

            // the task clears → the window closes, the done state shows
            mockNextActions = []
            rerender(<AdditionalVerificationView />)
            expect(await screen.findByTestId('hosted-task-done')).toBeInTheDocument()
            expect(screen.queryByTestId('hosted-settling')).not.toBeInTheDocument()
            await act(async () => {
                jest.advanceTimersByTime(10_000)
            })
            expect(mockRefreshKyc).toHaveBeenCalledTimes(2)
        } finally {
            jest.useRealTimers()
        }
    })

    it('a settle window that ends with the task still pending says so and re-enables the CTA', async () => {
        jest.useFakeTimers()
        try {
            mockIsCapacitor = true
            mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
            render(<AdditionalVerificationView />)

            startVerification()
            await waitFor(() =>
                expect(mockBrowserAddListener).toHaveBeenCalledWith('browserFinished', expect.any(Function))
            )
            await act(async () => {
                mockBrowserAddListener.mock.calls[0][1]()
            })
            expect(screen.getByTestId('hosted-settling')).toBeInTheDocument()

            await act(async () => {
                jest.advanceTimersByTime(61_000)
            })
            expect(screen.queryByTestId('hosted-settling')).not.toBeInTheDocument()
            expect(screen.getByTestId('hosted-still-pending')).toHaveTextContent(/nothing more to do/i)
            expect(screen.getByRole('button', { name: /i have these, start/i })).toBeEnabled()
        } finally {
            jest.useRealTimers()
        }
    })

    it('replaces the CTA with a done state once the task clears — the ONLY success signal', async () => {
        // Nothing polls a requires-info rail, so the refetch on return from the
        // vendor is what clears the task. The card this replaced got the exit
        // for free by unmounting; a route has to say something, or the user
        // sits on a CTA whose only outcome is a 403.
        const { rerender } = render(<AdditionalVerificationView />)
        expect(screen.getByRole('button', { name: /i have these, start/i })).toBeInTheDocument()

        mockNextActions = []
        rerender(<AdditionalVerificationView />)

        expect(await screen.findByTestId('hosted-task-done')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /i have these, start/i })).not.toBeInTheDocument()
    })

    it('a bad poll tick swaps the panel back, and never navigates the reader away', async () => {
        // useUserAutoRefresh polls every 4s for anyone with a pending rail and
        // nextActions re-derives on each read. Deciding whether a missing task
        // is real would mean guessing; showing it in place costs nothing when a
        // later tick puts the task back, so nothing here is a navigation.
        const { rerender } = render(<AdditionalVerificationView />)

        mockNextActions = []
        rerender(<AdditionalVerificationView />)
        expect(await screen.findByTestId('hosted-task-done')).toBeInTheDocument()

        mockNextActions = [hostedAction]
        rerender(<AdditionalVerificationView />)
        expect(await screen.findByRole('button', { name: /i have these, start/i })).toBeInTheDocument()
        expect(mockRouterReplace).not.toHaveBeenCalled()
    })

    it('an in-flight capability read shows the prep screen, not the done state', () => {
        // nextActions reads empty until the user query lands. Treating that as
        // "done" would flash the wrong panel at everyone opening the screen.
        mockNextActions = []
        mockCapabilitiesLoading = true
        render(<AdditionalVerificationView />)

        expect(screen.queryByTestId('hosted-task-done')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: /i have these, start/i })).toBeEnabled()
    })

    it('an ADVISORY task does not tell the user their working transfers are blocked', () => {
        // A future-dated action means those rails still work today.
        mockNextActions = [{ ...hostedAction, effectiveDate: '2099-01-01T00:00:00.000Z' }]
        render(<AdditionalVerificationView />)

        expect(screen.getByText(/keep your bank transfers working/i)).toBeInTheDocument()
        expect(screen.queryByText(/before your bank transfers work/i)).not.toBeInTheDocument()
    })

    it('announces a launch failure to screen readers instead of leaving focus on a dead CTA', async () => {
        mockStartHosted.mockResolvedValue({ error: 'Action not allowed for this user' })
        render(<AdditionalVerificationView />)

        startVerification()
        // Scoped by testid, not by role: the single-session banner is an
        // `attention` Callout, which the DS also gives role="alert".
        const alert = await screen.findByTestId('hosted-start-error')
        expect(alert).toHaveAttribute('role', 'alert')
        expect(alert).toHaveTextContent(/couldn't start the verification/i)
    })

    it('a BFCache restore refetches — refetchOnWindowFocus would be skipped as fresh', async () => {
        // The same-tab fallback navigates this tab away without arming the
        // return listener, and Back can restore the page without re-running a
        // single effect. The user query has staleTime 5m, so TanStack's focus
        // refetch is a no-op; only an explicit refetch sees the cleared task.
        mockWindowOpen.mockReturnValue(null)
        mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
        render(<AdditionalVerificationView />)

        startVerification()
        await waitFor(() => expect(mockAssignHref).toHaveBeenCalled())
        expect(mockFetchUser).not.toHaveBeenCalled()

        const restore = new Event('pageshow') as PageTransitionEvent
        Object.defineProperty(restore, 'persisted', { value: true })
        window.dispatchEvent(restore)
        await waitFor(() => expect(mockFetchUser).toHaveBeenCalled())
        await waitFor(() => expect(mockRefreshKyc).toHaveBeenCalledTimes(1))
    })

    it('a fresh (non-BFCache) pageshow does not refetch', () => {
        render(<AdditionalVerificationView />)

        const firstLoad = new Event('pageshow') as PageTransitionEvent
        Object.defineProperty(firstLoad, 'persisted', { value: false })
        window.dispatchEvent(firstLoad)
        expect(mockFetchUser).not.toHaveBeenCalled()
    })

    it('a browserFinished listener resolving AFTER cleanup removes itself', async () => {
        mockIsCapacitor = true
        mockStartHosted.mockResolvedValue({ url: 'https://bridge.withpersona.com/verify?x=1' })
        // Registration still in flight when the screen goes away.
        let resolveListener: (v: { remove: jest.Mock }) => void = () => {}
        mockBrowserAddListener.mockReturnValue(new Promise((r) => (resolveListener = r)))
        const { unmount } = render(<AdditionalVerificationView />)

        startVerification()
        await waitFor(() => expect(mockBrowserAddListener).toHaveBeenCalled())
        unmount()

        resolveListener(mockBrowserListener)
        await waitFor(() => expect(mockBrowserListener.remove).toHaveBeenCalledTimes(1))
    })
})
