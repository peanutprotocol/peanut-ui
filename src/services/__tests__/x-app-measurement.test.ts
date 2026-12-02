const mockApiFetch = jest.fn()
const mockNativeCall = jest.fn()
const mockStore = new Map<string, string>()
let mockNative = true
let mockCapture = true
let mockDemo = false
let mockSession = true
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
jest.mock('@/utils/capacitor', () => ({ isAndroidNative: () => mockNative, isNativeBridge: () => mockNative }))
jest.mock('@/utils/posthog-setup', () => ({ isAnalyticsCaptureBuild: () => mockCapture }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => mockDemo }))
jest.mock('@/utils/native-capability', () => ({
    nativeCapability: () => ({ call: (...args: unknown[]) => mockNativeCall(...args) }),
}))
jest.mock('@/utils/session-fence', () => ({ captureSessionFence: () => ({ current: () => mockSession }) }))
jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: async ({ key }: { key: string }) => ({ value: mockStore.get(key) ?? null }),
        set: async ({ key, value }: { key: string; value: string }) => {
            mockStore.set(key, value)
        },
        remove: async ({ key }: { key: string }) => {
            mockStore.delete(key)
        },
    },
}))

const result = (body: object) => ({ ok: true, json: async () => body })
const rollout = '2026-12-01T00:00:00.000Z'
const installedAt = Date.parse('2026-12-02T00:00:00.000Z')
let measurement: typeof import('../x-app-measurement')
beforeEach(() => {
    jest.resetModules()
    jest.clearAllMocks()
    mockStore.clear()
    mockNative = true
    mockCapture = true
    mockDemo = false
    mockSession = true
    mockNativeCall.mockResolvedValue({ installedAt })
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
        configurable: true,
        value: () => 'a1111111-1111-4111-8111-111111111111',
    })
    mockApiFetch.mockImplementation(
        async (path: string, options?: { method?: string; body?: string; beforeDispatch?: () => boolean }) => {
            if (options?.beforeDispatch && !options.beforeDispatch()) throw new Error('Session changed')
            if (path === '/app-events/config') return result({ enabled: true, startedAt: rollout })
            if (path === '/app-events/install') return result({ accepted: true })
            return result({ enabled: options?.body ? JSON.parse(options.body).enabled : false })
        }
    )
    measurement = require('../x-app-measurement')
})

it.each(['web/ios', 'preview', 'demo'])('sends nothing for %s', async (scenario) => {
    if (scenario === 'web/ios') mockNative = false
    if (scenario === 'preview') mockCapture = false
    if (scenario === 'demo') mockDemo = true
    await measurement.startXAppMeasurement()
    await measurement.logXSignup('user-a')
    expect(mockApiFetch).not.toHaveBeenCalled()
})

it('does not send an install when country/config is ineligible or the binary has no method', async () => {
    mockApiFetch.mockResolvedValue(result({ enabled: false, startedAt: null }))
    expect(await measurement.startXAppMeasurement()).toBeNull()
    expect(mockNativeCall).not.toHaveBeenCalled()
    jest.resetModules()
    measurement = require('../x-app-measurement')
    mockApiFetch.mockResolvedValue(result({ enabled: true, startedAt: rollout }))
    mockNativeCall.mockResolvedValue({ installedAt: null })
    expect(await measurement.startXAppMeasurement()).toBeNull()
    expect(mockApiFetch.mock.calls.some(([path]) => path === '/app-events/install')).toBe(false)
})

it('never counts an older app receiving an update as a new install', async () => {
    mockNativeCall.mockResolvedValue({ installedAt: Date.parse('2026-10-01') })
    expect(await measurement.startXAppMeasurement()).toBeNull()
    expect(mockApiFetch).toHaveBeenCalledTimes(1)
})

it('shares a single install request across concurrent mounts', async () => {
    const ids = await Promise.all([measurement.startXAppMeasurement(), measurement.startXAppMeasurement()])
    expect(ids[0]).toBe(ids[1])
    const installs = mockApiFetch.mock.calls.filter(([path]) => path === '/app-events/install')
    expect(installs).toHaveLength(1)
    expect(JSON.parse(installs[0][1].body)).toEqual({
        installationId: ids[0],
        installedAt: new Date(installedAt).toISOString(),
        platform: 'ANDROID',
    })
})

