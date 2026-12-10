jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * Guards the analytics-emit gating in locale-store (TASK-20922): dedupe,
 * register-always vs $set-only-on-identified-change, and the fence that keeps
 * a posthog failure from breaking i18n. Module state (`current`) is reset via
 * jest.isolateModules per test.
 */

import { APP_RELEASE } from '@/constants/app-release'

const mockRegister = jest.fn()
const mockSetPersonPropertiesForFlags = jest.fn()
const mockReloadFeatureFlags = jest.fn()
const mockSetPersonProperties = jest.fn()
const mockIsIdentified = jest.fn()

jest.mock('posthog-js', () => ({
    __esModule: true,
    default: {
        register: (...args: unknown[]) => mockRegister(...args),
        setPersonPropertiesForFlags: (...args: unknown[]) => mockSetPersonPropertiesForFlags(...args),
        reloadFeatureFlags: (...args: unknown[]) => mockReloadFeatureFlags(...args),
        setPersonProperties: (...args: unknown[]) => mockSetPersonProperties(...args),
        _isIdentified: (...args: unknown[]) => mockIsIdentified(...args),
    },
}))

// module-level so it applies to every isolateModules registry freshStore builds
const mockCookiesGet = jest.fn()
const mockCookiesSet = jest.fn()

jest.mock('js-cookie', () => ({
    __esModule: true,
    default: {
        get: (...args: unknown[]) => mockCookiesGet(...args),
        set: (...args: unknown[]) => mockCookiesSet(...args),
    },
}))

const mockIsCapacitor = jest.fn()
const mockIsNativeBridge = jest.fn()
const mockGetPlatform = jest.fn()

jest.mock('@/utils/capacitor', () => ({
    isCapacitor: () => mockIsCapacitor(),
    isNativeBridge: () => mockIsNativeBridge(),
    getPlatform: () => mockGetPlatform(),
}))

const mockGetLanguageTag = jest.fn()

jest.mock('@capacitor/device', () => ({
    Device: { getLanguageTag: (...args: unknown[]) => mockGetLanguageTag(...args) },
}))

// survives freshStore's module reset, like the device's real Preferences
const mockPrefs = new Map<string, string>()

jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: async ({ key }: { key: string }) => ({ value: mockPrefs.get(key) ?? null }),
        set: async ({ key, value }: { key: string; value: string }) => void mockPrefs.set(key, value),
        remove: async ({ key }: { key: string }) => void mockPrefs.delete(key),
    },
}))

const mockGetBinaryInfo = jest.fn()
const mockGetCachedBinaryVersion = jest.fn()

// Mocked at the consumer boundary, not as @capacitor/app: a module mock of the
// plugin here collided with another suite's virtual mock of it in the same
// worker and made that suite read the real plugin.
jest.mock('@/utils/app-version', () => ({
    getBinaryInfo: (...args: unknown[]) => mockGetBinaryInfo(...args),
    getCachedBinaryInfo: (...args: unknown[]) => mockGetBinaryInfo(...args),
    getCachedBinaryVersion: () => mockGetCachedBinaryVersion(),
}))

function setNavigatorLanguage(value: string): void {
    Object.defineProperty(navigator, 'language', { value, configurable: true })
    Object.defineProperty(navigator, 'languages', { value: [value], configurable: true })
}

const realLocalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')!

function stubLocalStorage(get: () => Storage | null): void {
    Object.defineProperty(window, 'localStorage', { get, configurable: true })
}

afterEach(() => {
    jest.useRealTimers()
    Object.defineProperty(window, 'localStorage', realLocalStorage)
    window.localStorage.clear()
})

type LocaleStore = typeof import('../locale-store')

function freshStore(): LocaleStore {
    let store: LocaleStore
    jest.isolateModules(() => {
        store = require('../locale-store')
    })
    return store!
}

beforeEach(() => {
    // resetAllMocks (not clearAllMocks) so a mockImplementation set in one test
    // — e.g. the posthog-throw cases — can never leak into the next.
    jest.resetAllMocks()
    mockPrefs.clear()
    mockGetCachedBinaryVersion.mockResolvedValue('1.23.0')
    mockIsIdentified.mockReturnValue(true)
    mockIsCapacitor.mockReturnValue(false)
    mockIsNativeBridge.mockReturnValue(false)
    mockGetPlatform.mockReturnValue('web')
})

