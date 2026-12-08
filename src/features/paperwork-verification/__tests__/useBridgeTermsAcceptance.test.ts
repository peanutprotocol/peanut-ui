import { act, renderHook } from '@testing-library/react'
import { acceptBridgeTerms } from '@/app/actions/users'
import { useBridgeTermsAcceptance } from '../useBridgeTermsAcceptance'

jest.mock('@/app/actions/users', () => ({ acceptBridgeTerms: jest.fn() }))

const mockAcceptBridgeTerms = acceptBridgeTerms as jest.MockedFunction<typeof acceptBridgeTerms>

beforeEach(() => mockAcceptBridgeTerms.mockReset())

describe('useBridgeTermsAcceptance (F0568)', () => {
    it('sets failed=true and resolves false instead of rejecting when acceptBridgeTerms throws', async () => {
        mockAcceptBridgeTerms.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        const { result } = renderHook(() => useBridgeTermsAcceptance())

        let ok: boolean | undefined
        await act(async () => {
            ok = await result.current.accept()
        })

        expect(ok).toBe(false)
        expect(result.current.accepting).toBe(false)
        expect(result.current.failed).toBe(true)
    })

    it('resolves true and clears failed when acceptance succeeds', async () => {
        mockAcceptBridgeTerms.mockResolvedValueOnce({ accepted: true })
        const { result } = renderHook(() => useBridgeTermsAcceptance())

        let ok: boolean | undefined
        await act(async () => {
            ok = await result.current.accept()
        })

        expect(ok).toBe(true)
        expect(result.current.accepting).toBe(false)
        expect(result.current.failed).toBe(false)
    })

    it('sets failed=true when acceptance returns neither accepted nor nothingToAccept', async () => {
        mockAcceptBridgeTerms.mockResolvedValueOnce({ accepted: false })
        const { result } = renderHook(() => useBridgeTermsAcceptance())

        let ok: boolean | undefined
        await act(async () => {
            ok = await result.current.accept()
        })

        expect(ok).toBe(false)
        expect(result.current.failed).toBe(true)
    })
})
