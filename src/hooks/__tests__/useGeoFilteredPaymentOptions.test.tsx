import { renderHook } from '@testing-library/react'
import type { PaymentMethod } from '@/constants/actionlist.consts'
import type { PixSendState } from '@/features/pix/usePixSendState'
import { useGeoFilteredPaymentOptions } from '../useGeoFilteredPaymentOptions'

let mockPixSendState: PixSendState = {
    isLoggedIn: false,
    offered: false,
    pixKeySend: { via: 'pay', block: null },
}
jest.mock('@/features/pix/usePixSendState', () => ({
    usePixSendState: () => mockPixSendState,
}))

const mockUseGeoLocation = jest.fn()
jest.mock('../useGeoLocation', () => ({
    useGeoLocation: (...args: unknown[]) => mockUseGeoLocation(...args),
}))

const METHODS: PaymentMethod[] = [
    { id: 'bank', title: 'Bank transfer', description: '', icons: [], soon: false },
    { id: 'mercadopago', title: 'Mercado Pago', description: '', icons: [], soon: false },
    { id: 'pix', title: 'Pix', description: '', icons: [], soon: false },
    { id: 'exchange-or-wallet', title: 'Crypto', description: '', icons: [], soon: false },
]

beforeEach(() => {
    jest.clearAllMocks()
    mockPixSendState = {
        isLoggedIn: false,
        offered: false,
        pixKeySend: { via: 'pay', block: null },
    }
    mockUseGeoLocation.mockReturnValue({
        countryCode: null,
        source: null,
        isLoading: true,
        error: null,
    })
})

describe('useGeoFilteredPaymentOptions', () => {
    it('shows Pix and skips IP geolocation for an eligible signed-in user', () => {
        mockPixSendState = {
            isLoggedIn: true,
            offered: true,
            pixKeySend: { via: 'withdraw', block: null },
        }

        const { result } = renderHook(() => useGeoFilteredPaymentOptions({ methods: METHODS }))

        expect(mockUseGeoLocation).toHaveBeenCalledWith({ enabled: false })
        expect(result.current.isLoading).toBe(false)
        expect(result.current.filteredMethods.map((m) => m.id)).toEqual(['bank', 'pix', 'exchange-or-wallet'])
    })

    it('hides Pix and skips IP geolocation for an ineligible signed-in user', () => {
        mockPixSendState = {
            isLoggedIn: true,
            offered: false,
            pixKeySend: { via: 'pay', block: null },
        }

        const { result } = renderHook(() => useGeoFilteredPaymentOptions({ methods: METHODS }))

        expect(mockUseGeoLocation).toHaveBeenCalledWith({ enabled: false })
        expect(result.current.isLoading).toBe(false)
        expect(result.current.filteredMethods.map((m) => m.id)).toEqual(['bank', 'mercadopago', 'exchange-or-wallet'])
    })

    it('uses IP geolocation for signed-out guests in Brazil', () => {
        mockUseGeoLocation.mockReturnValue({
            countryCode: 'BR',
            source: 'edge',
            isLoading: false,
            error: null,
        })

        const { result } = renderHook(() => useGeoFilteredPaymentOptions({ methods: METHODS }))

        expect(mockUseGeoLocation).toHaveBeenCalledWith({ enabled: true })
        expect(result.current.isLoading).toBe(false)
        expect(result.current.filteredMethods.map((m) => m.id)).toEqual(['bank', 'pix', 'exchange-or-wallet'])
    })

    it('uses IP geolocation for signed-out guests outside Brazil', () => {
        mockUseGeoLocation.mockReturnValue({
            countryCode: 'AR',
            source: 'edge',
            isLoading: false,
            error: null,
        })

        const { result } = renderHook(() => useGeoFilteredPaymentOptions({ methods: METHODS }))

        expect(mockUseGeoLocation).toHaveBeenCalledWith({ enabled: true })
        expect(result.current.isLoading).toBe(false)
        expect(result.current.filteredMethods.map((m) => m.id)).toEqual(['bank', 'mercadopago', 'exchange-or-wallet'])
    })
})
