const mockApiFetch = jest.fn()
const mockNativeCall = jest.fn()
const mockStore = new Map<string, string>()
let mockNative = true
let mockIOSNative = false
let mockCapture = true
let mockDemo = false
let mockSession = true
let mockTokenUser: string | null = 'user-a'
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
jest.mock('@/utils/capacitor', () => ({
    isAndroidNative: () => mockNative,
    isIOSNative: () => mockIOSNative,
    isNativeBridge: () => mockNative || mockIOSNative,
}))
jest.mock('@/utils/posthog-setup', () => ({ isAnalyticsCaptureBuild: () => mockCapture }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => mockDemo }))
jest.mock('@/utils/native-capability', () => ({
    nativeCapability: (_name: string, options?: { platforms?: string[] }) => ({
        isSupportedPlatform: () => (options?.platforms?.includes('ios') ? mockIOSNative : mockNative),
        call: (...args: unknown[]) => mockNativeCall(...args),
    }),
}))
jest.mock('@/utils/auth-token', () => ({
    authReady: async () => undefined,
    getAuthToken: () => 'token',
    tokenUserId: () => mockTokenUser,
}))
jest.mock('@/utils/session-fence', () => ({ captureSessionFence: () => ({ current: () => mockSession }) }))
jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: async ({ key }: { key: string }) => ({ value: mockStore.get(key) ?? null }),
        set: async ({ key, value }: { key: string; value: string }) => void mockStore.set(key, value),
    },
}))

type Options = { method?: string; body?: string; beforeDispatch?: () => boolean }
const result = (body: object) => ({ ok: true, json: async () => body })
const ID = 'a1111111-1111-4111-8111-111111111111'
const CANONICAL = 'b2222222-2222-4222-8222-222222222222'
const AD_ID = 'c3333333-3333-4333-8333-333333333333'
const WEBVIEW_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'
const KEY = 'peanut.ad-measurement.installation'
const rollout = Date.parse('2026-12-01T00:00:00.000Z')
let now = Date.parse('2026-12-02T12:00:00.000Z')
let installedAt = now - 60 * 60_000
let config: { enabled: boolean; startedAt: string | null; metaAppId: string | null } = {
    enabled: true,
    startedAt: new Date(rollout).toISOString(),
    metaAppId: null,
}
let accepted = true
let installStatus = 202
let canonicalId: string | undefined
let advertisingId: string | null = AD_ID
let advertisingIdState: string | undefined = 'present'
let playReferrer: {
    referrer: string | null
    referrerClickTimestampSeconds?: number | null
    installBeginTimestampSeconds?: number | null
} = { referrer: null }
let metaReferrer: {
    installReferrer: string | null
    actualTimestamp?: number | null
    isCt?: number | null
    provider?: 'facebook' | 'instagram' | 'facebook_lite' | null
} = { installReferrer: null }
let iosFirstLaunchAt: string | null = null
let adServicesToken: string | null = null
let asaRetryable = false
let measurement: typeof import('../ad-measurement')
const calls = (path: string) => mockApiFetch.mock.calls.filter(([p]) => p.startsWith(path))
const coldStart = () => {
    jest.resetModules()
    measurement = require('../ad-measurement')
}