function arrangeNativeBridge(): void {
    mockIsCapacitor.mockReturnValue(true)
    mockIsNativeBridge.mockReturnValue(true)
    mockGetPlatform.mockReturnValue('ios-native')
    mockGetLanguageTag.mockResolvedValue({ value: 'en-US' })
}

describe('emitLocaleToAnalytics', () => {
    it('first emit registers the super property but never $sets (identify covers startup)', () => {
        const store = freshStore()
        store.emitLocaleToAnalytics('es-419')
        expect(mockRegister).toHaveBeenCalledWith({ app_locale: 'es-419' })
        expect(mockSetPersonProperties).not.toHaveBeenCalled()
        expect(store.currentAppLocale()).toBe('es-419')
    })

    it('same-locale re-emit is a no-op', () => {
        const store = freshStore()
        store.emitLocaleToAnalytics('en')
        store.emitLocaleToAnalytics('en')
        expect(mockRegister).toHaveBeenCalledTimes(1)
    })

    it('a real change registers and $sets for an identified user', () => {
        const store = freshStore()
        store.emitLocaleToAnalytics('en')
        store.emitLocaleToAnalytics('pt-BR')
        expect(mockRegister).toHaveBeenLastCalledWith({ app_locale: 'pt-BR' })
        expect(mockSetPersonProperties).toHaveBeenCalledTimes(1)
        expect(mockSetPersonProperties).toHaveBeenCalledWith({ app_locale: 'pt-BR' })
    })

    it('a change by an anonymous user never $sets (would force person processing)', () => {
        mockIsIdentified.mockReturnValue(false)
        const store = freshStore()
        store.emitLocaleToAnalytics('en')
        store.emitLocaleToAnalytics('es-AR')
        expect(mockSetPersonProperties).not.toHaveBeenCalled()
        expect(mockRegister).toHaveBeenCalledTimes(2)
    })

    it('a posthog throw never propagates and still records the current locale', () => {
        mockRegister.mockImplementation(() => {
            throw new Error('sdk exploded')
        })
        const store = freshStore()
        expect(() => store.emitLocaleToAnalytics('pt-BR')).not.toThrow()
        expect(store.currentAppLocale()).toBe('pt-BR')
    })
})

