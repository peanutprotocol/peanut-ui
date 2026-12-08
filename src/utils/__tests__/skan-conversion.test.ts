// syncSkanConversion feeds X's App Store attribution (TASK-25637): iOS native
// only, the deposit value once per install, and never a lower value after it.
import { syncSkanConversion } from '../skan-conversion'
import { isAndroidNative, isIOSNative } from '../capacitor'

const updateConversionValue = jest.fn()
const store = new Map<string, string>()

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

const mockIsIOSNative = isIOSNative as jest.MockedFunction<typeof isIOSNative>
const mockIsAndroidNative = isAndroidNative as jest.MockedFunction<typeof isAndroidNative>

describe('syncSkanConversion', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        store.clear()
        mockIsIOSNative.mockReturnValue(false)
        mockIsAndroidNative.mockReturnValue(false)
        updateConversionValue.mockResolvedValue({ value: true })
        pluginImplementation.updateConversionValue = updateConversionValue
    })

    it.each([
        ['web', () => {}],
        ['Android', () => mockIsAndroidNative.mockReturnValue(true)],
    ])('does nothing on %s', async (_platform, setPlatform) => {
        setPlatform()
        await syncSkanConversion(undefined)
        await syncSkanConversion(true)
        expect(updateConversionValue).not.toHaveBeenCalled()
        expect(store.size).toBe(0)
    })

    it('on iOS opens the window once, then sends the deposit value once', async () => {
        mockIsIOSNative.mockReturnValue(true)
        await syncSkanConversion(undefined)
        await syncSkanConversion(false)
        await syncSkanConversion(true)
        await syncSkanConversion(true)
        await syncSkanConversion(undefined)
        expect(updateConversionValue.mock.calls.map(([options]) => options)).toEqual([
            { fine: 0, coarse: 'low' },
            { fine: 63, coarse: 'high' },
        ])
    })

    it('never sends the deposit value for an account that deposited before this install', async () => {
        mockIsIOSNative.mockReturnValue(true)
        await syncSkanConversion(undefined)
        await syncSkanConversion(true)
        await syncSkanConversion(true)
        expect(updateConversionValue.mock.calls.map(([options]) => options.fine)).toEqual([0])
        expect(store.get('skan-conversion-state')).toBe('prior')
    })

    it('keeps call order when a launch and the deposit arrive together', async () => {
        mockIsIOSNative.mockReturnValue(true)
        await syncSkanConversion(false)
        await Promise.all([syncSkanConversion(undefined), syncSkanConversion(true)])
        expect(updateConversionValue.mock.calls.map(([options]) => options.fine)).toEqual([0, 63])
        expect(store.get('skan-conversion-state')).toBe('deposit')
    })

    it('stores nothing when the binary has no plugin, so a newer binary retries', async () => {
        mockIsIOSNative.mockReturnValue(true)
        updateConversionValue.mockRejectedValue(new Error('"SkanConversion" plugin is not implemented on ios'))
        await syncSkanConversion(false)
        expect(store.size).toBe(0)
        updateConversionValue.mockResolvedValue({ value: true })
        await syncSkanConversion(false)
        await syncSkanConversion(true)
        expect(store.get('skan-conversion-state')).toBe('deposit')
    })
})