beforeEach(() => {
    jest.clearAllMocks()
    mockStore.clear()
    mockNative = mockCapture = mockSession = true
    mockIOSNative = false
    mockDemo = false
    mockTokenUser = 'user-a'
    now = Date.parse('2026-12-02T12:00:00.000Z')
    installedAt = now - 60 * 60_000
    config = { enabled: true, startedAt: new Date(rollout).toISOString(), metaAppId: null }
    accepted = true
    installStatus = 202
    canonicalId = undefined
    advertisingId = AD_ID
    advertisingIdState = 'present'
    playReferrer = { referrer: null }
    metaReferrer = { installReferrer: null }
    iosFirstLaunchAt = new Date(installedAt).toISOString()
    adServicesToken = null
    asaRetryable = false
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: WEBVIEW_UA })
    jest.spyOn(Date, 'now').mockImplementation(() => now)
    mockNativeCall.mockImplementation(async (method: string) => {
        if (method === 'getInstallInfo') return { installedAt, advertisingIdState, advertisingId }
        if (method === 'getReferrer') return playReferrer
        if (method === 'getMetaInstallReferrer') return metaReferrer
        if (method === 'getFirstLaunchAt') return { firstLaunchAt: iosFirstLaunchAt }
        if (method === 'getAdServicesAttributionToken') return { token: adServicesToken }
        return null
    })
    Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: () => ID })
    mockApiFetch.mockImplementation(async (path: string, options?: Options) => {
        if (options?.beforeDispatch && !options.beforeDispatch()) throw new Error('Session changed')
        if (path === '/app-events/config') return result(config)
        if (path === '/app-events/install') {
            if (installStatus === 429) return { ok: false, status: 429, text: async () => '{}' }
            const sent = JSON.parse(options!.body!).installationId
            return result(
                accepted
                    ? {
                          accepted,
                          installationId: canonicalId ?? sent,
                          ...(asaRetryable && { appleSearchAdsRetryable: true }),
                      }
                    : { accepted }
            )
        }
        const enabled = options?.body ? JSON.parse(options.body).enabled : true
        return result({ enabled, available: true })
    })
    coldStart()
})

it.each(['web/ios', 'preview', 'demo'])('reports no install and enrols nobody on %s', async (scenario) => {
    mockNative = scenario !== 'web/ios'
    mockCapture = scenario !== 'preview'
    mockDemo = scenario === 'demo'
    expect(await measurement.startAdMeasurement()).toBeNull()
    await measurement.logAdSignup('user-a')
    expect(mockNativeCall).not.toHaveBeenCalled()
    expect(mockApiFetch).not.toHaveBeenCalled()
})

it.each([
    ['an old binary without the native method', () => mockNativeCall.mockResolvedValue({ installedAt: null })],
    ['an install older than the report window', () => (installedAt = now - 25 * 60 * 60_000)],
])('makes no request for %s', async (_name, arrange) => {
    arrange()
    expect(await measurement.startAdMeasurement()).toBeNull()
    expect(mockApiFetch).not.toHaveBeenCalled()
})

it('never reports an update of an app installed before the rollout', async () => {
    installedAt = rollout - 60_000
    expect(await measurement.startAdMeasurement()).toBeNull()
    expect(calls('/app-events/install')).toHaveLength(0)
})

it('reports once, shares the request across callers and makes no request once accepted', async () => {
    const ids = await Promise.all([measurement.startAdMeasurement(), measurement.startAdMeasurement()])
    expect(ids).toEqual([ID, ID])
    expect(calls('/app-events/install')).toHaveLength(1)
    expect(JSON.parse(calls('/app-events/install')[0][1].body)).toEqual({
        installationId: ID,
        installedAt: new Date(installedAt).toISOString(),
        platform: 'ANDROID',
        userAgent: WEBVIEW_UA,
        advertisingIdState: 'present',
        advertisingId: AD_ID,
    })
    expect(mockNativeCall.mock.calls.some(([m]) => m === 'getMetaInstallReferrer')).toBe(false)
    coldStart()
    mockApiFetch.mockClear()
    expect(await measurement.startAdMeasurement()).toBe(ID)
    expect(mockApiFetch).not.toHaveBeenCalled()
})

