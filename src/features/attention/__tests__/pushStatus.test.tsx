/**
 * TASK-22258: the push ask waits until the device's permission and opt-in have been read. Native has no browser
 * Notification API, so before that read a user who allowed or refused push looked like one who never answered.
 */
import * as React from 'react'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { NotificationPermissionState } from '@/services/onesignal'

let mockNative = true
const mockAdapter = {
    init: jest.fn().mockResolvedValue(undefined),
    login: jest.fn().mockResolvedValue(undefined),
    logout: jest.fn().mockResolvedValue(undefined),
    requestPermission: jest.fn(),
    getPermission: jest.fn(),
    isOptedIn: jest.fn(),
    onPermissionChange: jest.fn(() => () => {}),
    onSubscriptionChange: jest.fn(() => () => {}),
    onNotificationClick: jest.fn(() => () => {}),
    onNotificationReceived: jest.fn(() => () => {}),
}
jest.mock('@/services/onesignal', () => ({ getOneSignalAdapter: async () => mockAdapter }))
jest.mock('@/services/notifications', () => ({
    ...jest.requireActual('@/services/notifications'),
    notificationsApi: {
        getPreferences: jest.fn().mockResolvedValue({ pushPermission: 'granted' }),
        savePreferences: jest.fn().mockResolvedValue({}),
    },
}))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => mockNative }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@sentry/nextjs', () => ({
    addBreadcrumb: jest.fn(),
    captureException: jest.fn(),
    captureMessage: jest.fn(),
}))

jest.mock('next/navigation', () => ({ usePathname: () => '/home' }))
// the push ask also waits for the server's first-deposit fact
jest.mock('../serverAttention', () => ({
    ...jest.requireActual('../serverAttention'),
    useServerAttention: () => ({ ranking: [], verdicts: {}, facts: { firstDepositReceived: false } }),
}))
jest.mock('@tanstack/react-query', () => ({
    queryOptions: (options: unknown) => options,
    useQuery: () => ({ data: undefined, isLoading: false, isError: false, refetch: jest.fn() }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-a' } }, isFetchingUser: false }),
}))
jest.mock('@/hooks/useActivationStatus', () => ({
    useActivationStatus: () => ({ onboarding: null, promoteQr: false, isActivated: true, isLoading: false }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: { rails: [], nextActions: [], restrictions: [] },
        nextActions: [],
        rails: [],
        canDo: () => false,
        railsForProvider: () => [],
        channelOf: () => null,
        isLoading: false,
    }),
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: false }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({
        status: undefined,
        needsAction: false,
        isTerminalFailure: false,
        isRegionRestricted: false,
    }),
}))
jest.mock('@/hooks/useBlockedCard', () => ({ useBlockedCard: () => ({ blockedCard: null }) }))
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({ overview: { cards: [], status: {} }, isLoading: false }),
}))
jest.mock('@/hooks/useCardFundingAccess', () => ({
    useCardFundingAccess: () => ({ isLoading: false, access: undefined }),
}))
jest.mock('@/hooks/useCardInfo', () => ({
    useCardInfo: () => ({ cardInfo: undefined, isEligible: false, isLoading: false, error: undefined }),
}))
jest.mock('@/hooks/useCardSurfaceAccess', () => ({
    useCardSurfaceAccess: () => ({ showCardSurface: false, canSpendPathViaCard: false }),
}))
jest.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlags: () => () => false }))
jest.mock('@/features/home/useArrivalPrompt', () => ({
    useArrivalPrompt: () => ({ arrival: null, checked: true }),
}))
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    useKillSwitches: () => ({
        enableFullMaintenance: false,
        enableMaintenanceBanner: false,
        maintenanceBannerPaths: [],
    }),
}))
jest.mock('@/hooks/useTransactionHistory', () => ({ useTransactionHistory: () => ({ data: { entries: [] } }) }))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({ useDepositAccountsEnabled: () => false }))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    DEPOSIT_ACCOUNTS_QUERY_KEY: ['deposit-accounts'],
    useDepositAccounts: () => ({ accounts: [], isLoading: false, isError: false }),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ balance: undefined }) }))

// The first load compiles the whole Home module graph, which takes seconds without a transform cache. Loaded here it
// stays out of the first test's time; the tests then load fresh, already compiled copies.
require('../journeyState')
require('../registry')

const originalNotification = Object.getOwnPropertyDescriptor(window, 'Notification')

