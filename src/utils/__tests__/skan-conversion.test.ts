// syncSkanConversion feeds SKAdNetwork 4 App Store attribution (TASK-25637): iOS native
// only, server-driven monotonic values, prior-user guard, lockWindow, and daily re-assertion.
import {
    decideSkanUpdate,
    SKAN_REASSERT_INTERVAL_MS,
    SKAN_STATE_KEY,
    syncSkanConversion,
    type SkanStoredState,
} from '../skan-conversion'
import { isAndroidNative, isIOSNative } from '../capacitor'

const updateConversionValue = jest.fn()
const getFirstLaunchAt = jest.fn()
const mockApiFetch = jest.fn()
const store = new Map<string, string>()
let mockSession = true
let mockDemo = false

// skan-conversion registers its plugin at import, so the implementation lives in the hoisted factory.
jest.mock('@capacitor/core', () => {
    const implementation: Record<string, unknown> = {}
    return {
        implementation,
        registerPlugin: jest.fn(() =>
            jest
                .requireActual('../__mocks__/capacitor-plugin-proxy')
                .createPluginProxy(implementation, 'SkanConversion')
        ),
    }
})
const pluginImplementation: Record<string, unknown> = jest.requireMock('@capacitor/core').implementation

jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: jest.fn(async ({ key }: { key: string }) => ({ value: store.get(key) ?? null })),
        set: jest.fn(async ({ key, value }: { key: string; value: string }) => void store.set(key, value)),
    },
}))

jest.mock('../capacitor', () => ({
    isIOSNative: jest.fn(() => false),
    isAndroidNative: jest.fn(() => false),
    isNativeBridge: jest.fn(() => true),
}))

jest.mock('../api-fetch', () => ({
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}))

jest.mock('../session-fence', () => ({
    captureSessionFence: () => ({ current: () => mockSession }),
}))

jest.mock('../demo', () => ({
    isDemoMode: () => mockDemo,
}))

const mockIsIOSNative = isIOSNative as jest.MockedFunction<typeof isIOSNative>
const mockIsAndroidNative = isAndroidNative as jest.MockedFunction<typeof isAndroidNative>
const okJson = (body: object) => ({ ok: true, json: async () => body })

const FIRST_LAUNCH_ISO = '2026-12-08T10:00:00.000Z'

describe('decideSkanUpdate', () => {
    const baseState: SkanStoredState = {
        started: true,
        firstLaunchAt: FIRST_LAUNCH_ISO,
        lastFine: 10,
        lastCoarse: 'low',
        locked: false,
        lastAssertedAt: Date.parse(FIRST_LAUNCH_ISO),
    }

    it('rejects ineligible accounts, locked installs, and downgrades', () => {
        expect(
            decideSkanUpdate(
                baseState,
                { eligible: false, fineValue: 63, coarseValue: 'high' },
                baseState.lastAssertedAt
            )
        ).toEqual({ send: false, reason: 'ineligible' })
        expect(
            decideSkanUpdate(
                { ...baseState, locked: true },
                { eligible: true, fineValue: 63, coarseValue: 'high' },
                baseState.lastAssertedAt + SKAN_REASSERT_INTERVAL_MS * 2
            )
        ).toEqual({ send: false, reason: 'locked' })
        expect(
            decideSkanUpdate(baseState, { eligible: true, fineValue: 5, coarseValue: 'low' }, baseState.lastAssertedAt)
        ).toEqual({ send: false, reason: 'downgrade' })
    })

    it('triggers on fine upgrade, lockWindow, or 24h re-assertion', () => {
        expect(
            decideSkanUpdate(
                baseState,
                { eligible: true, fineValue: 40, coarseValue: 'medium', lockWindow: false },
                baseState.lastAssertedAt + 1000
            )
        ).toEqual({ send: true, fine: 40, coarse: 'medium', lockWindow: false, reason: 'upgrade' })

        expect(
            decideSkanUpdate(
                baseState,
                { eligible: true, fineValue: 10, coarseValue: 'low', lockWindow: true },
                baseState.lastAssertedAt + 1000
            )
        ).toEqual({ send: true, fine: 10, coarse: 'low', lockWindow: true, reason: 'lock' })

        expect(
            decideSkanUpdate(
                baseState,
                { eligible: true, fineValue: 10, coarseValue: 'low', lockWindow: false },
                baseState.lastAssertedAt + SKAN_REASSERT_INTERVAL_MS - 1
            )
        ).toEqual({ send: false, reason: 'up_to_date' })

        expect(
            decideSkanUpdate(
                baseState,
                { eligible: true, fineValue: 10, coarseValue: 'low', lockWindow: false },
                baseState.lastAssertedAt + SKAN_REASSERT_INTERVAL_MS
            )
        ).toEqual({ send: true, fine: 10, coarse: 'low', lockWindow: false, reason: 'reassert' })
    })
})