it('includes Play referrer timestamps and Meta install referrer when configured', async () => {
    config = { enabled: true, startedAt: new Date(rollout).toISOString(), metaAppId: '123456789012345' }
    playReferrer = {
        referrer: 'pnutdl=1&invite=juanacervio',
        referrerClickTimestampSeconds: 1764676000,
        installBeginTimestampSeconds: 1764676060,
    }
    metaReferrer = {
        installReferrer: 'utm_source=apps.facebook.com&utm_content={"source":{"data":"deadbeef","nonce":"cafebabe"}}',
        actualTimestamp: 1764675990,
        isCt: 1,
        provider: 'instagram',
    }
    expect(await measurement.startAdMeasurement()).toBe(ID)
    expect(mockNativeCall).toHaveBeenCalledWith(
        'getMetaInstallReferrer',
        { appId: '123456789012345' },
        expect.any(Function)
    )
    expect(JSON.parse(calls('/app-events/install')[0][1].body)).toEqual({
        installationId: ID,
        installedAt: new Date(installedAt).toISOString(),
        platform: 'ANDROID',
        userAgent: WEBVIEW_UA,
        advertisingIdState: 'present',
        advertisingId: AD_ID,
        playInstallReferrer: 'pnutdl=1&invite=juanacervio',
        playReferrerClickTimestampSeconds: 1764676000,
        playInstallBeginTimestampSeconds: 1764676060,
        metaInstallReferrer: {
            installReferrer:
                'utm_source=apps.facebook.com&utm_content={"source":{"data":"deadbeef","nonce":"cafebabe"}}',
            actualTimestamp: 1764675990,
            isCt: 1,
            provider: 'instagram',
        },
    })
})

it('omits zeroed Play timestamps and null Meta referrer from the install payload', async () => {
    config = { enabled: true, startedAt: new Date(rollout).toISOString(), metaAppId: '123456789012345' }
    playReferrer = {
        referrer: 'utm_source=google-play&utm_medium=organic',
        referrerClickTimestampSeconds: 0,
        installBeginTimestampSeconds: null,
    }
    metaReferrer = { installReferrer: null }
    expect(await measurement.startAdMeasurement()).toBe(ID)
    expect(JSON.parse(calls('/app-events/install')[0][1].body)).toEqual({
        installationId: ID,
        installedAt: new Date(installedAt).toISOString(),
        platform: 'ANDROID',
        userAgent: WEBVIEW_UA,
        advertisingIdState: 'present',
        advertisingId: AD_ID,
        playInstallReferrer: 'utm_source=google-play&utm_medium=organic',
    })
})

it.each([
    ['a deleted or limited ID', 'none', null, 'none'],
    ['a failed or timed-out read', 'unknown', null, 'unknown'],
    ['a native answer without a state', undefined, AD_ID, 'unknown'],
])('sends the state and no advertising ID for %s', async (_name, nativeState, nativeId, sentState) => {
    advertisingIdState = nativeState
    advertisingId = nativeId
    expect(await measurement.startAdMeasurement()).toBe(ID)
    const body = JSON.parse(calls('/app-events/install')[0][1].body)
    expect(body).toEqual({
        installationId: ID,
        installedAt: new Date(installedAt).toISOString(),
        platform: 'ANDROID',
        userAgent: WEBVIEW_UA,
        advertisingIdState: sentState,
    })
})

it('keeps the canonical installation the API answers with, for a re-report of a known install', async () => {
    canonicalId = CANONICAL
    expect(await measurement.startAdMeasurement()).toBe(CANONICAL)
    expect(JSON.parse(calls('/app-events/install')[0][1].body).installationId).toBe(ID)
    expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: CANONICAL, accepted: true })
    await measurement.logAdSignup('user-a')
    expect(JSON.parse(calls('/users/me/ad-measurement')[0][1].body).installationId).toBe(CANONICAL)
})

it.each([
    ['a refusal', () => (accepted = false)],
    ['a rate limit', () => (installStatus = 429)],
])('holds %s until the next launch, so a capped IP is not asked again', async (_name, arrange) => {
    arrange()
    expect(await measurement.startAdMeasurement()).toBeNull()
    expect(await measurement.startAdMeasurement()).toBeNull()
    await measurement.logAdSignup('user-a')
    expect(calls('/app-events/install')).toHaveLength(1)
    expect(calls('/users/me/ad-measurement')).toHaveLength(0)
    accepted = true
    installStatus = 202
    coldStart()
    expect(await measurement.startAdMeasurement()).toBe(ID)
    expect(calls('/app-events/install')).toHaveLength(2)
})

