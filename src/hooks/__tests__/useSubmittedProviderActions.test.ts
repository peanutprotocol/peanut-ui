import { act, renderHook } from '@testing-library/react'
import {
    __resetSubmittedProviderActionsForTests,
    applySubmittedProviderActions,
    markProviderActionSubmitted,
    providerResubmitMarker,
    reconcileSubmittedProviderActions,
    SUBMITTED_PROVIDER_ACTION_WINDOW_MS,
    useSubmittedProviderActionKeys,
} from '@/hooks/useSubmittedProviderActions'
import type { FeatureReport, NextAction } from '@/types/capabilities'

const POA_ACTION: NextAction = {
    key: 'sumsub:proof_of_address',
    kind: 'sumsub',
    purpose: 'unlock-bridge',
    levelKey: 'proof_of_address',
}
const TOS_ACTION: NextAction = {
    key: 'accept-tos',
    kind: 'accept-tos',
    purpose: 'unlock-bridge',
}

const makeReport = (): FeatureReport => ({
    qr: { state: 'on' },
    card: { state: 'ready' },
    local: {
        state: 'action_required',
        action: 'sumsub:pep',
        accounts: { ARS: { state: 'action_required', action: 'sumsub:pep' } },
    },
    bank: {
        state: 'action_required',
        action: POA_ACTION.key,
        accounts: {
            USD: { state: 'action_required', action: POA_ACTION.key },
            EUR: { state: 'action_required', action: POA_ACTION.key },
            GBP: { state: 'action_required', action: TOS_ACTION.key },
        },
    },
})

describe('useSubmittedProviderActions', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        __resetSubmittedProviderActionsForTests()
    })

    afterEach(() => {
        __resetSubmittedProviderActionsForTests()
        jest.useRealTimers()
    })

    it('tracks submitted keys per user and expires them after the window', () => {
        const { result, rerender } = renderHook(({ id }: { id?: string }) => useSubmittedProviderActionKeys(id), {
            initialProps: { id: 'u1' },
        })
        expect(result.current.size).toBe(0)

        act(() => markProviderActionSubmitted('u1', POA_ACTION.key))
        expect(result.current.has(POA_ACTION.key)).toBe(true)

        rerender({ id: 'u2' })
        expect(result.current.size).toBe(0)

        rerender({ id: 'u1' })
        act(() => {
            jest.advanceTimersByTime(SUBMITTED_PROVIDER_ACTION_WINDOW_MS + 10)
        })
        expect(result.current.size).toBe(0)
    })

    it('projects submitted Sumsub action keys to Under review while leaving ToS and other providers untouched', () => {
        const report = makeReport()
        const projected = applySubmittedProviderActions(report, [POA_ACTION, TOS_ACTION], new Set([POA_ACTION.key]))!

        expect(projected.bank.accounts.USD).toEqual({ state: 'setting_up', inReview: true, action: undefined })
        expect(projected.bank.accounts.EUR).toEqual({ state: 'setting_up', inReview: true, action: undefined })
        // GBP still requires ToS, so GBP and the aggregate bank action keep pointing at ToS
        expect(projected.bank.accounts.GBP).toEqual({ state: 'action_required', action: TOS_ACTION.key })
        expect(projected.bank.state).toBe('action_required')
        expect(projected.bank.action).toBe(TOS_ACTION.key)
        // Manteca local step untouched
        expect(projected.local.accounts.ARS.state).toBe('action_required')
    })

    it('projects provider resubmit fallback marker onto Bridge sumsub steps without masking ToS or Manteca', () => {
        const report = makeReport()
        const projected = applySubmittedProviderActions(
            report,
            [POA_ACTION, TOS_ACTION],
            new Set([providerResubmitMarker('BRIDGE')])
        )!

        expect(projected.bank.accounts.USD).toEqual({ state: 'setting_up', inReview: true, action: undefined })
        expect(projected.bank.accounts.GBP).toEqual({ state: 'action_required', action: TOS_ACTION.key })
        expect(projected.local.accounts.ARS.state).toBe('action_required')
    })

    it('clears the marker as soon as raw /users/me catches up, so a later re-ask surfaces immediately', () => {
        const { result } = renderHook(() => useSubmittedProviderActionKeys('u1'))
        act(() => markProviderActionSubmitted('u1', POA_ACTION.key))
        expect(result.current.has(POA_ACTION.key)).toBe(true)

        // Backend caught up to Under review: raw report no longer asks for POA_ACTION.key
        const caughtUp: FeatureReport = {
            ...makeReport(),
            bank: {
                state: 'setting_up',
                inReview: true,
                accounts: {
                    USD: { state: 'setting_up', inReview: true },
                    EUR: { state: 'setting_up', inReview: true },
                },
            },
        }
        act(() => reconcileSubmittedProviderActions('u1', caughtUp, []))
        expect(result.current.has(POA_ACTION.key)).toBe(false)

        // Fast rejection re-opens POA_ACTION.key: nothing masks it
        const reAsked = makeReport()
        const projectedAfterReAsk = applySubmittedProviderActions(reAsked, [POA_ACTION, TOS_ACTION], result.current)!
        expect(projectedAfterReAsk.bank.accounts.USD.state).toBe('action_required')
    })
})