describe('emitDeviceContextToAnalytics', () => {
    it('sets native Android flag properties once across concurrent and repeated emits', async () => {
        arrangeNativeBridge()
        mockGetPlatform.mockReturnValue('android-native')
        mockGetBinaryInfo.mockResolvedValue({ appVersion: '1.23.0', appBuild: '42' })
        const store = freshStore()
        await Promise.all([store.emitDeviceContextToAnalytics(), store.emitDeviceContextToAnalytics()])
        await store.emitDeviceContextToAnalytics()
        expect(mockSetPersonPropertiesForFlags).toHaveBeenCalledTimes(1)
        expect(mockSetPersonPropertiesForFlags).toHaveBeenCalledWith({
            client_platform: 'android',
            binary_version: '1.23.0',
            api_environment: 'development',
        })
        expect(mockReloadFeatureFlags).not.toHaveBeenCalled()
    })

    it('sets web flag properties with no binary version or native lookup', async () => {
        await freshStore().emitDeviceContextToAnalytics()
        expect(mockSetPersonPropertiesForFlags).toHaveBeenCalledWith({
            client_platform: 'web',
            api_environment: 'development',
        })
        expect(mockGetCachedBinaryVersion).not.toHaveBeenCalled()
    })

    it('contains a feature flag SDK failure inside the analytics fence', async () => {
        mockSetPersonPropertiesForFlags.mockImplementation(() => {
            throw new Error('SDK failed')
        })
        await expect(freshStore().emitDeviceContextToAnalytics()).resolves.toBeUndefined()
    })

    it('registers the raw device language and platform, and exposes them for logout re-register', async () => {
        setNavigatorLanguage('es-AR')
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        expect(mockRegister).toHaveBeenCalledWith(
            expect.objectContaining({ device_language: 'es-ar', platform: 'web' })
        )
        expect(store.currentDeviceContext()).toEqual(
            expect.objectContaining({ device_language: 'es-ar', platform: 'web' })
        )
    })

    it('reads the raw tag from the native device bridge on Capacitor', async () => {
        mockIsCapacitor.mockReturnValue(true)
        mockGetPlatform.mockReturnValue('ios-native')
        mockGetLanguageTag.mockResolvedValue({ value: 'pt-BR' })
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        expect(mockGetLanguageTag).toHaveBeenCalled()
        expect(mockRegister).toHaveBeenCalledWith(
            expect.objectContaining({ device_language: 'pt-br', platform: 'ios-native' })
        )
    })

    it('keeps an unsupported language as-is (never collapses to en — protects the OKR denominator)', async () => {
        setNavigatorLanguage('fr-FR')
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        expect(mockRegister).toHaveBeenCalledWith(
            expect.objectContaining({ device_language: 'fr-fr', platform: 'web' })
        )
    })

    /*
     * Also registered in posthog.init's `loaded` callback — that is what covers
     * the initial $pageview, which init captures before this effect ever runs.
     * Kept in this context too so a logout's posthog.reset(), which wipes super
     * properties, brings it back with the rest.
     */
    it('re-registers the bundle release with the context, for the post-reset path', async () => {
        setNavigatorLanguage('en-US')
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        expect(mockRegister).toHaveBeenCalledWith(expect.objectContaining({ app_release: APP_RELEASE }))
        expect(store.currentDeviceContext()).toEqual(expect.objectContaining({ app_release: APP_RELEASE }))
    })

    // app_release is the JS bundle's version; per-shell failure rates need the
    // binary's own, which only the native bridge can answer.
    it('registers the binary version and build on the native bridge', async () => {
        arrangeNativeBridge()
        mockGetBinaryInfo.mockResolvedValue({ appVersion: '1.1.0', appBuild: '42' })
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        expect(mockRegister).toHaveBeenCalledWith(
            expect.objectContaining({ binary_version: '1.1.0', binary_build: '42' })
        )
        expect(store.currentDeviceContext()).toEqual(
            expect.objectContaining({ binary_version: '1.1.0', binary_build: '42' })
        )
    })

    it('omits the binary fields on web, where there is no binary', async () => {
        setNavigatorLanguage('en-US')
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        const [registered] = mockRegister.mock.calls[0]
        expect(registered).not.toHaveProperty('binary_version')
        expect(registered).not.toHaveProperty('binary_build')
        expect(mockGetBinaryInfo).not.toHaveBeenCalled()
    })

    it('still registers the rest of the context when the binary read fails', async () => {
        arrangeNativeBridge()
        // app-version swallows a missing plugin and answers null
        mockGetBinaryInfo.mockResolvedValue(null)
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        const [registered] = mockRegister.mock.calls[0]
        expect(registered).toEqual(expect.objectContaining({ device_language: 'en-us', platform: 'ios-native' }))
        expect(registered).not.toHaveProperty('binary_version')
    })

    // Two registers on the first emit — the context, then the device identity as
    // its own step so a bridge that never answers cannot take `platform` and
    // `app_release` down with it. What must not repeat is the emit itself.
    it('emits once per session', async () => {
        setNavigatorLanguage('pt-BR')
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        const afterFirst = mockRegister.mock.calls.length
        await store.emitDeviceContextToAnalytics()
        expect(mockRegister).toHaveBeenCalledTimes(afterFirst)
    })

    // The cached context is what authContext re-registers after posthog.reset()
    // wipes super properties, so the identity has to be folded into it — not
    // just registered — or a logout would silently drop device segmentation.
    it('folds the device identity into the context it exposes for logout re-register', async () => {
        setNavigatorLanguage('en-US')
        const store = freshStore()
        await store.emitDeviceContextToAnalytics()
        expect(store.currentDeviceContext()).toEqual(
            expect.objectContaining({ platform: 'web', device_class: expect.any(String) })
        )
    })

    // Super properties reach events, not the person profile. A visitor still
    // anonymous when the identity resolved gets no $set, so authContext folds
    // this into its identify payload — without it the cohort omits everyone who
    // logs in after startup.
    it('exposes the resolved identity for the identify payload', async () => {
        setNavigatorLanguage('en-US')
        const store = freshStore()
        expect(store.currentDeviceIdentity()).toBeNull()
        await store.emitDeviceContextToAnalytics()
        expect(store.currentDeviceIdentity()).toEqual(expect.objectContaining({ device_class: expect.any(String) }))
    })

    it('dedupes device identity $set across repeat cold opens while still registering super properties', async () => {
        setNavigatorLanguage('en-US')
        await freshStore().emitDeviceContextToAnalytics()
        expect(mockSetPersonProperties).toHaveBeenCalledTimes(1)
        const registersAfterFirstOpen = mockRegister.mock.calls.length

        // Second cold open (fresh module instance, persistent localStorage):
        // super properties still register, but $set is skipped because identity is unchanged.
        await freshStore().emitDeviceContextToAnalytics()
        expect(mockRegister.mock.calls.length).toBeGreaterThan(registersAfterFirstOpen)
        expect(mockSetPersonProperties).toHaveBeenCalledTimes(1)
    })

    it('re-emits device identity $set when a device property changes on a later cold open', async () => {
        setNavigatorLanguage('en-US')
        const realCores = Object.getOwnPropertyDescriptor(navigator, 'hardwareConcurrency')
        try {
            Object.defineProperty(navigator, 'hardwareConcurrency', { value: 4, configurable: true })
            await freshStore().emitDeviceContextToAnalytics()
            expect(mockSetPersonProperties).toHaveBeenCalledTimes(1)

            Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8, configurable: true })
            await freshStore().emitDeviceContextToAnalytics()
            expect(mockSetPersonProperties).toHaveBeenCalledTimes(2)
        } finally {
            if (realCores) Object.defineProperty(navigator, 'hardwareConcurrency', realCores)
            else delete (navigator as { hardwareConcurrency?: number }).hardwareConcurrency
        }
    })

    it('a posthog throw never propagates and leaves the context unset so a retry can register', async () => {
        setNavigatorLanguage('en-US')
        mockRegister.mockImplementationOnce(() => {
            throw new Error('sdk exploded')
        })
        const store = freshStore()
        await expect(store.emitDeviceContextToAnalytics()).resolves.toBeUndefined()
        expect(store.currentDeviceContext()).toBeNull()
        // guard is set only on success, so the next call retries instead of no-op
        await store.emitDeviceContextToAnalytics()
        expect(store.currentDeviceContext()).toEqual(
            expect.objectContaining({ device_language: 'en-us', platform: 'web' })
        )
    })
})

