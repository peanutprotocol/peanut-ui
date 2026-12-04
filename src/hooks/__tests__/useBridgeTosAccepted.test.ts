import { act, renderHook } from '@testing-library/react'
import type { FeatureReport, NextAction } from '@/types/capabilities'
import {
    __resetBridgeTosAcceptedForTests,
    applyBridgeTosAccepted,
    BRIDGE_TOS_ACCEPTED_WINDOW_MS,
    clearBridgeTosAccepted,
    markBridgeTosAccepted,
    useBridgeTosAccepted,
} from '../useBridgeTosAccepted'

const TOS_ACTION: NextAction = { key: 'bridge-tos', kind: 'accept-tos', purpose: 'unlock-bridge' }
const DOC_ACTION: NextAction = { key: 'sumsub:address_of_residence', kind: 'sumsub', purpose: 'address' }

const baseReport = (): FeatureReport => ({
    qr: { state: 'on' },
    card: { state: 'ready' },
    local: { state: 'ready', accounts: {} },
    bank: {
        state: 'action_required',
        action: 'bridge-tos',
        accounts: {
            USD: { state: 'action_required', action: 'bridge-tos' },
            EUR: { state: 'action_required', action: 'sumsub:address_of_residence' },
        },
    },
})

beforeEach(() => {
    jest.useFakeTimers()
    __resetBridgeTosAcceptedForTests()
})

afterEach(() => {
    __resetBridgeTosAcceptedForTests()
    jest.useRealTimers()
})

describe('useBridgeTosAccepted', () => {
    it('tracks accepted terms per userId and expires automatically', () => {
        const { result, rerender } = renderHook(({ id }: { id?: string }) => useBridgeTosAccepted(id), {
            initialProps: { id: 'user-a' },
        })
        expect(result.current).toBe(false)

        act(() => markBridgeTosAccepted('user-a'))
        expect(result.current).toBe(true)

        // Never leaks to another user
        rerender({ id: 'user-b' })
        expect(result.current).toBe(false)

        rerender({ id: 'user-a' })
        expect(result.current).toBe(true)

        act(() => jest.advanceTimersByTime(BRIDGE_TOS_ACCEPTED_WINDOW_MS))
        expect(result.current).toBe(false)
    })

    it('clearBridgeTosAccepted clears only the matching user', () => {
        const { result } = renderHook(() => useBridgeTosAccepted('user-a'))
        act(() => markBridgeTosAccepted('user-a'))
        expect(result.current).toBe(true)

        act(() => clearBridgeTosAccepted('user-b'))
        expect(result.current).toBe(true)

        act(() => clearBridgeTosAccepted('user-a'))
        expect(result.current).toBe(false)
    })
})

describe('applyBridgeTosAccepted', () => {
    it('moves only accept-tos bank entries to setting_up and leaves other bank actions intact', () => {
        const report = baseReport()
        const projected = applyBridgeTosAccepted(report, [TOS_ACTION, DOC_ACTION], true)!

        expect(projected.bank.state).toBe('setting_up')
        expect(projected.bank.action).toBeUndefined()
        expect(projected.bank.accounts.USD).toEqual({ state: 'setting_up', action: undefined })
        // EUR proof-of-address action is NOT accept-tos and stays action_required
        expect(projected.bank.accounts.EUR).toEqual({
            state: 'action_required',
            action: 'sumsub:address_of_residence',
        })
    })

    it('returns the same reference when tosAccepted is false or no entry asks for accept-tos', () => {
        const report = baseReport()
        expect(applyBridgeTosAccepted(report, [TOS_ACTION], false)).toBe(report)

        const settled: FeatureReport = {
            ...report,
            bank: { state: 'on', accounts: { USD: { state: 'on' } } },
        }
        expect(applyBridgeTosAccepted(settled, [TOS_ACTION], true)).toBe(settled)
    })
})
