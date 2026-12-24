jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

// deferred-deep-link wiring in useNativeAppLinks: the restored dest must land
// unless a real deep link actually navigated — this is the only place that
// happens, so it needs its own coverage (the pure payload logic is tested in
// deferred-link.test.ts).
import { act, renderHook, waitFor } from '@testing-library/react'
import { focusManager } from '@tanstack/react-query'
import { useConnectivity } from '../useConnectivity'
import { __resetConnectivityForTests, getConnectivityGeneration, reportNetworkError } from '@/utils/connectivity'
import { useNativeAppLinks } from '../useNativeAppLinks'
import { applyDeferredPayload, parseDeferredPayload, restoreDeferredContext } from '@/utils/deferred-link'
import { markDeepLinkNavigated, resetDeepLinkStateForTests } from '@/utils/deep-link-state'
import { getOneSignalAdapter } from '@/services/onesignal'
import { BASE_URL } from '@/constants/general.consts'
import { App } from '@capacitor/app'
import { registerBackHandler, resetBackHandlersForTests } from '@/utils/back-handler'
import { stashInvite } from '@/utils/invite-stash'
import { setSessionVerified } from '@/utils/verified-session'
import { EInviteType } from '@/services/services.types'

const push = jest.fn()
const back = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push, back }),
}))

jest.mock('@sentry/nextjs', () => ({ captureMessage: jest.fn() }))

const capture = jest.fn()
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: (...a: unknown[]) => capture(...a) } }))

const mockQueuePendingBadgeCampaigns = jest.fn()
jest.mock('@/components/Invites/badge-campaign-context', () => ({
    badgeCampaignsFromSearchParams: (params: URLSearchParams) => params.getAll('badge_campaign'),
    queuePendingBadgeCampaigns: (...args: unknown[]) => mockQueuePendingBadgeCampaigns(...args),
}))
jest.mock('@/utils/invite-stash', () => ({ stashInvite: jest.fn() }))

jest.mock('@/utils/capacitor', () => ({
    isCapacitor: jest.fn(() => true),
    getPlatform: jest.fn(() => 'android-native'),
    openExternalUrl: jest.fn(() => Promise.resolve()),
    closeInAppBrowser: jest.fn(() => Promise.resolve()),
    markInAppBrowserClosed: jest.fn(),
}))

const mockOnNotificationClick = jest.fn(() => () => {})
const mockOnNotificationReceived = jest.fn((_listener: () => void) => () => {})
const mockAdapterInit = jest.fn(() => Promise.resolve())
jest.mock('@/services/onesignal', () => ({
    getOneSignalAdapter: jest.fn(() =>
        Promise.resolve({
            init: mockAdapterInit,
            onNotificationClick: mockOnNotificationClick,
            onNotificationReceived: mockOnNotificationReceived,
        })
    ),
}))

let launchUrl: string | undefined
jest.mock('@capacitor/app', () => ({
    App: {
        getLaunchUrl: jest.fn(() => Promise.resolve(launchUrl ? { url: launchUrl } : undefined)),
        addListener: jest.fn(() => Promise.resolve({ remove: jest.fn() })),
        minimizeApp: jest.fn(),
    },
}))

jest.mock('@/utils/deferred-link', () => ({
    restoreDeferredContext: jest.fn(() => Promise.resolve(null)),
    parseDeferredPayload: jest.fn(() => null),
    applyDeferredPayload: jest.fn(() => ({ dest: null, locale: null })),
}))

const mockHasNativeSession = jest.fn(() => Promise.resolve(false))
jest.mock('@/utils/auth-token', () => ({
    hasNativeSession: () => mockHasNativeSession(),
    getClearEpoch: () => 0,
}))

const mockSendMarketingQrAppOpening = jest.fn()
jest.mock('@/features/marketing-qr/appOpening', () => ({
    sendMarketingQrAppOpening: (...args: unknown[]) => mockSendMarketingQrAppOpening(...args),
}))

const mockRestore = restoreDeferredContext as jest.MockedFunction<typeof restoreDeferredContext>
const mockParseDeferredPayload = parseDeferredPayload as jest.MockedFunction<typeof parseDeferredPayload>
const mockApplyDeferredPayload = applyDeferredPayload as jest.MockedFunction<typeof applyDeferredPayload>

