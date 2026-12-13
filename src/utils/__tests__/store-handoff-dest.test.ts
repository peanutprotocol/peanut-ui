/** @jest-environment jsdom */
jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * TASK-25891: a logged-out visitor who opens a protected link (a /rewards push or
 * campaign link) in a phone browser is sent to /setup, where web signup is app-only.
 * The store hand-off from that wall must reopen the page they came for, not /setup.
 * Real payload builder and real restore parser; only the store open is captured.
 */

const mockOpenExternalUrl = jest.fn().mockResolvedValue(undefined)
jest.mock('@/utils/capacitor', () => ({
    isCapacitor: () => false,
    isAndroidNative: () => false,
    isIOSNative: () => false,
    openExternalUrl: (url: string) => mockOpenExternalUrl(url),
    openInOsApp: jest.fn(),
}))
jest.mock('posthog-js', () => ({ capture: jest.fn(), get_distinct_id: jest.fn(), register_once: jest.fn() }))

import { MIGRATION_SURFACES } from '@/constants/migration.consts'
import { applyDeferredPayload, parseDeferredPayload } from '@/utils/deferred-link'
import { saveRedirectUrl, setRedirectUrl } from '@/utils/general.utils'
import { openStore, storeAnchorHref } from '@/utils/migration.utils'

/** The destination the installed app restores from an Android store tap. */
function restoredDest(storeUrl: string): string | null {
    const referrer = new URL(storeUrl).searchParams.get('referrer')
    if (!referrer) return null
    const payload = parseDeferredPayload(referrer)
    return payload ? applyDeferredPayload(payload).dest : null
}

function lastStoreUrl(): string {
    return mockOpenExternalUrl.mock.calls.at(-1)![0]
}

beforeEach(() => {
    localStorage.clear()
    mockOpenExternalUrl.mockClear()
    window.history.replaceState(null, '', '/')
})

describe('store hand-off from the /setup wall', () => {
    it('reopens the protected page the auth guard kept, not /setup', () => {
        // the (mobile-ui) auth guard stores the page, then replaces to /setup
        window.history.replaceState(null, '', '/rewards?msg=rewards.reward_notice')
        saveRedirectUrl('deep-link')
        window.history.replaceState(null, '', '/setup')

        openStore('android', MIGRATION_SURFACES.SETUP)

        expect(restoredDest(lastStoreUrl())).toBe('/rewards?msg=rewards.reward_notice')
    })

    it('the self-navigating android anchor carries the same destination', () => {
        window.history.replaceState(null, '', '/setup')
        setRedirectUrl('/rewards', 'deep-link')

        expect(restoredDest(storeAnchorHref('android'))).toBe('/rewards')
    })

    it('skips a redirect left by an ended session', () => {
        window.history.replaceState(null, '', '/setup')
        setRedirectUrl('/rewards', 'session-end')

        openStore('android', MIGRATION_SURFACES.SETUP)

        expect(restoredDest(lastStoreUrl())).toBe('/setup')
    })

    it('never puts a claim password from the kept redirect into the hand-off', () => {
        window.history.replaceState(null, '', '/setup')
        setRedirectUrl('/claim?c=8453&i=1#p=SECRET', 'deep-link')

        openStore('android', MIGRATION_SURFACES.SETUP)

        expect(lastStoreUrl()).not.toContain('SECRET')
        expect(restoredDest(lastStoreUrl())).toBe('/setup')
    })

    it('an explicit hand-off destination still wins', () => {
        window.history.replaceState(null, '', '/setup')
        setRedirectUrl('/rewards', 'deep-link')

        openStore('android', MIGRATION_SURFACES.SETUP, { dest: '/card' })

        expect(restoredDest(lastStoreUrl())).toBe('/card')
    })

    it('a stored redirect does not override any page other than /setup', () => {
        window.history.replaceState(null, '', '/card')
        setRedirectUrl('/rewards', 'deep-link')

        openStore('android', MIGRATION_SURFACES.SETUP)

        expect(restoredDest(lastStoreUrl())).toBe('/card')
    })
})
