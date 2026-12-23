import type { NotificationClickInfo } from './types'

// virtual: the plugin ships ESM-only exports jest's resolver can't load;
// the adapter only ever runs in native builds where webpack resolves it.
jest.mock(
    '@onesignal/capacitor-plugin',
    () => ({
        __esModule: true,
        default: {
            initialize: jest.fn().mockResolvedValue(undefined),
            login: jest.fn(),
            logout: jest.fn(),
            Notifications: {
                addEventListener: jest.fn(),
                hasPermission: jest.fn().mockResolvedValue(true),
                canRequestPermission: jest.fn().mockResolvedValue(true),
                requestPermission: jest.fn(),
            },
            User: {
                getOnesignalId: jest.fn().mockResolvedValue('os-id'),
                getExternalId: jest.fn().mockResolvedValue(null),
                pushSubscription: {
                    addEventListener: jest.fn(),
                    getOptedInAsync: jest.fn().mockResolvedValue(true),
                    getIdAsync: jest.fn().mockResolvedValue('sub-id'),
                    getTokenAsync: jest.fn().mockResolvedValue(null),
                },
            },
        },
    }),
    { virtual: true }
)

import OneSignal from '@onesignal/capacitor-plugin'
import { nativeOneSignalAdapter } from './native.adapter'

function getClickCallback(): (event: unknown) => void {
    const call = (OneSignal.Notifications.addEventListener as jest.Mock).mock.calls.find(([name]) => name === 'click')
    expect(call).toBeDefined()
    return call![1]
}

function getForegroundNotificationCallback(): () => void {
    const call = (OneSignal.Notifications.addEventListener as jest.Mock).mock.calls.find(
        ([name]) => name === 'foregroundWillDisplay'
    )
    expect(call).toBeDefined()
    return call![1]
}

describe('nativeOneSignalAdapter cold-start click buffering', () => {
    beforeAll(async () => {
        process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID = 'test-app-id'
        await nativeOneSignalAdapter.init()
    })

    // The Capacitor bridge retains a cold-start click only until the first JS
    // listener attaches — which init() does. If the event arrives before
    // useNativePlugins has registered its routing callback, the adapter must
    // hold it and replay it, or the tap is silently dropped.
    it('replays a click that fired before any listener registered', () => {
        const fireClick = getClickCallback()
        fireClick({
            notification: {
                launchURL: 'https://peanut.me/receipt/intent-1?kind=ONRAMP',
                additionalData: { deepLink: '/receipt/intent-1?kind=ONRAMP' },
            },
        })

        const seen: NotificationClickInfo[] = []
        const off = nativeOneSignalAdapter.onNotificationClick((info) => seen.push(info))
        expect(seen).toEqual([
            {
                deepLink: 'https://peanut.me/receipt/intent-1?kind=ONRAMP',
                additionalData: { deepLink: '/receipt/intent-1?kind=ONRAMP' },
            },
        ])

        // one-shot: a second listener must not receive the same tap again
        const seenLater: NotificationClickInfo[] = []
        const offLater = nativeOneSignalAdapter.onNotificationClick((info) => seenLater.push(info))
        expect(seenLater).toEqual([])

        // once listeners exist, clicks are delivered live, not buffered
        fireClick({ result: { url: 'https://peanut.me/rewards' }, notification: { additionalData: {} } })
        expect(seen).toHaveLength(2)
        expect(seenLater).toHaveLength(1)

        off()
        offLater()
    })

    it('fans foreground notification delivery out to registered listeners', () => {
        const listener = jest.fn()
        const off = nativeOneSignalAdapter.onNotificationReceived(listener)

        getForegroundNotificationCallback()()
        expect(listener).toHaveBeenCalledTimes(1)

        off()
        getForegroundNotificationCallback()()
        expect(listener).toHaveBeenCalledTimes(1)
    })

    // The plugin preventDefault()s the banner natively and re-displays it only
    // after the JS listeners return — an escaping throw would suppress the
    // banner and starve the listeners after it.
    it('contains a throwing listener so delivery completes and later listeners run', () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        const throwing = jest.fn(() => {
            throw new Error('boom')
        })
        const after = jest.fn()
        const offThrowing = nativeOneSignalAdapter.onNotificationReceived(throwing)
        const offAfter = nativeOneSignalAdapter.onNotificationReceived(after)

        expect(() => getForegroundNotificationCallback()()).not.toThrow()
        expect(after).toHaveBeenCalledTimes(1)

        offThrowing()
        offAfter()
        warn.mockRestore()
    })
})

describe('nativeOneSignalAdapter.requestPermission', () => {
    const notifications = OneSignal.Notifications as unknown as Record<string, jest.Mock>

    it('answers with the dialog’s own grant, even before the SDK reports the permission', async () => {
        notifications.requestPermission.mockResolvedValueOnce(true)
        notifications.hasPermission.mockResolvedValueOnce(false)
        await expect(nativeOneSignalAdapter.requestPermission()).resolves.toBe('granted')
        expect(notifications.requestPermission).toHaveBeenCalledWith(true)
    })

    it.each([
        [false, 'denied'],
        [true, 'default'],
    ])(
        'without a grant, reads whether it can still ask (%s) to tell a refusal from a dismissal',
        async (canAsk, expected) => {
            notifications.requestPermission.mockResolvedValueOnce(false)
            notifications.hasPermission.mockResolvedValueOnce(false)
            notifications.canRequestPermission.mockResolvedValueOnce(canAsk)
            await expect(nativeOneSignalAdapter.requestPermission()).resolves.toBe(expected)
        }
    )
})