beforeEach(() => {
    jest.clearAllMocks()
    __resetConnectivityForTests()
    launchUrl = undefined
    mockHasNativeSession.mockReset()
    mockHasNativeSession.mockResolvedValue(false)
    setSessionVerified(false)
    // Module state + the launch-url guard outlive a test: without these resets
    // an earlier test's navigation suppresses the next test's launch dispatch.
    resetDeepLinkStateForTests()
    resetBackHandlersForTests()
    sessionStorage.clear()
    mockParseDeferredPayload.mockReturnValue(null)
    mockApplyDeferredPayload.mockReturnValue({ dest: null, locale: null })
})

describe('app-entry gateway', () => {
    it('routes a tracked home entry through bootstrap before generic deferred application', async () => {
        launchUrl = 'https://peanut.me/home?app_entry=1&tl=alice&acq_invite=alice'
        mockParseDeferredPayload.mockReturnValue({ invite: 'mallory', dest: '/send' })
        renderHook(() => useNativeAppLinks())
        await waitFor(() => expect(push).toHaveBeenCalledWith('/app?tl=alice&acq_invite=alice'))
        expect(mockParseDeferredPayload).not.toHaveBeenCalled()
        expect(mockApplyDeferredPayload).not.toHaveBeenCalled()
    })

    it('applies a QR handoff and opens its destination without visiting /app', async () => {
        launchUrl = 'https://peanut.me/home?app_entry=1&pnutdl=1&badge_campaign=door&dest=%2Fcard'
        const payload = { badgeCampaigns: ['door'], dest: '/card' }
        mockParseDeferredPayload.mockReturnValue(payload)
        mockApplyDeferredPayload.mockReturnValue({ dest: '/card', locale: null })

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/card'))
        expect(mockParseDeferredPayload).toHaveBeenCalledWith('?pnutdl=1&dest=%2Fcard&badge_campaign=door')
        expect(mockApplyDeferredPayload).toHaveBeenCalledWith(payload)
        expect(push).not.toHaveBeenCalledWith(expect.stringContaining('/app'))
    })

    it('reads only allowlisted, unrepeated hand-off fields from a QR link', async () => {
        launchUrl = 'https://peanut.me/home?app_entry=1&pnutdl=1&invite=alice&invite=mallory&fbclid=FB1&dest=%2Fcard'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/home'))
        expect(mockParseDeferredPayload).toHaveBeenCalledWith('?pnutdl=1&dest=%2Fcard')
    })

    it('opens ordinary home when a generic QR has no deferred payload', async () => {
        launchUrl = 'https://peanut.me/home?app_entry=1'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/home'))
        expect(mockApplyDeferredPayload).not.toHaveBeenCalled()
    })
})

describe('landing-page QR opened in the app', () => {
    it('records the opening once and opens home', async () => {
        launchUrl = 'https://peanut.me/home?mqr=home-hero-en&s=twitter&m=social&c=qr-test&o=current_url'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/home/)))
        expect(mockSendMarketingQrAppOpening).toHaveBeenCalledTimes(1)
        expect((mockSendMarketingQrAppOpening.mock.calls[0][0] as URL).href).toBe(launchUrl)
    })
})

