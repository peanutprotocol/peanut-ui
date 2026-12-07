// clipboardHasStrings gates the deferred-link clipboard read: prompt-free on
// iOS and Android native, and silently false everywhere the plugin can't
// answer (web, older binaries running OTA'd JS).
import { clipboardHasStrings } from '../clipboard-detect'
import { isAndroidNative, isIOSNative } from '../capacitor'

const hasStrings = jest.fn()

jest.mock('@capacitor/core', () => ({
    registerPlugin: jest.fn(() => ({ hasStrings: () => hasStrings() })),
}))

jest.mock('../capacitor', () => ({
    isIOSNative: jest.fn(() => false),
    isAndroidNative: jest.fn(() => false),
    isNativeBridge: jest.fn(() => true),
}))

const mockIsIOSNative = isIOSNative as jest.MockedFunction<typeof isIOSNative>
const mockIsAndroidNative = isAndroidNative as jest.MockedFunction<typeof isAndroidNative>

describe('clipboardHasStrings', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockIsIOSNative.mockReturnValue(false)
        mockIsAndroidNative.mockReturnValue(false)
    })

    it('returns false on the web without touching the plugin', async () => {
        await expect(clipboardHasStrings()).resolves.toBe(false)
        expect(hasStrings).not.toHaveBeenCalled()
    })

    it.each([
        ['iOS', mockIsIOSNative],
        ['Android', mockIsAndroidNative],
    ])('returns the native answer on %s', async (_platform, mockPlatform) => {
        mockPlatform.mockReturnValue(true)
        hasStrings.mockResolvedValue({ value: true })
        await expect(clipboardHasStrings()).resolves.toBe(true)

        hasStrings.mockResolvedValue({ value: false })
        await expect(clipboardHasStrings()).resolves.toBe(false)
    })

    it('returns false when the plugin is unavailable (older binary)', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        hasStrings.mockRejectedValue(new Error('"ClipboardDetect" plugin is not implemented on android'))
        await expect(clipboardHasStrings()).resolves.toBe(false)
    })
})