it('retries a paused rollout later in the session', async () => {
    config = { enabled: false, startedAt: null, metaAppId: null }
    expect(await measurement.startAdMeasurement()).toBeNull()
    config = { enabled: true, startedAt: new Date(rollout).toISOString(), metaAppId: null }
    expect(await measurement.startAdMeasurement()).toBe(ID)
    expect(calls('/app-events/install')).toHaveLength(1)
})

it('retries a lost response with the same installation past the report window, until it can no longer bind', async () => {
    const normal = mockApiFetch.getMockImplementation()!
    mockApiFetch.mockImplementationOnce(normal).mockRejectedValueOnce(new Error('offline'))
    expect(await measurement.startAdMeasurement()).toBeNull()
    accepted = false
    expect(await measurement.startAdMeasurement()).toBeNull()
    // 30 hours later the API still answers a known id; the client asks without its own age or config check.
    accepted = true
    now = installedAt + 30 * 60 * 60_000
    coldStart()
    mockApiFetch.mockClear()
    expect(await measurement.startAdMeasurement()).toBe(ID)
    expect(mockApiFetch.mock.calls.map(([path, o]) => [path, JSON.parse(o.body).installationId])).toEqual([
        ['/app-events/install', ID],
    ])
    expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })
    // Past the enrollment window an unanswered id is dropped without a request.
    mockStore.set(KEY, JSON.stringify({ id: ID, accepted: false }))
    now = installedAt + 8 * 24 * 60 * 60_000
    coldStart()
    mockApiFetch.mockClear()
    expect(await measurement.startAdMeasurement()).toBeNull()
    expect(mockApiFetch).not.toHaveBeenCalled()
})

it('enrols at sign-up with the installation and never throws', async () => {
    await measurement.logAdSignup('user-a')
    expect(JSON.parse(calls('/users/me/ad-measurement')[0][1].body)).toEqual({
        enabled: true,
        installationId: ID,
        source: 'signup',
        userAgent: WEBVIEW_UA,
    })
    mockApiFetch.mockRejectedValue(new Error('offline'))
    await expect(measurement.logAdSignup('user-a')).resolves.toBeUndefined()
})

it.each([
    ['web or iOS', () => (mockNative = false)],
    ['a preview build', () => (mockCapture = false)],
    ['demo mode', () => (mockDemo = true)],
])('stores and sends nothing at sign-up on %s', async (_label, setUp) => {
    setUp()
    await measurement.logAdSignup('user-a')
    expect(mockApiFetch).not.toHaveBeenCalled()
    expect(mockStore.has(KEY)).toBe(false)
})

it('sends a lost sign-up enrollment again on a later cold start, only to the same signed-in user', async () => {
    await measurement.startAdMeasurement()
    mockApiFetch.mockRejectedValueOnce(new Error('offline'))
    await measurement.logAdSignup('user-a')
    expect(JSON.parse(mockStore.get(KEY)!)).toEqual({
        id: ID,
        accepted: true,
        pending: { 'user-a': true },
    })

    mockTokenUser = 'user-b'
    coldStart()
    mockApiFetch.mockClear()
    await measurement.resendPendingPreference()
    expect(mockApiFetch).not.toHaveBeenCalled()

    mockTokenUser = 'user-a'
    coldStart()
    await measurement.resendPendingPreference()
    expect(calls('/users/me/ad-measurement').map(([, o]) => JSON.parse(o.body))).toEqual([
        { enabled: true, installationId: ID, source: 'signup', userAgent: WEBVIEW_UA },
    ])
    expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })
})

it('keeps a sign-up without an accepted install pending, and enrols once the install is accepted', async () => {
    const normal = mockApiFetch.getMockImplementation()!
    mockApiFetch.mockImplementationOnce(normal).mockRejectedValueOnce(new Error('offline'))
    await measurement.logAdSignup('user-a')
    expect(calls('/users/me/ad-measurement')).toHaveLength(0)
    expect(JSON.parse(mockStore.get(KEY)!)).toEqual({
        id: ID,
        accepted: false,
        pending: { 'user-a': true },
    })

    // The next launch: the bootstrap reports the install and resends in parallel.
    coldStart()
    mockApiFetch.mockClear()
    await Promise.all([measurement.startAdMeasurement(), measurement.resendPendingPreference()])
    expect(calls('/app-events/install')).toHaveLength(1)
    expect(calls('/users/me/ad-measurement').map(([, o]) => JSON.parse(o.body))).toEqual([
        { enabled: true, installationId: ID, source: 'signup', userAgent: WEBVIEW_UA },
    ])
    expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })
})