it('retries a lost install response with the persisted installation identity', async () => {
    const normal = mockApiFetch.getMockImplementation()!
    let failed = false
    mockApiFetch.mockImplementation((path: string, options?: object) => {
        if (path === '/app-events/install' && !failed) {
            failed = true
            throw new Error('offline')
        }
        return normal(path, options)
    })
    expect(await measurement.startXAppMeasurement()).toBeNull()
    const stored = mockStore.get('peanut.x-app-events.installation')
    expect(await measurement.startXAppMeasurement()).toBe(stored)
    const installs = mockApiFetch.mock.calls.filter(([path]) => path === '/app-events/install')
    expect(installs.map(([, options]) => JSON.parse(options.body).installationId)).toEqual([stored, stored])
})

it('does not enroll an existing login without a pending signup', async () => {
    await measurement.retryXAppMeasurement('user-a')
    expect(mockApiFetch).not.toHaveBeenCalled()
    await measurement.logXSignup('user-a')
    expect(mockApiFetch).toHaveBeenLastCalledWith(
        '/users/me/ad-measurement',
        expect.objectContaining({ method: 'PUT' })
    )
    expect(mockStore.has('peanut.x-app-events.pending.user-a')).toBe(false)
})

it('keeps a failed withdrawal for recovery and never re-enrolls from signup', async () => {
    mockApiFetch.mockRejectedValueOnce(new Error('offline'))
    await expect(measurement.setAdMeasurement('user-a', false)).rejects.toThrow('offline')
    expect(mockStore.get('peanut.x-app-events.pending.user-a')).toBe('disable')
    await measurement.logXSignup('user-a')
    expect(mockApiFetch).toHaveBeenCalledTimes(1)
    await expect(measurement.retryXAppMeasurement('user-a')).resolves.toBe(false)
    expect(mockApiFetch).toHaveBeenLastCalledWith(
        '/users/me/ad-measurement',
        expect.objectContaining({ body: '{"enabled":false}' })
    )
    expect(mockStore.has('peanut.x-app-events.pending.user-a')).toBe(false)
})

it('allows withdrawal without registering an install or checking country eligibility', async () => {
    await measurement.setAdMeasurement('user-a', false)
    expect(mockNativeCall).not.toHaveBeenCalled()
    expect(mockApiFetch.mock.calls.map(([path]) => path)).toEqual(['/users/me/ad-measurement'])
})

it('does not write another account after a session change during native work', async () => {
    mockNativeCall.mockImplementation(async () => {
        mockSession = false
        return { installedAt }
    })
    await measurement.logXSignup('user-a')
    expect(
        mockApiFetch.mock.calls.filter(
            ([path, options]) => path === '/users/me/ad-measurement' && options.beforeDispatch()
        )
    ).toHaveLength(0)
    expect(mockStore.get('peanut.x-app-events.pending.user-a')).toBe('signup')
})

it('a withdrawal wins over an enrollment already awaiting its response', async () => {
    let finish!: () => void
    let entered!: () => void
    const inFlight = new Promise<void>((resolve) => {
        entered = resolve
    })
    const normal = mockApiFetch.getMockImplementation()!
    mockApiFetch.mockImplementation(async (path: string, options?: { body?: string }) => {
        if (path === '/users/me/ad-measurement' && options?.body && JSON.parse(options.body).enabled) {
            entered()
            await new Promise<void>((resolve) => {
                finish = resolve
            })
            return result({ enabled: true })
        }
        return normal(path, options)
    })
    const signup = measurement.logXSignup('user-a')
    await inFlight
    const withdrawal = measurement.setAdMeasurement('user-a', false)
    finish()
    await signup
    await expect(withdrawal).resolves.toBe(false)
    expect(mockApiFetch).toHaveBeenLastCalledWith(
        '/users/me/ad-measurement',
        expect.objectContaining({ body: '{"enabled":false}' })
    )
    expect(mockStore.get('peanut.x-app-events.opt-out.user-a')).toBe('1')
})

it('rejects malformed configuration instead of enrolling', async () => {
    mockApiFetch.mockResolvedValue(result({ enabled: 'true', startedAt: rollout }))
    expect(await measurement.startXAppMeasurement()).toBeNull()
    expect(mockNativeCall).not.toHaveBeenCalled()
})

it('keeps a withdrawal pending when its acknowledgement is malformed', async () => {
    mockApiFetch.mockResolvedValue(result({ enabled: 'false' }))
    await expect(measurement.setAdMeasurement('user-a', false)).rejects.toThrow()
    expect(mockStore.get('peanut.x-app-events.pending.user-a')).toBe('disable')
    expect(mockStore.get('peanut.x-app-events.opt-out.user-a')).toBe('1')
})
