jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { act } from '@testing-library/react'
import type { ReactElement } from 'react'
import { renderHookWithIntl } from '@/test-utils/intl'
import { MIGRATION_SURFACES } from '@/constants/migration.consts'
import { DeviceType } from '@/hooks/useGetDeviceType'
import { useGuestStoreHandoff } from '@/hooks/useGuestStoreHandoff'
import { isCapacitor } from '@/utils/capacitor'

const mockOpenStore = jest.fn()
const mockCapture = jest.fn()
let mockDeviceType: DeviceType = DeviceType.WEB
const mockBuildDeferredPayload = jest.fn((dest?: string, _invite?: string) => `pnutdl=1&dest=${dest ?? ''}`)

jest.mock('@/hooks/useGetDeviceType', () => {
    const actual = jest.requireActual('@/hooks/useGetDeviceType')
    return { ...actual, useDeviceType: () => ({ deviceType: mockDeviceType }) }
})
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isCapacitor: jest.fn(() => false),
}))
jest.mock('@/utils/migration.utils', () => ({
    storeForDevice: jest.requireActual('@/utils/migration.utils').storeForDevice,
    storeIcon: jest.requireActual('@/utils/migration.utils').storeIcon,
    openStore: (...args: unknown[]) => mockOpenStore(...args),
}))
jest.mock('@/utils/deferred-link', () => ({
    buildDeferredPayload: (dest?: string, invite?: string) => mockBuildDeferredPayload(dest, invite),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: (...a: unknown[]) => mockCapture(...a) } }))
jest.mock('@/components/Migration/ScanToDownloadModal', () => ({
    __esModule: true,
    default: ({ surface, handoff }: { surface: string; handoff?: { dest?: string } }) => (
        <div data-testid="scan-modal" data-surface={surface} data-dest={handoff?.dest ?? ''} />
    ),
}))

beforeEach(() => {
    jest.clearAllMocks()
    mockDeviceType = DeviceType.WEB
    jest.mocked(isCapacitor).mockReturnValue(false)
})

describe('useGuestStoreHandoff surface', () => {
    it('labels the phone store bounce with the caller surface', () => {
        mockDeviceType = DeviceType.ANDROID
        const { result } = renderHookWithIntl(() => useGuestStoreHandoff({ surface: MIGRATION_SURFACES.LANDING_DOOR }))

        let handled = false
        act(() => {
            handled = result.current.interceptGuestCta({ dest: '/card' })
        })

        expect(handled).toBe(true)
        expect(mockOpenStore).toHaveBeenCalledWith('android', 'landing_door', { dest: '/card' })
    })

    it('defaults to the guest funnel surface when the caller passes none', () => {
        mockDeviceType = DeviceType.IOS
        const { result } = renderHookWithIntl(() => useGuestStoreHandoff())

        act(() => {
            result.current.interceptGuestCta()
        })

        expect(mockOpenStore).toHaveBeenCalledWith('ios', MIGRATION_SURFACES.GUEST_FLOW, undefined)
    })

    it('opens the QR modal on desktop with the caller surface', () => {
        const { result, rerender } = renderHookWithIntl(() =>
            useGuestStoreHandoff({ surface: MIGRATION_SURFACES.LANDING_DOOR })
        )

        act(() => {
            expect(result.current.interceptGuestCta({ dest: '/card' })).toBe(true)
        })
        rerender()

        expect(mockOpenStore).not.toHaveBeenCalled()
        expect(result.current.storeHandoffModal).not.toBeNull()
    })

    /* the modal takes the hand-off itself, not a pre-built payload: DownloadQR
     * derives the querystring from it after mount and gives the same one to the
     * store buttons under the code, so the two can never disagree. */
    it('carries the caller handoff into the desktop QR', () => {
        const { result, rerender } = renderHookWithIntl(() =>
            useGuestStoreHandoff({ surface: MIGRATION_SURFACES.LANDING_DOOR })
        )

        act(() => {
            result.current.interceptGuestCta({ dest: '/card' })
        })
        rerender()

        const modal = result.current.storeHandoffModal as ReactElement<{ handoff?: { dest?: string } }>
        expect(modal.props.handoff).toEqual({ dest: '/card' })
    })

    it('leaves the desktop QR context-free when the caller passes no handoff', () => {
        const { result, rerender } = renderHookWithIntl(() => useGuestStoreHandoff())

        act(() => {
            result.current.interceptGuestCta()
        })
        rerender()

        const modal = result.current.storeHandoffModal as ReactElement<{ handoff?: { dest?: string } }>
        expect(modal.props.handoff).toBeUndefined()
    })

    it('never intercepts inside the native app', () => {
        jest.mocked(isCapacitor).mockReturnValue(true)
        mockDeviceType = DeviceType.IOS
        const { result } = renderHookWithIntl(() => useGuestStoreHandoff({ surface: MIGRATION_SURFACES.LANDING_DOOR }))

        let handled = true
        act(() => {
            handled = result.current.interceptGuestCta({ dest: '/card' })
        })

        expect(handled).toBe(false)
        expect(mockOpenStore).not.toHaveBeenCalled()
        expect(result.current.storeHandoffModal).toBeNull()
    })

    it('does not track the guest impression inside the native app', () => {
        jest.mocked(isCapacitor).mockReturnValue(true)
        renderHookWithIntl(() =>
            useGuestStoreHandoff({ trackImpressionWhenGuest: true, surface: MIGRATION_SURFACES.LANDING_DOOR })
        )

        expect(mockCapture).not.toHaveBeenCalled()
    })

    it('does not intercept inside the native app', () => {
        jest.mocked(isCapacitor).mockReturnValue(true)
        const { result } = renderHookWithIntl(() => useGuestStoreHandoff({ surface: MIGRATION_SURFACES.LANDING_DOOR }))

        let handled = true
        act(() => {
            handled = result.current.interceptGuestCta({ dest: '/card' })
        })

        expect(handled).toBe(false)
        expect(mockOpenStore).not.toHaveBeenCalled()
        expect(result.current.storeHandoffModal).toBeNull()
    })

    /* handoffActive is what labels the button. A CTA reading "Download Peanut"
       that still opens signup is worse than the old copy, so it must track
       the same gate the intercept uses. */
    it('reports the hand-off active only where the intercept will take the click', () => {
        const { result } = renderHookWithIntl(() => useGuestStoreHandoff())
        expect(result.current.handoffActive).toBe(true)
    })

    it('says the click leaves for the store only on a phone browser', () => {
        expect(renderHookWithIntl(() => useGuestStoreHandoff()).result.current.opensStore).toBe(false)
        mockDeviceType = DeviceType.IOS
        expect(renderHookWithIntl(() => useGuestStoreHandoff()).result.current.opensStore).toBe(true)
    })

    it('reports no hand-off inside the native app', () => {
        jest.mocked(isCapacitor).mockReturnValue(true)
        const { result } = renderHookWithIntl(() => useGuestStoreHandoff())
        expect(result.current.handoffActive).toBe(false)
    })

    it('tracks the guest impression against the caller surface', () => {
        renderHookWithIntl(() =>
            useGuestStoreHandoff({ trackImpressionWhenGuest: true, surface: MIGRATION_SURFACES.LANDING_DOOR })
        )

        expect(mockCapture).toHaveBeenCalledWith('migration_guest_cta_shown', { surface: 'landing_door' })
    })
})
