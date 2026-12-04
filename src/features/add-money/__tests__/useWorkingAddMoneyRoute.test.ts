/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react'
import { useWorkingAddMoneyRoute } from '../useWorkingAddMoneyRoute'

let mockAuth: {
    user: {
        user?: { userId?: string }
        residence?: { verified?: { country?: string }; declared?: { country?: string } }
        capabilities?: {
            features?: unknown
            routes?: unknown[]
        }
    } | null
    isFetchingUser: boolean
} | null = null

jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => mockAuth,
}))

describe('useWorkingAddMoneyRoute', () => {
    beforeEach(() => {
        mockAuth = null
    })

    it('returns null while the user profile is still loading so no crypto label flashes', () => {
        mockAuth = { user: null, isFetchingUser: true }
        const { result, rerender } = renderHook(() => useWorkingAddMoneyRoute())
        expect(result.current).toBeNull()

        mockAuth = {
            user: {
                user: { userId: 'u-ar' },
                residence: { verified: { country: 'AR' } },
                capabilities: {
                    features: {
                        qr: { state: 'on' },
                        card: { state: 'ready' },
                        bank: { state: 'refused', accounts: { USD: { state: 'refused' } } },
                        local: { state: 'on', accounts: { ARS: { state: 'on' } } },
                    },
                    routes: [],
                },
            },
            isFetchingUser: false,
        }
        rerender()
        expect(result.current).toEqual({ kind: 'ars', href: '/add-money/argentina/manteca' })
    })

    it('falls back to crypto once loaded without an enabled local rail', () => {
        mockAuth = {
            user: {
                user: { userId: 'u-es' },
                residence: { verified: { country: 'ES' } },
                capabilities: {
                    features: {
                        qr: { state: 'on' },
                        card: { state: 'ready' },
                        bank: { state: 'refused', accounts: { USD: { state: 'refused' } } },
                        local: { state: 'ready', accounts: {} },
                    },
                    routes: [],
                },
            },
            isFetchingUser: false,
        }
        const { result } = renderHook(() => useWorkingAddMoneyRoute())
        expect(result.current).toEqual({ kind: 'crypto', href: '/add-money/crypto' })
    })
})