describe('useNativeAppLinks deferred restore wiring', () => {
    it('pushes the restored dest when there is no launch url', async () => {
        mockRestore.mockResolvedValue({ dest: '/claim?x=1', locale: null })

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/claim?x=1'))
    })

    it('yields the landing to a deep link that actually navigated', async () => {
        launchUrl = 'https://peanut.me/home'
        mockRestore.mockResolvedValue({ dest: '/claim?x=1', locale: null })

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(mockRestore).toHaveBeenCalled())
        await waitFor(() => expect(push).toHaveBeenCalledWith('/home'))
        expect(push).not.toHaveBeenCalledWith('/claim?x=1')
    })

    it('still pushes the restored dest when the launch url was rejected (off-host)', async () => {
        launchUrl = 'https://evil.com/x'
        mockRestore.mockResolvedValue({ dest: '/claim?x=1', locale: null })

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/claim?x=1'))
    })

    it('drops the dest when the restore resolves late (user already mid-flow), cookies still applied upstream', async () => {
        let fakeNow = 1_000
        const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow)
        mockRestore.mockImplementation(() => {
            // e.g. the paste prompt sat unanswered for 20s before the user allowed it
            fakeNow += 20_000
            return Promise.resolve({ dest: '/claim?x=1', locale: null })
        })

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(mockRestore).toHaveBeenCalled())
        await new Promise((r) => setTimeout(r, 0))
        expect(push).not.toHaveBeenCalledWith('/claim?x=1')
        nowSpy.mockRestore()
    })

    it('a restore failure never breaks the rest of init', async () => {
        mockRestore.mockRejectedValue(new Error('boom'))

        renderHook(() => useNativeAppLinks())

        // push-tap routing registers after the restore block — it must still run
        const mockAdapter = getOneSignalAdapter as jest.MockedFunction<typeof getOneSignalAdapter>
        await waitFor(() => expect(mockAdapter).toHaveBeenCalled())
        expect(push).not.toHaveBeenCalled()
    })
})

describe('hardware back button', () => {
    type BackButtonCallback = (event: { canGoBack: boolean }) => void

    const getBackButtonCallback = async (): Promise<BackButtonCallback> => {
        const addListener = App.addListener as jest.Mock
        await waitFor(() => expect(addListener.mock.calls.some(([name]) => name === 'backButton')).toBe(true))
        return addListener.mock.calls.find(([name]) => name === 'backButton')![1]
    }

    it('lets a registered handler consume the press before any navigation', async () => {
        renderHook(() => useNativeAppLinks())
        const onBack = await getBackButtonCallback()
        const handler = jest.fn(() => true)
        registerBackHandler(handler)

        onBack({ canGoBack: true })

        expect(handler).toHaveBeenCalledTimes(1)
        expect(back).not.toHaveBeenCalled()
        expect(App.minimizeApp).not.toHaveBeenCalled()
    })

    it('walks history when nothing consumed the press and there is history', async () => {
        renderHook(() => useNativeAppLinks())
        const onBack = await getBackButtonCallback()
        registerBackHandler(() => false)

        onBack({ canGoBack: true })

        expect(back).toHaveBeenCalledTimes(1)
        expect(App.minimizeApp).not.toHaveBeenCalled()
    })

    it('minimizes the app when nothing consumed the press and there is no history', async () => {
        renderHook(() => useNativeAppLinks())
        const onBack = await getBackButtonCallback()

        onBack({ canGoBack: false })

        expect(back).not.toHaveBeenCalled()
        expect(App.minimizeApp).toHaveBeenCalledTimes(1)
    })
})

describe('notification unread refresh', () => {
    it('refreshes consumers when the native app resumes', async () => {
        const onUpdated = jest.fn()
        window.addEventListener('notifications:updated', onUpdated)
        renderHook(() => useNativeAppLinks())

        const addListener = App.addListener as jest.Mock
        await waitFor(() => expect(addListener.mock.calls.some(([name]) => name === 'appStateChange')).toBe(true))
        const onAppStateChange = addListener.mock.calls.find(([name]) => name === 'appStateChange')![1]

        onAppStateChange({ isActive: false })
        expect(onUpdated).not.toHaveBeenCalled()
        onAppStateChange({ isActive: true })
        expect(onUpdated).toHaveBeenCalledTimes(1)

        window.removeEventListener('notifications:updated', onUpdated)
    })

    it('refreshes consumers when a push arrives while the app remains foregrounded, then rechecks once', async () => {
        const onUpdated = jest.fn()
        window.addEventListener('notifications:updated', onUpdated)
        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(mockOnNotificationReceived).toHaveBeenCalled())
        const onReceived = mockOnNotificationReceived.mock.calls[0][0]

        jest.useFakeTimers()
        try {
            onReceived()
            expect(onUpdated).toHaveBeenCalledTimes(1)

            // The dispatcher writes the in-app unread row in parallel with the
            // push send, so the immediate refresh can read zero. The bounded
            // recheck is what closes that race — pin it.
            jest.advanceTimersByTime(2_500)
            expect(onUpdated).toHaveBeenCalledTimes(2)
        } finally {
            jest.useRealTimers()
            window.removeEventListener('notifications:updated', onUpdated)
        }
    })

    it('drives adapter init so delivery events fire in sessions that never mount useNotifications', async () => {
        renderHook(() => useNativeAppLinks())
        await waitFor(() => expect(mockAdapterInit).toHaveBeenCalledTimes(1))
    })
})