it('keeps a sign-up pending while the rollout is paused', async () => {
    config = { enabled: false, startedAt: null, metaAppId: null }
    await measurement.logAdSignup('user-a')
    expect(calls('/users/me/ad-measurement')).toHaveLength(0)
    expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ pending: { 'user-a': true } })
})

it('opts out from any client without an install or a country check', async () => {
    mockNative = false
    expect(await measurement.setAdMeasurement('user-a', false)).toEqual({ enabled: false, available: true })
    expect(mockApiFetch.mock.calls.map(([path, o]) => [path, o.method, o.body])).toEqual([
        ['/users/me/ad-measurement', 'PUT', '{"enabled":false,"source":"settings"}'],
    ])
})

it('names the installation when reading or opting in on Android only', async () => {
    await measurement.getAdMeasurement('user-a')
    await measurement.setAdMeasurement('user-a', true)
    expect(calls('/users/me/ad-measurement').map(([path]) => path)).toEqual([
        `/users/me/ad-measurement?installationId=${ID}`,
        '/users/me/ad-measurement',
    ])
    expect(JSON.parse(calls('/users/me/ad-measurement')[1][1].body)).toMatchObject({
        installationId: ID,
        userAgent: WEBVIEW_UA,
    })
    mockNative = false
    mockApiFetch.mockClear()
    await measurement.getAdMeasurement('user-a')
    expect(mockApiFetch.mock.calls.map(([path]) => path)).toEqual(['/users/me/ad-measurement'])
})

it('writes nothing to another account after a session change', async () => {
    mockSession = false
    await expect(measurement.setAdMeasurement('user-a', false)).rejects.toThrow('Session changed')
})

describe('a failed opt-out', () => {
    const optOutFails = async () => {
        mockNative = false
        mockApiFetch.mockRejectedValueOnce(new Error('offline'))
        await expect(measurement.setAdMeasurement('user-a', false)).rejects.toThrow('offline')
        coldStart()
        mockApiFetch.mockClear()
    }
    const sent = () => calls('/users/me/ad-measurement').map(([, o]) => [o.method, o.body])

    it('is sent again after a restart for the same user, on web too, and shows as off meanwhile', async () => {
        await optOutFails()
        expect(await measurement.getAdMeasurement('user-a')).toEqual({ enabled: false, available: true })
        mockApiFetch.mockClear()
        await measurement.resendPendingPreference()
        expect(sent()).toEqual([['PUT', '{"enabled":false,"source":"settings"}']])
        expect(mockNativeCall).not.toHaveBeenCalled()
        expect(calls('/app-events')).toHaveLength(0)
    })

    it('is never sent for another signed-in account', async () => {
        await optOutFails()
        mockTokenUser = 'user-b'
        await measurement.resendPendingPreference()
        expect(mockApiFetch).not.toHaveBeenCalled()
        expect((await measurement.getAdMeasurement('user-b')).enabled).toBe(true)
    })

    it('is forgotten once the API answers', async () => {
        await optOutFails()
        await measurement.resendPendingPreference()
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({})
        mockApiFetch.mockClear()
        await measurement.resendPendingPreference()
        expect(mockApiFetch).not.toHaveBeenCalled()
    })

    it('is withdrawn by the same user opting back in', async () => {
        await optOutFails()
        mockApiFetch.mockRejectedValueOnce(new Error('offline'))
        await expect(measurement.setAdMeasurement('user-a', true)).rejects.toThrow('offline')
        mockApiFetch.mockClear()
        await measurement.resendPendingPreference()
        expect(mockApiFetch).not.toHaveBeenCalled()
    })

    it("survives another account's opt-out on the same device", async () => {
        await optOutFails()
        mockTokenUser = 'user-b'
        mockApiFetch.mockRejectedValueOnce(new Error('offline'))
        await expect(measurement.setAdMeasurement('user-b', false)).rejects.toThrow('offline')
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ pending: { 'user-a': false, 'user-b': false } })

        mockTokenUser = 'user-a'
        coldStart()
        mockApiFetch.mockClear()
        await measurement.resendPendingPreference()
        expect(sent()).toEqual([['PUT', '{"enabled":false,"source":"settings"}']])
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ pending: { 'user-b': false } })
    })

    it('wins over a pending sign-up enrollment', async () => {
        await measurement.startAdMeasurement()
        mockApiFetch.mockRejectedValueOnce(new Error('offline'))
        await measurement.logAdSignup('user-a')
        mockApiFetch.mockRejectedValueOnce(new Error('offline'))
        await expect(measurement.setAdMeasurement('user-a', false)).rejects.toThrow('offline')
        coldStart()
        mockApiFetch.mockClear()
        await measurement.resendPendingPreference()
        expect(sent()).toEqual([['PUT', '{"enabled":false,"source":"settings"}']])
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })
    })
})

