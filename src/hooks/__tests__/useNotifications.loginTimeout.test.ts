import { act, renderHook, waitFor } from '@testing-library/react'

// A slow or blocked OneSignal network (common behind the GFW) makes a login
// step exceed its 3 s budget. That timeout is a transient network condition.
// It must not read as an identity verification error: that disabled this hook's
// external_id login for the whole document, so its retry and every later sync
// were skipped and only AuthProvider's reconcile could still link the device. It
// also raised a raw PushIdentityTimeoutError outside the deduped identity report.

let loginOutcome: 'timeout' | 'ok' = 'timeout'
const mockAdapter = {
    init: jest.fn().mockResolvedValue(undefined),
    login: jest.fn(async () => {
        if (loginOutcome === 'timeout') {
            const { PushIdentityTimeoutError } = await import('@/services/onesignal/identity-sync')
            throw new PushIdentityTimeoutError(undefined, 'login')
        }
    }),
    logout: jest.fn().mockResolvedValue(undefined),
    requestPermission: jest.fn().mockResolvedValue('default'),
    getPermission: jest.fn().mockResolvedValue('default'),
    isOptedIn: jest.fn().mockResolvedValue(false),
    onPermissionChange: jest.fn(() => () => {}),
    onSubscriptionChange: jest.fn((_listener: (change: PushSubscriptionChange) => void) => () => {}),
    onNotificationClick: jest.fn(() => () => {}),
    onNotificationReceived: jest.fn(() => () => {}),
}
jest.mock('@/services/onesignal', () => ({
    getOneSignalAdapter: () => Promise.resolve(mockAdapter),
}))
jest.mock('@/utils/general.utils', () => ({
    getUserPreferences: () => undefined,
    updateUserPreferences: jest.fn(),
}))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-1' } } }) }))
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@sentry/nextjs', () => ({
    addBreadcrumb: jest.fn(),
    captureException: jest.fn(),
    captureMessage: jest.fn(),
}))

import type { PushSubscriptionChange } from '@/services/onesignal'
import { captureException, captureMessage } from '@sentry/nextjs'
import { useNotifications } from '../useNotifications'

describe('useNotifications login timeout', () => {
    it('keeps external_id login on after a timeout and links the device on the next sync', async () => {
        const rendered = renderHook(() => useNotifications())
        await waitFor(() => expect(rendered.result.current.oneSignalInitialized).toBe(true))
        // the first login and its one bounded retry both time out
        await waitFor(() => expect(mockAdapter.login).toHaveBeenCalledTimes(2))

        expect(captureMessage).not.toHaveBeenCalledWith(expect.stringContaining('login disabled'), expect.anything())
        expect(captureException).not.toHaveBeenCalledWith(
            expect.objectContaining({ name: 'PushIdentityTimeoutError' }),
            expect.anything()
        )

        // the network recovers: the next sync must still link the device
        loginOutcome = 'ok'
        const onSubscriptionChange = mockAdapter.onSubscriptionChange.mock.calls[0][0]
        await act(async () => {
            onSubscriptionChange({ optedIn: true, previousOptedIn: false })
        })
        await waitFor(() => expect(mockAdapter.login).toHaveBeenCalledTimes(3))
        expect(mockAdapter.login).toHaveBeenLastCalledWith('user-1')
    })
})