beforeEach(() => {
    // the notification store is a module singleton: a fresh one per test, on the renderer's React
    jest.resetModules()
    jest.doMock('react', () => React)
    mockNative = true
    Reflect.deleteProperty(window, 'Notification')
    mockAdapter.requestPermission.mockReset().mockResolvedValue('default')
    mockAdapter.getPermission.mockReset().mockResolvedValue('default')
    mockAdapter.isOptedIn.mockReset().mockResolvedValue(false)
})

afterEach(() => {
    cleanup()
    if (originalNotification) Object.defineProperty(window, 'Notification', originalNotification)
})

/** what the Home push ask would do with the live facts, on every render */
function mount() {
    const { useJourneyState } = require('../journeyState') as typeof import('../journeyState')
    const { pushHomeFallback } = require('../registry') as typeof import('../registry')
    const seen: string[] = []
    renderHook(() => {
        const state = useJourneyState()
        const verdict = pushHomeFallback.eligible(state)
        const surface = pushHomeFallback.policy.surfaceWhen
        seen.push(
            verdict !== 'show'
                ? verdict
                : surface?.interrupt?.(state)
                  ? 'prompt'
                  : surface?.zone?.(state)
                    ? 'settings card'
                    : 'nothing'
        )
    })
    return seen
}

/** holds the device read open, so the render between "SDK ready" and "status read" is observable */
function holdPermissionRead() {
    let answer!: (permission: NotificationPermissionState) => void
    mockAdapter.getPermission.mockReturnValue(
        new Promise<NotificationPermissionState>((resolve) => {
            answer = resolve
        })
    )
    return async (permission: NotificationPermissionState) => {
        await act(async () => answer(permission))
    }
}

it.each([
    ['allowed push', 'granted', true, 'done'],
    ['refused push', 'denied', false, 'settings card'],
    ['has not answered', 'default', false, 'prompt'],
] as const)('native user who %s', async (_who, permission, optedIn, outcome) => {
    mockAdapter.isOptedIn.mockResolvedValue(optedIn)
    const answer = holdPermissionRead()
    const seen = mount()
    await waitFor(() => expect(mockAdapter.getPermission).toHaveBeenCalled())
    await act(async () => {})
    expect(new Set(seen)).toEqual(new Set(['unknown']))

    await answer(permission)
    await waitFor(() => expect(seen.at(-1)).toBe(outcome))
    expect(new Set(seen)).toEqual(new Set(['unknown', outcome]))
})

it('stays unknown when the device status cannot be read', async () => {
    mockAdapter.getPermission.mockRejectedValue(new Error('bridge unavailable'))
    const seen = mount()
    await waitFor(() => expect(mockAdapter.getPermission).toHaveBeenCalled())
    await act(async () => {})
    expect(new Set(seen)).toEqual(new Set(['unknown']))
})

it('asks only once a failed opt-in read is read again', async () => {
    mockAdapter.isOptedIn.mockRejectedValueOnce(new Error('bridge unavailable'))
    const seen = mount()
    const { useNotifications } = require('../../../hooks/useNotifications') as typeof import('@/hooks/useNotifications')
    const view = renderHook(() => useNotifications())
    await waitFor(() => expect(mockAdapter.isOptedIn).toHaveBeenCalled())
    await act(async () => {})
    expect(new Set(seen)).toEqual(new Set(['unknown']))

    await act(async () => {
        await view.result.current.refreshPermissionState()
    })
    await waitFor(() => expect(seen.at(-1)).toBe('prompt'))
})

it.each([
    ['default', 'prompt'],
    ['granted', 'done'],
] as const)('a browser whose permission is %s behaves as before', async (permission, outcome) => {
    mockNative = false
    Object.defineProperty(window, 'Notification', { configurable: true, value: { permission } })
    mockAdapter.getPermission.mockResolvedValue(permission)
    mockAdapter.isOptedIn.mockResolvedValue(permission === 'granted')
    const seen = mount()
    await waitFor(() => expect(seen.at(-1)).toBe(outcome))
    expect(new Set(seen)).toEqual(new Set(['unknown', outcome]))
})

it('keeps a grant the OS dialog returned while the SDK still reads it as unanswered', async () => {
    mockAdapter.requestPermission.mockResolvedValue('granted')
    const { useNotifications } = require('../../../hooks/useNotifications') as typeof import('@/hooks/useNotifications')
    const view = renderHook(() => useNotifications())
    await waitFor(() => expect(view.result.current.pushStatusRead).toBe(true))
    await act(async () => {
        await view.result.current.requestPermission()
    })
    expect(view.result.current.permissionState).toBe('granted')

    // every screen that asks then calls this, which reads the SDK again
    await act(async () => {
        await view.result.current.afterPermissionAttempt()
    })
    expect(view.result.current.permissionState).toBe('granted')
})