describe('nativeOneSignalAdapter notification_subscription_snapshot dedup (TASK-26079)', () => {
    const savedAppId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID

    beforeEach(() => {
        jest.useFakeTimers()
        window.localStorage.clear()
        process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID = 'test-app-id'
    })

    afterEach(() => {
        jest.useRealTimers()
        if (savedAppId === undefined) delete process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID
        else process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID = savedAppId
    })

    async function loadFreshAdapter(overrides?: {
        distinctId?: string
        externalId?: string | null
        hasPermission?: boolean
        optedIn?: boolean
        token?: string | null
        subscriptionId?: string | null
        onesignalId?: string | null
    }) {
        const mockCapture = jest.fn()
        const distinctId = overrides?.distinctId ?? 'user-1'
        let subChangeListener: ((event: unknown) => void) | undefined

        jest.resetModules()
        jest.doMock('posthog-js', () => ({
            __esModule: true,
            default: {
                capture: mockCapture,
                get_distinct_id: jest.fn(() => distinctId),
            },
        }))
        jest.doMock(
            '@onesignal/capacitor-plugin',
            () => ({
                __esModule: true,
                LogLevel: { Verbose: 6 },
                default: {
                    initialize: jest.fn().mockResolvedValue(undefined),
                    Debug: { setLogLevel: jest.fn() },
                    login: jest.fn(),
                    logout: jest.fn(),
                    Notifications: {
                        addEventListener: jest.fn(),
                        hasPermission: jest.fn().mockResolvedValue(overrides?.hasPermission ?? true),
                        canRequestPermission: jest.fn().mockResolvedValue(true),
                        requestPermission: jest.fn(),
                    },
                    User: {
                        getOnesignalId: jest.fn().mockResolvedValue(overrides?.onesignalId ?? 'os-id-1'),
                        getExternalId: jest
                            .fn()
                            .mockResolvedValue(
                                overrides && 'externalId' in overrides ? overrides.externalId : 'user-1'
                            ),
                        pushSubscription: {
                            addEventListener: jest.fn((event: string, cb: (e: unknown) => void) => {
                                if (event === 'change') subChangeListener = cb
                            }),
                            getOptedInAsync: jest.fn().mockResolvedValue(overrides?.optedIn ?? true),
                            getIdAsync: jest.fn().mockResolvedValue(overrides?.subscriptionId ?? 'sub-id-1'),
                            getTokenAsync: jest
                                .fn()
                                .mockResolvedValue(overrides && 'token' in overrides ? overrides.token : 'tok-1'),
                        },
                    },
                },
            }),
            { virtual: true }
        )

        const { nativeOneSignalAdapter: adapter } = require('./native.adapter') as typeof import('./native.adapter')
        await adapter.init()
        return {
            adapter,
            mockCapture,
            triggerSubChange: () => subChangeListener?.({ current: { optedIn: true }, previous: { optedIn: false } }),
        }
    }

    async function flushInitSnapshot() {
        jest.advanceTimersByTime(10_000)
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
    }

    it('captures on first cold start, skips unchanged repeat opens, and re-captures when state or user changes', async () => {
        const first = await loadFreshAdapter()
        await flushInitSnapshot()
        expect(first.mockCapture).toHaveBeenCalledTimes(1)
        expect(first.mockCapture).toHaveBeenCalledWith('notification_subscription_snapshot', {
            trigger: 'init',
            permission: 'granted',
            has_token: true,
            opted_in: true,
            linked: true,
            subscription_id: 'sub-id-1',
            onesignal_id: 'os-id-1',
        })
        // Fingerprint only — never raw IDs in localStorage
        const stored = window.localStorage.getItem('onesignal-subscription-snapshot-sent') ?? ''
        expect(stored.length).toBeGreaterThan(0)
        expect(stored).not.toContain('sub-id-1')
        expect(stored).not.toContain('os-id-1')

        // Second cold open with identical state -> suppressed
        const second = await loadFreshAdapter()
        await flushInitSnapshot()
        expect(second.mockCapture).not.toHaveBeenCalled()

        // Third cold open after permission/opt-in changed -> captured
        const third = await loadFreshAdapter({ optedIn: false })
        await flushInitSnapshot()
        expect(third.mockCapture).toHaveBeenCalledTimes(1)
        expect(third.mockCapture).toHaveBeenCalledWith(
            'notification_subscription_snapshot',
            expect.objectContaining({ trigger: 'init', opted_in: false })
        )

        // Fourth cold open with a different PostHog distinct_id -> captured
        const fourth = await loadFreshAdapter({ optedIn: false, distinctId: 'user-2' })
        await flushInitSnapshot()
        expect(fourth.mockCapture).toHaveBeenCalledTimes(1)
    })

    it('captures a subscription-change transition and skips the redundant init snapshot if state is unchanged', async () => {
        const session = await loadFreshAdapter({ optedIn: true })
        session.triggerSubChange()
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
        expect(session.mockCapture).toHaveBeenCalledTimes(1)
        expect(session.mockCapture).toHaveBeenCalledWith(
            'notification_subscription_snapshot',
            expect.objectContaining({ trigger: 'subscription-change', opted_in: true })
        )

        // 10s init timer fires with the exact same state -> deduped
        await flushInitSnapshot()
        expect(session.mockCapture).toHaveBeenCalledTimes(1)
    })
})

describe('nativeOneSignalAdapter opt-in read', () => {
    // TASK-22258: a failed read is not "opted out", or Home asks for push without knowing the subscription
    it('rejects when the SDK cannot answer, and answers on the next read', async () => {
        ;(OneSignal.User.pushSubscription.getOptedInAsync as jest.Mock).mockRejectedValueOnce(new Error('bridge'))
        await expect(nativeOneSignalAdapter.isOptedIn()).rejects.toThrow('bridge')
        await expect(nativeOneSignalAdapter.isOptedIn()).resolves.toBe(true)
    })
})