describe('launch-url replay guard', () => {
    it('stashes the inviter of an opened invite link as a deep link, the strongest hand-off', async () => {
        launchUrl = 'https://peanut.me/invite?code=Alice'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/setup?step=signup&code=Alice'))
        expect(stashInvite).toHaveBeenCalledWith('alice', EInviteType.DIRECT, 'deep_link')
    })

    it('stashes a legacy badge code with an underscore from an opened invite link', async () => {
        launchUrl = 'https://peanut.me/invite?code=touched_grass'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/setup?step=signup&code=touched_grass'))
        expect(stashInvite).toHaveBeenCalledWith('touched_grass', EInviteType.DIRECT, 'deep_link')
    })

    it('stashes no inviter from an invite link whose code is not an invite code', async () => {
        launchUrl = 'https://peanut.me/invite?code=alice%40example.com'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalled())
        expect(stashInvite).not.toHaveBeenCalled()
    })

    it('queues an invite badge campaign before routing into native setup', async () => {
        launchUrl = 'https://peanut.me/invite?code=alice&badge_campaign=bug_whisperer'

        renderHook(() => useNativeAppLinks())

        await waitFor(() =>
            expect(push).toHaveBeenCalledWith('/setup?step=signup&code=alice&badge_campaign=bug_whisperer')
        )
        expect(mockQueuePendingBadgeCampaigns).toHaveBeenCalledTimes(1)
        expect(mockQueuePendingBadgeCampaigns).toHaveBeenCalledWith(['bug_whisperer'], 30)
    })

    // PostHog 01a27027: verified signed-in user opening an invite link must not bounce
    // through /setup or stash the invite (which triggered invite_accept_failed 400).
    it('routes a verified signed-in invite directly to /home without stashing', async () => {
        setSessionVerified(true)
        launchUrl = 'https://peanut.me/invite?code=alice'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/home'))
        expect(push).not.toHaveBeenCalledWith(expect.stringContaining('/setup'))
        expect(stashInvite).not.toHaveBeenCalled()
    })

    // PostHog 01a27297: verified signed-in user tapping their own shared invite link (app_url_open)
    // must land on /home directly without bouncing through /setup or stashing the self-invite.
    it('routes a verified signed-in warm-start self-invite directly to /home without stashing', async () => {
        setSessionVerified(true)
        renderHook(() => useNativeAppLinks())

        const addListener = App.addListener as jest.Mock
        await waitFor(() => expect(addListener.mock.calls.some(([name]) => name === 'appUrlOpen')).toBe(true))
        const onAppUrlOpen = addListener.mock.calls.find(([name]) => name === 'appUrlOpen')![1] as (e: {
            url: string
        }) => void

        act(() => onAppUrlOpen({ url: 'https://peanut.me/invite?code=selfuser' }))

        await waitFor(() => expect(push).toHaveBeenCalledWith('/home'))
        expect(push).not.toHaveBeenCalledWith(expect.stringContaining('/setup'))
        expect(stashInvite).not.toHaveBeenCalled()
    })

    it('preserves ?code= into /setup when a stored native token has not been verified (e.g. expired session)', async () => {
        // storage holds a token, but /users/me has not accepted it yet (cold start or expired jwt):
        // do not drop the invite code by jumping to /home, and do not pre-stash before /users/me settles
        mockHasNativeSession.mockResolvedValue(true)
        setSessionVerified(false)
        launchUrl = 'https://peanut.me/invite?code=alice'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/setup?step=signup&code=alice'))
        expect(stashInvite).not.toHaveBeenCalled()
    })

    it('honours a safe redirect_uri on an invite link for a verified signed-in user without stashing', async () => {
        setSessionVerified(true)
        launchUrl = 'https://peanut.me/invite?code=alice&redirect_uri=%2Frewards'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/rewards'))
        expect(stashInvite).not.toHaveBeenCalled()
    })

    it('opens home when an invite link names a path that the native shell reserves', async () => {
        setSessionVerified(true)
        launchUrl = 'https://peanut.me/invite?code=alice&redirect_uri=%2F_capacitor_internal_%2Fpage'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/home'))
        expect(push).toHaveBeenCalledTimes(1)
    })

    it('settles badge campaigns for a verified signed-in invite without stashing or forwarding code', async () => {
        setSessionVerified(true)
        launchUrl = 'https://peanut.me/invite?code=alice&badge_campaign=bug_whisperer'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/setup?badge_campaign=bug_whisperer'))
        expect(mockQueuePendingBadgeCampaigns).toHaveBeenCalledWith(['bug_whisperer'], 30)
        expect(stashInvite).not.toHaveBeenCalled()
    })

    it('stamps the launch url even when RootRedirect already routed it, so a webview reload cannot replay it', async () => {
        launchUrl = 'https://peanut.me/claim?i=abc'
        // RootRedirect recovered the same URL from location on the full-document load
        markDeepLinkNavigated()

        const first = renderHook(() => useNativeAppLinks())
        await waitFor(() => expect(getOneSignalAdapter).toHaveBeenCalled())
        expect(push).not.toHaveBeenCalled()
        first.unmount()

        // logout / hard-nav fallback: same process, fresh module state,
        // getLaunchUrl still returns the original URL
        resetDeepLinkStateForTests()
        jest.clearAllMocks()

        renderHook(() => useNativeAppLinks())
        await waitFor(() => expect(getOneSignalAdapter).toHaveBeenCalled())
        expect(push).not.toHaveBeenCalled()
    })

    it('still dispatches a launch url that nothing has handled', async () => {
        launchUrl = 'https://peanut.me/claim?i=unhandled'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(push).toHaveBeenCalledWith('/claim?i=unhandled'))
    })
})

