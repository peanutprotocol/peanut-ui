import { act, renderHook } from '@testing-library/react'
import type { FeatureReport, NextAction } from '@/types/capabilities'
import {
    __resetBridgeTosAcceptedForTests,
    applyBridgeTosAccepted,
    BRIDGE_TOS_ACCEPTED_WINDOW_MS,
    clearBridgeTosAccepted,
    markBridgeTosAccepted,
    useAcceptedBridgeTosKeys,
} from '../useBridgeTosAccepted'

const BASE_TOS: NextAction = { key: 'accept-tos', kind: 'accept-tos', purpose: 'unlock-bridge' }
const SEPA_TOS: NextAction = { key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'unlock-bridge-sepa' }
const DOC_ACTION: NextAction = { key: 'sumsub:address_of_residence', kind: 'sumsub', purpose: 'address' }

const baseReport = (): FeatureReport => ({
    qr: { state: 'on' },
    card: { state: 'ready' },
    local: { state: 'ready', accounts: {} },
    bank: {
        state: 'action_required',
        action: 'accept-tos',
        accounts: {
            USD: { state: 'action_required', action: 'accept-tos' },
            EUR: { state: 'action_required', action: 'accept-tos:sepa' },
            GBP: { state: 'action_required', action: 'sumsub:address_of_residence' },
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

describe('useAcceptedBridgeTosKeys', () => {
    it('tracks accepted action keys per userId and expires automatically', () => {
        const { result, rerender } = renderHook(({ id }: { id?: string }) => useAcceptedBridgeTosKeys(id), {
            initialProps: { id: 'user-a' },
        })
        expect(result.current.size).toBe(0)

        act(() => markBridgeTosAccepted('user-a', 'accept-tos'))
        expect(Array.from(result.current)).toEqual(['accept-tos'])

        // Never leaks to another user
        rerender({ id: 'user-b' })
        expect(result.current.size).toBe(0)

        rerender({ id: 'user-a' })
        expect(Array.from(result.current)).toEqual(['accept-tos'])

        act(() => jest.advanceTimersByTime(BRIDGE_TOS_ACCEPTED_WINDOW_MS))
        expect(result.current.size).toBe(0)
    })

    it('covers the full 4-minute verified-page provisioning wait without expiring early', () => {
        expect(BRIDGE_TOS_ACCEPTED_WINDOW_MS).toBeGreaterThanOrEqual(4 * 60_000)
        const { result } = renderHook(() => useAcceptedBridgeTosKeys('user-a'))
        act(() => markBridgeTosAccepted('user-a', 'accept-tos'))
        act(() => jest.advanceTimersByTime(3 * 60_000))
        expect(result.current.has('accept-tos')).toBe(true)
    })

    it('clearBridgeTosAccepted clears only the matching user and optional action key', () => {
        const { result } = renderHook(() => useAcceptedBridgeTosKeys('user-a'))
        act(() => {
            markBridgeTosAccepted('user-a', 'accept-tos')
            markBridgeTosAccepted('user-a', 'accept-tos:sepa')
        })
        expect(result.current.has('accept-tos')).toBe(true)
        expect(result.current.has('accept-tos:sepa')).toBe(true)

        act(() => clearBridgeTosAccepted('user-b', 'accept-tos'))
        expect(result.current.size).toBe(2)

        act(() => clearBridgeTosAccepted('user-a', 'accept-tos'))
        expect(Array.from(result.current)).toEqual(['accept-tos:sepa'])
    })
})

describe('applyBridgeTosAccepted', () => {
    it('moves only the accepted accept-tos key to setting_up and leaves SEPA v2 and non-ToS actions actionable', () => {
        const report = baseReport()
        const projected = applyBridgeTosAccepted(report, [BASE_TOS, SEPA_TOS, DOC_ACTION], new Set(['accept-tos']))!

        expect(projected.bank.accounts.USD).toEqual({ state: 'setting_up', action: undefined })
        // Distinct pending terms variant (SEPA v2) stays actionable
        expect(projected.bank.accounts.EUR).toEqual({ state: 'action_required', action: 'accept-tos:sepa' })
        // Non-ToS action stays actionable
        expect(projected.bank.accounts.GBP).toEqual({
            state: 'action_required',
            action: 'sumsub:address_of_residence',
        })
        // Bank summary keeps action_required because EUR/GBP still need action
        expect(projected.bank.state).toBe('action_required')
        expect(projected.bank.action).toBe('accept-tos:sepa')
    })

    it('moves bank summary to setting_up once no bank account still asks for an unaccepted action', () => {
        const report: FeatureReport = {
            ...baseReport(),
            bank: {
                state: 'action_required',
                action: 'accept-tos',
                accounts: { USD: { state: 'action_required', action: 'accept-tos' } },
            },
        }
        const projected = applyBridgeTosAccepted(report, [BASE_TOS], new Set(['accept-tos']))!
        expect(projected.bank.state).toBe('setting_up')
        expect(projected.bank.action).toBeUndefined()
        expect(projected.bank.accounts.USD).toEqual({ state: 'setting_up', action: undefined })
    })

    it('returns the same reference when acceptedKeys is empty or no entry matches', () => {
        const report = baseReport()
        expect(applyBridgeTosAccepted(report, [BASE_TOS, SEPA_TOS], new Set())).toBe(report)
        expect(applyBridgeTosAccepted(report, [BASE_TOS, SEPA_TOS], new Set(['accept-tos:other']))).toBe(report)
    })
})
