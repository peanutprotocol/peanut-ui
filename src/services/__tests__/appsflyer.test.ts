/**
 * AppsFlyer service: the gate, the init order, and which events leave the device.
 * The native plugin is replaced by a recorder; Preferences by an in-memory store.
 */
export {}

const mockCalls: unknown[][] = []
const mockStore = new Map<string, string>()
let mockOnReady: (() => void) | null = null
let mockAndroid = true
let mockPluginAvailable = true
let mockCaptureBuild = true
let mockCountry: string | null = 'AR'
let mockSession = false

const recorder =
    (name: string) =>
    (...args: unknown[]) => {
        mockCalls.push([name, ...args])
        return Promise.resolve()
    }

const mockAppsFlyer = {
    init: jest.fn(recorder('init')),
    setCollectAndroidID: jest.fn(recorder('setCollectAndroidID')),
    disableAppSetId: jest.fn(recorder('disableAppSetId')),
    setIsUpdate: jest.fn(recorder('setIsUpdate')),
    registerSessionReadyListener: jest.fn((onReady: () => void) => {
        mockCalls.push(['registerSessionReadyListener'])
        mockOnReady = onReady
        return Promise.resolve()
    }),
    start: jest.fn(recorder('start')),
    stop: jest.fn(recorder('stop')),
    logEvent: jest.fn(recorder('logEvent')),
}

jest.mock('appsflyer-capacitor-plugin', () => ({ AppsFlyer: mockAppsFlyer }))
jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: jest.fn(async ({ key }: { key: string }) => ({ value: mockStore.get(key) ?? null })),
        set: jest.fn(async ({ key, value }: { key: string; value: string }) => {
            mockStore.set(key, value)
        }),
    },
}))
jest.mock('@capacitor/core', () => ({
    Capacitor: { isPluginAvailable: (name: string) => name === 'AppsFlyerPlugin' && mockPluginAvailable },
}))
jest.mock('@/utils/capacitor', () => ({ isAndroidNative: () => mockAndroid }))
jest.mock('@/utils/posthog-setup', () => ({ isAnalyticsCaptureBuild: () => mockCaptureBuild }))
jest.mock('@/features/setup/country-signals', () => ({ fetchEdgeCountry: async () => mockCountry }))
jest.mock('@/utils/auth-token', () => ({ hasNativeSession: async () => mockSession }))

type Service = typeof import('../appsflyer')

/** A fresh module per launch: the started promise lives for one app launch. */
function launch(): Service {
    let service: Service | undefined
    jest.isolateModules(() => {
        service = require('../appsflyer')
    })
    return service!
}

const events = () => mockCalls.filter(([name]) => name === 'logEvent').map(([, params]) => params)
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
    mockCalls.length = 0
    mockStore.clear()
    mockOnReady = null
    mockAndroid = true
    mockPluginAvailable = true
    mockCaptureBuild = true
    mockCountry = 'AR'
    mockSession = false
    process.env.NEXT_PUBLIC_APPSFLYER_DEV_KEY = 'test-dev-key'
    jest.clearAllMocks()
})

describe('gate', () => {
    it('starts on an Android capture build with the plugin, the key, the switch on and an allowed country', async () => {
        expect(await launch().startAppsFlyer()).toBe(true)
        expect(mockCalls[0]).toEqual(['init', { devKey: 'test-dev-key' }])
    })

    it.each<[string, () => void]>([
        ['web or iOS', () => (mockAndroid = false)],
        ['an old binary without the plugin', () => (mockPluginAvailable = false)],
        ['a staging or preview build', () => (mockCaptureBuild = false)],
        ['a build without the dev key', () => delete process.env.NEXT_PUBLIC_APPSFLYER_DEV_KEY],
        ['the Settings switch off', () => mockStore.set('peanut.appsflyer.sharing', 'off')],
        ['the UK', () => (mockCountry = 'GB')],
        ['an EU country', () => (mockCountry = 'DE')],
        ['an EEA country outside the EU', () => (mockCountry = 'NO')],
        ['Switzerland', () => (mockCountry = 'CH')],
        ['an EU region with its own code', () => (mockCountry = 'RE')],
        ['an unknown country', () => (mockCountry = null)],
    ])('does not start on %s, and sends nothing', async (_, setUp) => {
        setUp()
        const service = launch()

        expect(await service.startAppsFlyer()).toBe(false)
        await service.logSignUp('u1')
        await service.logMilestone('account_ready', 'u1')

        expect(mockCalls).toEqual([])
        expect(mockStore.has('peanut.appsflyer.signed-up.u1')).toBe(false)
    })

    it('reads the gate once per launch', async () => {
        const service = launch()
        await Promise.all([service.startAppsFlyer(), service.startAppsFlyer(), service.logSignUp('u1')])

        expect(mockCalls.filter(([name]) => name === 'init')).toHaveLength(1)
    })
})