describe('localeReady', () => {
    it('uses the first supported browser language, preserving its preference order', async () => {
        setNavigatorLanguage('fr-FR')
        Object.defineProperty(navigator, 'languages', { value: ['fr-FR', 'es-AR', 'en'], configurable: true })
        await expect(freshStore().localeReady()).resolves.toBe('es-AR')
    })

    it('keeps explicitly preferred English ahead of another supported browser language', async () => {
        setNavigatorLanguage('en-GB')
        Object.defineProperty(navigator, 'languages', { value: ['en-GB', 'pt-BR'], configurable: true })
        await expect(freshStore().localeReady()).resolves.toBe('en')
    })

    it('applies native device language before setup and shares its bridge read with signal capture', async () => {
        arrangeNativeBridge()
        mockGetLanguageTag.mockResolvedValue({ value: 'es-AR' })
        const store = freshStore()
        await expect(store.localeReady()).resolves.toBe('es-AR')
        await expect(store.rawDeviceTag()).resolves.toBe('es-AR')
        expect(mockGetLanguageTag).toHaveBeenCalledTimes(1)
    })

    it('falls back to the browser language when a native language lookup stalls', async () => {
        jest.useFakeTimers()
        arrangeNativeBridge()
        setNavigatorLanguage('pt-BR')
        mockGetLanguageTag.mockReturnValue(new Promise(() => {}))
        const pending = freshStore().localeReady()
        await jest.advanceTimersByTimeAsync(1500)
        await expect(pending).resolves.toBe('pt-BR')
    })
    it('falls back to the browser language when localStorage is null', async () => {
        // some Android in-app browsers (Sentry PEANUT-UI-STC) expose it as null,
        // which `typeof localStorage !== 'undefined'` happily waves through
        stubLocalStorage(() => null)
        setNavigatorLanguage('pt-BR')
        const store = freshStore()
        await expect(store.localeReady()).resolves.toBe('pt-BR')
    })

    it('still prefers a stored locale over the browser language', async () => {
        window.localStorage.setItem('app-locale', 'pt-BR')
        setNavigatorLanguage('en-US')
        const store = freshStore()
        await expect(store.localeReady()).resolves.toBe('pt-BR')
    })

    it('warns when resolution fails so the fallback is not silent', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        // document.cookie throws in a sandboxed/opaque-origin document
        mockCookiesGet.mockImplementation(() => {
            throw new DOMException('The operation is insecure.', 'SecurityError')
        })
        setNavigatorLanguage('pt-BR')

        const store = freshStore()
        await expect(store.localeReady()).resolves.toBe('pt-BR')
        expect(warn).toHaveBeenCalled()

        warn.mockRestore()
    })

    it('memoizes a usable locale rather than a rejection every later awaiter would inherit', async () => {
        stubLocalStorage(() => null)
        setNavigatorLanguage('es-419')
        const store = freshStore()
        const first = store.localeReady()
        expect(store.localeReady()).toBe(first)
        await expect(first).resolves.toBe('es-419')
    })

    // A locale derived from the browser language used to live only in memory:
    // a full document load after a new-tab detour re-derived the locale, and
    // the proxy never saw an app-locale cookie.
    it('persists the startup locale so a full document load finds the cookie', async () => {
        setNavigatorLanguage('pt-BR')
        const store = freshStore()
        await store.localeReady()
        expect(mockCookiesSet).toHaveBeenCalledWith('app-locale', 'pt-BR', expect.objectContaining({ path: '/' }))
        expect(window.localStorage.getItem('app-locale')).toBe('pt-BR')
    })

    it('never overwrites a manual switch that landed before resolution finished', async () => {
        setNavigatorLanguage('pt-BR')
        const store = freshStore()
        const pending = store.localeReady()
        store.persistLocale('es-419')
        await pending
        expect(mockCookiesSet).not.toHaveBeenCalledWith('app-locale', 'pt-BR', expect.anything())
        expect(window.localStorage.getItem('app-locale')).toBe('es-419')
    })
})

