jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * The cap-nudge flow lives in the verification host, which stays mounted for the session: it must not keep
 * `GET /users/limits` (Manteca and Avenia) fetching on every window focus. It reads the limits only to
 * refetch them after a submit (review L7, 30 Nov 2026).
 */
import { renderHook } from '@testing-library/react'
import { useCapNudge } from '../useCapNudge'

const mockUseLimits = jest.fn((_options?: { enabled?: boolean }) => ({ refetch: jest.fn() }))
jest.mock('@/hooks/useLimits', () => ({ useLimits: (options?: { enabled?: boolean }) => mockUseLimits(options) }))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-1' } }, fetchUser: jest.fn() }),
}))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ rails: [], nextActions: [] }) }))
jest.mock('@/app/actions/sumsub', () => ({ startKycAction: jest.fn() }))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({ SumsubKycWrapper: () => null }))

it('never fetches the limits on its own', () => {
    renderHook(() => useCapNudge())
    expect(mockUseLimits).toHaveBeenCalled()
    for (const [options] of mockUseLimits.mock.calls) expect(options).toEqual({ enabled: false })
})