describe('document click interceptor', () => {
    const { openExternalUrl } = jest.requireMock('@/utils/capacitor')

    const clickAnchor = (attrs: Record<string, string>) => {
        const a = document.createElement('a')
        Object.entries(attrs).forEach(([k, v]) => a.setAttribute(k, v))
        a.textContent = 'link'
        document.body.appendChild(a)
        const event = new MouseEvent('click', { bubbles: true, cancelable: true })
        a.dispatchEvent(event)
        a.remove()
        return event
    }

    it('opens a legacy /shhhhh link in the in-app browser, where the web redirects it to the card LP', async () => {
        renderHook(() => useNativeAppLinks())
        const event = clickAnchor({ href: '/shhhhh' })
        expect(event.defaultPrevented).toBe(true)
        expect(openExternalUrl).toHaveBeenCalledWith(`${BASE_URL}/shhhhh`)
    })

    it('opens a web-only relative href in the in-app browser instead of client-navigating', async () => {
        renderHook(() => useNativeAppLinks())
        const event = clickAnchor({ href: '/en/help/fees-pricing' })
        expect(event.defaultPrevented).toBe(true)
        expect(openExternalUrl).toHaveBeenCalledWith(`${BASE_URL}/en/help/fees-pricing`)
    })

    it('leaves relative hrefs the native export ships alone', async () => {
        renderHook(() => useNativeAppLinks())
        const home = clickAnchor({ href: '/home' })
        const card = clickAnchor({ href: '/card' })
        expect(home.defaultPrevented).toBe(false)
        expect(card.defaultPrevented).toBe(false)
        expect(openExternalUrl).not.toHaveBeenCalled()
    })

    it('still routes absolute target="_blank" hrefs through the in-app browser', async () => {
        renderHook(() => useNativeAppLinks())
        const event = clickAnchor({ href: 'https://example.com/doc', target: '_blank' })
        expect(event.defaultPrevented).toBe(true)
        expect(openExternalUrl).toHaveBeenCalledWith('https://example.com/doc')
    })

    it('ignores hash and non-path hrefs', async () => {
        renderHook(() => useNativeAppLinks())
        const hash = clickAnchor({ href: '#chat' })
        const mail = clickAnchor({ href: 'mailto:hello@peanut.me' })
        expect(hash.defaultPrevented).toBe(false)
        expect(mail.defaultPrevented).toBe(false)
        expect(openExternalUrl).not.toHaveBeenCalled()
    })
})