describe('init order', () => {
    it('configures before start, and starts only when the session is ready', async () => {
        await launch().startAppsFlyer()

        expect(mockCalls).toEqual([
            ['init', { devKey: 'test-dev-key' }],
            ['setCollectAndroidID', { isCollect: false }],
            ['disableAppSetId'],
            ['registerSessionReadyListener'],
        ])

        mockOnReady!()
        expect(mockCalls.at(-1)).toEqual(['start'])
    })

    it('marks an existing user updating the app, on the first start only', async () => {
        mockSession = true
        await launch().startAppsFlyer()
        expect(mockCalls.slice(0, 4)).toEqual([
            ['init', { devKey: 'test-dev-key' }],
            ['setCollectAndroidID', { isCollect: false }],
            ['disableAppSetId'],
            ['setIsUpdate', { isUpdate: true }],
        ])

        mockCalls.length = 0
        await launch().startAppsFlyer()
        expect(mockCalls.map(([name]) => name)).not.toContain('setIsUpdate')
    })

    it('treats a first start without a session as a new install', async () => {
        await launch().startAppsFlyer()

        expect(mockCalls.map(([name]) => name)).not.toContain('setIsUpdate')
    })
})

describe('events', () => {
    it('sends the sign-up as the AppsFlyer standard event, without properties, not awaited', async () => {
        await launch().logSignUp('u1')

        expect(events()).toEqual([{ eventName: 'af_complete_registration', awaitResponse: false }])
    })

    it('never sends a milestone for an account that did not sign up on this device', async () => {
        const service = launch()
        await service.logMilestone('identity_verified', 'u1')
        await service.logMilestone('account_ready', 'u1')
        await service.logMilestone('account_activated', 'u1')

        expect(events()).toEqual([])
    })

    it('sends each milestone once for an account that signed up here', async () => {
        const service = launch()
        await service.logSignUp('u1')
        await service.logMilestone('identity_verified', 'u1')
        await service.logMilestone('account_ready', 'u1')
        await service.logMilestone('account_ready', 'u1')
        await service.logMilestone('account_activated', 'u1')

        // a later launch, the same account
        const nextLaunch = launch()
        await nextLaunch.logSignUp('u1')
        await nextLaunch.logMilestone('account_ready', 'u1')

        expect(events()).toEqual([
            { eventName: 'af_complete_registration', awaitResponse: false },
            { eventName: 'identity_verified', awaitResponse: false },
            { eventName: 'account_ready', awaitResponse: false },
            { eventName: 'account_activated', awaitResponse: false },
        ])
    })

    it("does not count another account's sign-up on the same device", async () => {
        const service = launch()
        await service.logSignUp('u1')
        await service.logMilestone('account_ready', 'u2')

        expect(events()).toEqual([{ eventName: 'af_complete_registration', awaitResponse: false }])
    })

    it('does not wait for the native side to deliver an event', async () => {
        mockAppsFlyer.logEvent.mockImplementationOnce(() => new Promise(() => {}))

        await expect(launch().logSignUp('u1')).resolves.toBeUndefined()
    })
})

describe('errors', () => {
    it('reports not started when the native init fails', async () => {
        mockAppsFlyer.init.mockImplementationOnce(() => Promise.reject(new Error('bridge gone')))
        const service = launch()

        expect(await service.startAppsFlyer()).toBe(false)
        await service.logSignUp('u1')
        expect(events()).toEqual([])
    })

    it('swallows a failed event delivery', async () => {
        mockAppsFlyer.logEvent.mockImplementationOnce(() => Promise.reject(new Error('offline')))
        const unhandled = jest.fn()
        process.on('unhandledRejection', unhandled)

        await expect(launch().logSignUp('u1')).resolves.toBeUndefined()
        await flush()

        process.off('unhandledRejection', unhandled)
        expect(unhandled).not.toHaveBeenCalled()
    })
})

describe('setAdSharing', () => {
    it('off stops the SDK and the next event is not sent', async () => {
        const service = launch()
        await service.logSignUp('u1')
        await service.setAdSharing(false)
        await service.logMilestone('account_ready', 'u1')

        expect(mockStore.get('peanut.appsflyer.sharing')).toBe('off')
        expect(mockCalls).toContainEqual(['stop', { shouldStop: true }])
        expect(events()).toEqual([{ eventName: 'af_complete_registration', awaitResponse: false }])
    })

    it('on resumes the SDK, then starts it again', async () => {
        mockStore.set('peanut.appsflyer.sharing', 'off')
        const service = launch()
        expect(await service.startAppsFlyer()).toBe(false)

        await service.setAdSharing(true)

        expect(mockCalls.slice(0, 2)).toEqual([
            ['stop', { shouldStop: false }],
            ['init', { devKey: 'test-dev-key' }],
        ])
    })
})