// A web pick waits in storage until the account saves it, so a pick made
// signed out or before a reload still reaches the account (TASK-24042).
describe('pending locale pick', () => {
    it('stores a web pick until it is cleared', () => {
        const store = freshStore()
        store.persistLocale('es-419')
        expect(freshStore().pendingLocalePick()).toBe('es-419')

        store.clearPendingLocalePick()
        expect(store.pendingLocalePick()).toBeNull()
    })

    // some Android in-app browsers expose localStorage as null (PEANUT-UI-STC)
    it('keeps a web pick for this document when storage is unavailable', () => {
        stubLocalStorage(() => null)
        const store = freshStore()
        store.persistLocale('pt-BR')
        expect(store.pendingLocalePick()).toBe('pt-BR')

        store.clearPendingLocalePick()
        expect(store.pendingLocalePick()).toBeNull()
    })

    it('stores no pending pick in the phone app, which sends its language on every start', async () => {
        arrangeNativeBridge()
        const store = freshStore()
        store.persistLocale('es-AR')
        expect(store.pendingLocalePick()).toBeNull()
        // let the native pick write land inside this test
        await new Promise((resolve) => setTimeout(resolve, 0))
    })
})

// The device locale includes the per-app language in iOS/Android settings, so
// it has to keep applying until the user picks a language in-app.
describe('native locale', () => {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

    function arrangeDevice(tag: string): void {
        arrangeNativeBridge()
        mockGetLanguageTag.mockResolvedValue({ value: tag })
    }

    it('follows the device language without storing it', async () => {
        arrangeDevice('pt-BR')
        await expect(freshStore().localeReady()).resolves.toBe('pt-BR')
        await settle()
        expect(mockPrefs.size).toBe(0)
    })

    it('stores an in-app pick with the device locale it was made under', async () => {
        arrangeDevice('en-US')
        freshStore().persistLocale('es-AR')
        await settle()
        expect(Object.fromEntries(mockPrefs)).toEqual({ 'app-locale': 'es-AR', 'app-locale-device': 'en-US' })
    })

    it('keeps the pick while the device stays on that locale', async () => {
        mockPrefs.set('app-locale', 'es-AR')
        mockPrefs.set('app-locale-device', 'en')
        arrangeDevice('en-GB')
        await expect(freshStore().localeReady()).resolves.toBe('es-AR')
    })

    it('drops the pick once the device locale moves, as when set in OS settings', async () => {
        mockPrefs.set('app-locale', 'es-AR')
        mockPrefs.set('app-locale-device', 'en')
        arrangeDevice('pt-BR')
        await expect(freshStore().localeReady()).resolves.toBe('pt-BR')
        await settle()
        expect(mockPrefs.size).toBe(0)
    })

    // fr-FR and en-US both resolve to en, so comparing resolved locales would miss this move
    it('drops a pick made on an unsupported phone language once the device moves to English', async () => {
        arrangeDevice('fr-FR')
        freshStore().persistLocale('es-AR')
        await settle()
        expect(Object.fromEntries(mockPrefs)).toEqual({ 'app-locale': 'es-AR', 'app-locale-device': 'fr-FR' })

        arrangeDevice('en-US')
        await expect(freshStore().localeReady()).resolves.toBe('en')
        await settle()
        expect(mockPrefs.size).toBe(0)
    })

    it('keeps the pick when the device moves onto a language the app does not support', async () => {
        mockPrefs.set('app-locale', 'es-AR')
        mockPrefs.set('app-locale-device', 'en-US')
        arrangeDevice('fr-FR')
        await expect(freshStore().localeReady()).resolves.toBe('es-AR')
        await settle()
        expect(mockPrefs.get('app-locale')).toBe('es-AR')
    })

    it('drops an older bundle value matching the device, so the device language applies from now on', async () => {
        mockPrefs.set('app-locale', 'en')
        arrangeDevice('en-US')
        await expect(freshStore().localeReady()).resolves.toBe('en')
        await settle()
        expect(mockPrefs.size).toBe(0)
    })

    it('keeps an older bundle value that differs from the device as a pick under today’s locale', async () => {
        mockPrefs.set('app-locale', 'pt-BR')
        arrangeDevice('en-US')
        await expect(freshStore().localeReady()).resolves.toBe('pt-BR')
        await settle()
        expect(Object.fromEntries(mockPrefs)).toEqual({ 'app-locale': 'pt-BR', 'app-locale-device': 'en-US' })
    })

    it('keeps the pick when the device lookup stalls, since nothing shows the locale moved', async () => {
        jest.useFakeTimers()
        mockPrefs.set('app-locale', 'es-AR')
        mockPrefs.set('app-locale-device', 'en')
        arrangeNativeBridge()
        setNavigatorLanguage('pt-BR')
        mockGetLanguageTag.mockReturnValue(new Promise(() => {}))
        const pending = freshStore().localeReady()
        await jest.advanceTimersByTimeAsync(1500)
        await expect(pending).resolves.toBe('es-AR')
        expect(mockPrefs.get('app-locale-device')).toBe('en')
    })

    it('leaves a pick unpaired when the device lookup stalls, for startup to pair', async () => {
        jest.useFakeTimers()
        mockPrefs.set('app-locale-device', 'es-419')
        arrangeNativeBridge()
        mockGetLanguageTag.mockReturnValue(new Promise(() => {}))
        freshStore().persistLocale('pt-BR')
        await jest.advanceTimersByTimeAsync(1500)
        expect(Object.fromEntries(mockPrefs)).toEqual({ 'app-locale': 'pt-BR' })
    })

    it('never undoes a pick made while startup was still resolving', async () => {
        mockPrefs.set('app-locale', 'en')
        arrangeDevice('en-US')
        const store = freshStore()
        const pending = store.localeReady()
        store.persistLocale('es-419')
        await pending
        await settle()
        expect(Object.fromEntries(mockPrefs)).toEqual({ 'app-locale': 'es-419', 'app-locale-device': 'en-US' })
    })
})