describe('a pending opt-out replayed at launch', () => {
    let release: () => void
    let landed: boolean[]
    const replayAndSwitch = (holdOptOut: boolean) => {
        mockNative = false
        landed = []
        mockStore.set(KEY, JSON.stringify({ pending: { 'user-a': false } }))
        mockApiFetch.mockImplementation(async (_path: string, options: Options) => {
            const { enabled } = JSON.parse(options.body!)
            if (holdOptOut && !enabled) await new Promise<void>((resolve) => (release = resolve))
            landed.push(enabled)
            return result({ enabled, available: true })
        })
    }
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

    it('lands before a switch turned on while it is in flight', async () => {
        replayAndSwitch(true)
        const replaying = measurement.resendPendingPreference()
        await flush()
        expect(mockApiFetch).toHaveBeenCalledTimes(1)
        const switching = measurement.setAdMeasurement('user-a', true)
        await flush()
        expect(mockApiFetch).toHaveBeenCalledTimes(1)
        release()
        await Promise.all([replaying, switching])
        expect(landed).toEqual([false, true])
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({})
    })

    it('is dropped when the switch is turned on before it goes out', async () => {
        replayAndSwitch(false)
        await Promise.all([measurement.resendPendingPreference(), measurement.setAdMeasurement('user-a', true)])
        expect(landed).toEqual([true])
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({})
    })
})

describe('convergence regressions', () => {
    afterEach(() => {
        mockIOSNative = false
    })

    it('preserves metaAppId across install retries so Meta referrer is not dropped', async () => {
        config = { enabled: true, startedAt: new Date(rollout).toISOString(), metaAppId: '987654321' }
        metaReferrer = {
            installReferrer: '{"source":{"data":"ab"}}',
            actualTimestamp: 1700000000,
            isCt: 1,
            provider: 'instagram',
        }
        mockApiFetch.mockImplementationOnce(async () => result(config))
        mockApiFetch.mockRejectedValueOnce(new Error('network_drop'))

        expect(await measurement.startAdMeasurement()).toBeNull()
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: false, metaAppId: '987654321' })

        // Retry after restart: skips /config, still queries getMetaInstallReferrer with persisted metaAppId
        coldStart()
        mockApiFetch.mockImplementation(async (path: string) => {
            if (path === '/app-events/install')
                return { ok: true, status: 202, json: async () => ({ accepted: true, installationId: ID }) }
            return result(config)
        })
        expect(await measurement.startAdMeasurement()).toBe(ID)
        const installCall = calls('/app-events/install').at(-1)!
        expect(JSON.parse(installCall[1].body)).toMatchObject({
            installationId: ID,
            metaInstallReferrer: { installReferrer: '{"source":{"data":"ab"}}', provider: 'instagram' },
        })
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })
    })

    it('sends x-peanut-client-platform: ios header on iOS native preference requests', async () => {
        mockNative = false
        mockIOSNative = true
        mockApiFetch.mockResolvedValueOnce(result({ enabled: false, available: false }))
        await measurement.getAdMeasurement('user-a')
        expect(mockApiFetch).toHaveBeenCalledWith(
            '/users/me/ad-measurement',
            expect.objectContaining({ headers: { 'x-peanut-client-platform': 'ios' } })
        )
    })
})

