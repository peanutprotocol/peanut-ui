import {
    getAdServicesAttributionToken,
    getTrackingAuthorizationStatus,
    requestTrackingAuthorization,
    sanitizeAttResult,
} from '../ios-attribution'
import { isIOSNative } from '../capacitor'

const getTrackingAuthorizationStatusMock = jest.fn()
const requestTrackingAuthorizationMock = jest.fn()
const getAdServicesAttributionTokenMock = jest.fn()

jest.mock('@capacitor/core', () => {
    const implementation: Record<string, unknown> = {}
    return {
        implementation,
        registerPlugin: jest.fn(() =>
            jest
                .requireActual('../__mocks__/capacitor-plugin-proxy')
                .createPluginProxy(implementation, 'IosAttribution')
        ),
    }
})
const pluginImplementation: Record<string, unknown> = jest.requireMock('@capacitor/core').implementation

jest.mock('../capacitor', () => ({
    isIOSNative: jest.fn(() => false),
    isAndroidNative: jest.fn(() => false),
    isNativeBridge: jest.fn(() => true),
}))

const mockIsIOSNative = isIOSNative as jest.MockedFunction<typeof isIOSNative>

describe('ios-attribution', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockIsIOSNative.mockReturnValue(true)
        pluginImplementation.getTrackingAuthorizationStatus = getTrackingAuthorizationStatusMock
        pluginImplementation.requestTrackingAuthorization = requestTrackingAuthorizationMock
        pluginImplementation.getAdServicesAttributionToken = getAdServicesAttributionTokenMock
    })

    test('sanitizeAttResult keeps IDFA only when authorized and non-zero', () => {
        const idfa = '38400000-8cf0-11bd-b23e-10b96e40000d'
        expect(sanitizeAttResult({ status: 'authorized', idfa })).toEqual({ status: 'authorized', idfa })
        expect(sanitizeAttResult({ status: 'authorized', idfa: '00000000-0000-0000-0000-000000000000' })).toEqual({
            status: 'authorized',
        })
        expect(sanitizeAttResult({ status: 'denied', idfa })).toEqual({ status: 'denied' })
        expect(sanitizeAttResult({ status: 'restricted', idfa })).toEqual({ status: 'restricted' })
        expect(sanitizeAttResult({ status: 'not_determined', idfa })).toEqual({ status: 'not_determined' })
        expect(sanitizeAttResult({ status: 'invalid' })).toEqual({ status: 'not_determined' })
    })

    test('returns safe defaults on non-iOS platforms without calling native bridge', async () => {
        mockIsIOSNative.mockReturnValue(false)
        await expect(getTrackingAuthorizationStatus()).resolves.toEqual({ status: 'not_determined' })
        await expect(requestTrackingAuthorization()).resolves.toEqual({ status: 'not_determined' })
        await expect(getAdServicesAttributionToken()).resolves.toBeNull()
        expect(getTrackingAuthorizationStatusMock).not.toHaveBeenCalled()
        expect(requestTrackingAuthorizationMock).not.toHaveBeenCalled()
        expect(getAdServicesAttributionTokenMock).not.toHaveBeenCalled()
    })

    test('returns authorized status + IDFA from native plugin on iOS', async () => {
        const idfa = '38400000-8cf0-11bd-b23e-10b96e40000d'
        requestTrackingAuthorizationMock.mockResolvedValue({ status: 'authorized', idfa })
        await expect(requestTrackingAuthorization()).resolves.toEqual({ status: 'authorized', idfa })
    })

    test('captures AdServices attribution token or returns null on empty/missing', async () => {
        getAdServicesAttributionTokenMock.mockResolvedValueOnce({ token: 'asa-token-123' })
        await expect(getAdServicesAttributionToken()).resolves.toBe('asa-token-123')

        getAdServicesAttributionTokenMock.mockResolvedValueOnce({ token: null })
        await expect(getAdServicesAttributionToken()).resolves.toBeNull()
    })
})