describe('deep-link telemetry redaction', () => {
    // A claim link carries its password in `#p=<password>`, and
    // deepLinkToNativePath deliberately preserves the fragment so the claim page
    // can read it. That password derives the private claim key, so it must never
    // reach analytics — anyone with PostHog access could otherwise claim the funds.
    it('never sends a claim password or query to analytics', async () => {
        launchUrl = 'https://peanut.me/claim?c=8453&v=v4.2&i=42#p=SUPERSECRET'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(capture).toHaveBeenCalled())
        const payloads = JSON.stringify(capture.mock.calls)
        expect(payloads).not.toContain('SUPERSECRET')
        expect(payloads).not.toContain('#p=')
        expect(payloads).not.toContain('c=8453')

        const [, props] = capture.mock.calls.find(([name]) => name === 'native_link_received') as [
            string,
            Record<string, unknown>,
        ]
        expect(props.raw).toBe('https://peanut.me/claim')
        expect(props.mapped).toBe('/claim')
    })

    // The code sits in a PATH segment, so dropping query and fragment left it
    // fully readable in `raw`. Opening the link reaches captureLink before the
    // user claims the QR, and the claim API binds a code to the first
    // authenticated account that presents it — so a PostHog reader could race
    // the intended owner and take the QR permanently.
    it('never sends an unclaimed QR code to analytics', async () => {
        launchUrl = 'https://peanut.me/qr/aB3xK9mQ2pL7vN4z'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(capture).toHaveBeenCalled())
        const payloads = JSON.stringify(capture.mock.calls)
        expect(payloads).not.toContain('aB3xK9mQ2pL7vN4z')

        const [, props] = capture.mock.calls.find(([name]) => name === 'native_link_received') as [
            string,
            Record<string, unknown>,
        ]
        // The route family survives — that is the whole diagnostic value.
        expect(props.raw).toBe('https://peanut.me/qr/:id')
    })

    it('redacts the QR code on the success sub-route too', async () => {
        launchUrl = 'https://peanut.me/qr/aB3xK9mQ2pL7vN4z/success'

        renderHook(() => useNativeAppLinks())

        await waitFor(() => expect(capture).toHaveBeenCalled())
        expect(JSON.stringify(capture.mock.calls)).not.toContain('aB3xK9mQ2pL7vN4z')
    })
})

describe('native resume connectivity', () => {
    it('drops suspended failures before focus refetches, without a visibilitychange event', async () => {
        const { result } = renderHook(() => {
            useNativeAppLinks()
            return useConnectivity()
        })
        await waitFor(() => expect(App.addListener).toHaveBeenCalledWith('appStateChange', expect.any(Function)))
        const onStateChange = (App.addListener as jest.Mock).mock.calls.find(([event]) => event === 'appStateChange')[1]
        const oldGeneration = getConnectivityGeneration()
        act(() => {
            reportNetworkError('/a', oldGeneration)
            reportNetworkError('/b', oldGeneration)
        })
        expect(result.current.show).toBe(true)

        act(() => onStateChange({ isActive: false }))
        expect(result.current.show).toBe(false)
        const unsubscribe = focusManager.subscribe(() => {
            if (focusManager.isFocused()) {
                reportNetworkError('/fresh-a', getConnectivityGeneration())
                reportNetworkError('/fresh-b', getConnectivityGeneration())
            }
        })
        act(() => {
            onStateChange({ isActive: true })
            reportNetworkError('/a', oldGeneration)
            reportNetworkError('/b', oldGeneration)
        })
        unsubscribe()
        // New requests still diagnose a real outage immediately after returning.
        expect(result.current.isApiUnreachable).toBe(true)

        act(() => {
            onStateChange({ isActive: false })
            onStateChange({ isActive: true })
            reportNetworkError('/a', oldGeneration)
            reportNetworkError('/b', oldGeneration)
        })
        expect(result.current.show).toBe(false)
    })
})