describe('iOS install attribution and ATT preference writes', () => {
    const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
    const IDFA = '38400000-8cf0-11bd-b23e-10b96e40000d'

    beforeEach(() => {
        mockNative = false
        mockIOSNative = true
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: IOS_UA })
    })

    it('reports iOS first open with AdServices token and first-launch age, without IDFA, and deduplicates after acceptance', async () => {
        const firstLaunchIso = new Date(now - 2 * 60 * 60_000).toISOString()
        iosFirstLaunchAt = firstLaunchIso
        adServicesToken = 'adservices-token-abc123'

        const ids = await Promise.all([
            measurement.startIosInstallAttribution(),
            measurement.startIosInstallAttribution(),
        ])
        expect(ids).toEqual([ID, ID])
        expect(calls('/app-events/install')).toHaveLength(1)

        const payload = JSON.parse(calls('/app-events/install')[0][1].body)
        expect(payload).toEqual({
            installationId: ID,
            installedAt: firstLaunchIso,
            platform: 'IOS',
            userAgent: IOS_UA,
            appleAttributionToken: 'adservices-token-abc123',
        })
        expect(payload.idfa).toBeUndefined()
        expect(payload.advertisingId).toBeUndefined()
        expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })

        coldStart()
        mockApiFetch.mockClear()
        expect(await measurement.startIosInstallAttribution()).toBe(ID)
        expect(mockApiFetch).not.toHaveBeenCalled()
    })

    it('omits appleAttributionToken when AdServices returns null and skips installs older than the report window', async () => {
        iosFirstLaunchAt = new Date(now - 25 * 60 * 60_000).toISOString()
        adServicesToken = 'stale-token'
        expect(await measurement.startIosInstallAttribution()).toBeNull()
        expect(calls('/app-events/install')).toHaveLength(0)

        iosFirstLaunchAt = new Date(now - 30 * 60_000).toISOString()
        adServicesToken = null
        expect(await measurement.startIosInstallAttribution()).toBe(ID)
        const payload = JSON.parse(calls('/app-events/install')[0][1].body)
        expect(payload).toEqual({
            installationId: ID,
            installedAt: iosFirstLaunchAt,
            platform: 'IOS',
            userAgent: IOS_UA,
        })
        expect(payload.appleAttributionToken).toBeUndefined()
    })

    describe('Apple Search Ads retry', () => {
        const tokens = () => calls('/app-events/install').map(([, options]) => JSON.parse(options.body))

        beforeEach(() => {
            adServicesToken = 'token-1'
            asaRetryable = true
        })

        it('reports the accepted install again on a later launch with a fresh token, until the API resolves it', async () => {
            expect(await measurement.startIosInstallAttribution()).toBe(ID)
            expect(JSON.parse(mockStore.get(KEY)!)).toEqual({
                id: ID,
                accepted: true,
                asaRetry: { attempts: 0, since: now },
            })

            coldStart()
            adServicesToken = 'token-2'
            asaRetryable = false
            expect(await measurement.startIosInstallAttribution()).toBe(ID)
            expect(tokens().map((body) => [body.installationId, body.appleAttributionToken])).toEqual([
                [ID, 'token-1'],
                [ID, 'token-2'],
            ])
            expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })

            coldStart()
            expect(await measurement.startIosInstallAttribution()).toBe(ID)
            expect(calls('/app-events/install')).toHaveLength(2)
        })

        it('reports at most 3 more times, once per launch', async () => {
            await measurement.startIosInstallAttribution()
            for (let launch = 0; launch < 5; launch++) {
                coldStart()
                await Promise.all([measurement.startIosInstallAttribution(), measurement.startIosInstallAttribution()])
            }
            expect(calls('/app-events/install')).toHaveLength(4)
            expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })
        })

        it('stops 24 hours after the first failure', async () => {
            await measurement.startIosInstallAttribution()
            now += 24 * 60 * 60_000
            coldStart()
            expect(await measurement.startIosInstallAttribution()).toBe(ID)
            expect(calls('/app-events/install')).toHaveLength(1)
            expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })
        })

        it('waits for a launch with a token, and counts a failed report as an attempt', async () => {
            await measurement.startIosInstallAttribution()

            coldStart()
            adServicesToken = null
            expect(await measurement.startIosInstallAttribution()).toBe(ID)
            expect(calls('/app-events/install')).toHaveLength(1)
            expect(JSON.parse(mockStore.get(KEY)!).asaRetry).toEqual({ attempts: 0, since: now })

            coldStart()
            adServicesToken = 'token-2'
            installStatus = 429
            expect(await measurement.startIosInstallAttribution()).toBe(ID)
            expect(calls('/app-events/install')).toHaveLength(2)
            expect(JSON.parse(mockStore.get(KEY)!).asaRetry).toEqual({ attempts: 1, since: now })
        })

        it('never retries when the API does not ask, as an older API never does', async () => {
            asaRetryable = false
            await measurement.startIosInstallAttribution()
            expect(JSON.parse(mockStore.get(KEY)!)).toEqual({ id: ID, accepted: true })
            coldStart()
            await measurement.startIosInstallAttribution()
            expect(calls('/app-events/install')).toHaveLength(1)
        })
    })

    it('persists authorized ATT preference with IDFA, source=att, and iOS platform header', async () => {
        mockStore.set(KEY, JSON.stringify({ id: ID, accepted: true }))

        const response = await measurement.persistIosAttPreference('user-a', {
            status: 'authorized',
            idfa: IDFA,
        })
        expect(response).toEqual({ enabled: true, available: true })

        const prefCalls = calls('/users/me/ad-measurement')
        expect(prefCalls).toHaveLength(1)
        expect(prefCalls[0][1]).toMatchObject({
            method: 'PUT',
            headers: { 'x-peanut-client-platform': 'ios' },
        })
        expect(JSON.parse(prefCalls[0][1].body)).toEqual({
            enabled: true,
            source: 'att',
            attStatus: 'authorized',
            idfa: IDFA,
            installationId: ID,
            userAgent: IOS_UA,
        })
    })

    it('persists denied ATT preference without IDFA', async () => {
        mockStore.set(KEY, JSON.stringify({ id: ID, accepted: true }))

        const response = await measurement.persistIosAttPreference('user-a', {
            status: 'denied',
            idfa: IDFA,
        })
        expect(response).toEqual({ enabled: false, available: true })

        const payload = JSON.parse(calls('/users/me/ad-measurement')[0][1].body)
        expect(payload).toEqual({
            enabled: false,
            source: 'att',
            attStatus: 'denied',
            installationId: ID,
            userAgent: IOS_UA,
        })
        expect(payload.idfa).toBeUndefined()
    })

    it('returns refused HTTP 200 { enabled: false, available: false } response intact', async () => {
        mockStore.set(KEY, JSON.stringify({ id: ID, accepted: true }))
        mockApiFetch.mockResolvedValueOnce(result({ enabled: false, available: false }))

        const response = await measurement.persistIosAttPreference('user-a', {
            status: 'authorized',
            idfa: IDFA,
        })
        expect(response).toEqual({ enabled: false, available: false })
    })

    it('returns null without throwing when ATT preference write fails', async () => {
        mockStore.set(KEY, JSON.stringify({ id: ID, accepted: true }))
        mockApiFetch.mockRejectedValueOnce(new Error('network_failure'))

        await expect(
            measurement.persistIosAttPreference('user-a', { status: 'authorized', idfa: IDFA })
        ).resolves.toBeNull()
    })
})