describe('syncSkanConversion', () => {
    let now = Date.parse(FIRST_LAUNCH_ISO)

    beforeEach(() => {
        jest.clearAllMocks()
        store.clear()
        mockIsIOSNative.mockReturnValue(false)
        mockIsAndroidNative.mockReturnValue(false)
        mockSession = true
        mockDemo = false
        now = Date.parse(FIRST_LAUNCH_ISO)
        jest.spyOn(Date, 'now').mockImplementation(() => now)
        updateConversionValue.mockResolvedValue({ value: true })
        getFirstLaunchAt.mockResolvedValue({ firstLaunchAt: FIRST_LAUNCH_ISO })
        pluginImplementation.updateConversionValue = updateConversionValue
        pluginImplementation.getFirstLaunchAt = getFirstLaunchAt
        mockApiFetch.mockResolvedValue(
            okJson({ eligible: true, fineValue: 10, coarseValue: 'low', lockWindow: false, schemaVersion: 1 })
        )
    })

    afterEach(() => {
        jest.restoreAllMocks()
    })

    it.each([
        ['web', () => {}],
        ['Android', () => mockIsAndroidNative.mockReturnValue(true)],
        [
            'demo mode',
            () => {
                mockIsIOSNative.mockReturnValue(true)
                mockDemo = true
            },
        ],
    ])('does nothing on %s', async (_platform, setPlatform) => {
        setPlatform()
        await syncSkanConversion(undefined)
        await syncSkanConversion('user-1')
        expect(updateConversionValue).not.toHaveBeenCalled()
        expect(mockApiFetch).not.toHaveBeenCalled()
        expect(store.size).toBe(0)
    })

    it('opens the SKAN window on iOS Launch #1 using native firstLaunchAt and upgrades monotonically', async () => {
        mockIsIOSNative.mockReturnValue(true)
        await syncSkanConversion(undefined)
        expect(updateConversionValue).toHaveBeenCalledWith({ fine: 0, coarse: 'low', lockWindow: false })
        expect(mockApiFetch).not.toHaveBeenCalled()

        mockApiFetch.mockResolvedValueOnce(
            okJson({ eligible: true, fineValue: 40, coarseValue: 'medium', lockWindow: false, schemaVersion: 1 })
        )
        await syncSkanConversion('user-1')
        expect(mockApiFetch).toHaveBeenCalledWith(
            `/users/me/ad-measurement/skan?firstLaunchAt=${encodeURIComponent(FIRST_LAUNCH_ISO)}`,
            expect.objectContaining({ method: 'GET', redactTelemetry: true })
        )

        // Same value within 24h does not re-send.
        mockApiFetch.mockResolvedValueOnce(
            okJson({ eligible: true, fineValue: 40, coarseValue: 'medium', lockWindow: false, schemaVersion: 1 })
        )
        now += 60_000
        await syncSkanConversion('user-1')

        // Downgrade from server is ignored.
        mockApiFetch.mockResolvedValueOnce(
            okJson({ eligible: true, fineValue: 20, coarseValue: 'low', lockWindow: false, schemaVersion: 1 })
        )
        now += SKAN_REASSERT_INTERVAL_MS
        await syncSkanConversion('user-1')

        // Lock window upgrades to 63/high and stops future queries.
        mockApiFetch.mockResolvedValueOnce(
            okJson({ eligible: true, fineValue: 63, coarseValue: 'high', lockWindow: true, schemaVersion: 1 })
        )
        await syncSkanConversion('user-1')
        const callsAfterLock = mockApiFetch.mock.calls.length
        await syncSkanConversion('user-1')
        expect(mockApiFetch).toHaveBeenCalledTimes(callsAfterLock)

        expect(updateConversionValue.mock.calls.map(([options]) => options)).toEqual([
            { fine: 0, coarse: 'low', lockWindow: false },
            { fine: 40, coarse: 'medium', lockWindow: false },
            { fine: 63, coarse: 'high', lockWindow: true },
        ])
    })

    it('never updates SKAN when the server marks a prior account ineligible', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockApiFetch.mockResolvedValue(
            okJson({ eligible: false, fineValue: 63, coarseValue: 'high', lockWindow: true, schemaVersion: 1 })
        )
        await syncSkanConversion('prior-user')
        await syncSkanConversion('prior-user')
        expect(updateConversionValue.mock.calls.map(([options]) => options)).toEqual([
            { fine: 0, coarse: 'low', lockWindow: false },
        ])
        expect(JSON.parse(store.get(SKAN_STATE_KEY)!)).toMatchObject({
            started: true,
            firstLaunchAt: FIRST_LAUNCH_ISO,
            lastFine: 0,
            lastCoarse: 'low',
            locked: false,
        })
    })

    it('re-asserts an unchanged value after 24 hours so SKAN 4 Windows 2 and 3 are never empty', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockApiFetch.mockResolvedValue(
            okJson({ eligible: true, fineValue: 40, coarseValue: 'medium', lockWindow: false, schemaVersion: 1 })
        )
        await syncSkanConversion('user-1')
        // 12 hours later: still inside cooldown -> no duplicate native call
        now += 12 * 60 * 60_000
        await syncSkanConversion('user-1')
        expect(updateConversionValue).toHaveBeenCalledTimes(2)

        // 24 hours after last assertion (Window 2 / Day 3): re-asserts 40/medium
        now += 12 * 60 * 60_000
        await syncSkanConversion('user-1')
        expect(updateConversionValue.mock.calls.map(([options]) => options)).toEqual([
            { fine: 0, coarse: 'low', lockWindow: false },
            { fine: 40, coarse: 'medium', lockWindow: false },
            { fine: 40, coarse: 'medium', lockWindow: false },
        ])
    })

    it('falls back to a JS ISO timestamp when getFirstLaunchAt returns null', async () => {
        mockIsIOSNative.mockReturnValue(true)
        getFirstLaunchAt.mockResolvedValue({ firstLaunchAt: null })
        await syncSkanConversion('user-1')
        expect(JSON.parse(store.get(SKAN_STATE_KEY)!).firstLaunchAt).toBe(FIRST_LAUNCH_ISO)
    })

    it('stores nothing when the binary has no plugin, so a newer binary retries', async () => {
        mockIsIOSNative.mockReturnValue(true)
        updateConversionValue.mockRejectedValue(new Error('"SkanConversion" plugin is not implemented on ios'))
        await syncSkanConversion('user-1')
        expect(store.size).toBe(0)
        expect(mockApiFetch).not.toHaveBeenCalled()

        updateConversionValue.mockResolvedValue({ value: true })
        await syncSkanConversion('user-1')
        expect(JSON.parse(store.get(SKAN_STATE_KEY)!)).toMatchObject({ started: true, lastFine: 10 })
    })

    it('aborts the server fetch when the session fence trips', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockApiFetch.mockImplementationOnce(async (_url: string, opts: { beforeDispatch?: () => boolean }) => {
            if (opts?.beforeDispatch && !opts.beforeDispatch()) throw new Error('Session changed')
            return okJson({ eligible: true, fineValue: 63, coarseValue: 'high', lockWindow: true })
        })
        mockSession = false
        await syncSkanConversion('user-1')
        expect(updateConversionValue).toHaveBeenCalledTimes(1)
        expect(JSON.parse(store.get(SKAN_STATE_KEY)!).lastFine).toBe(0)
    })
})
