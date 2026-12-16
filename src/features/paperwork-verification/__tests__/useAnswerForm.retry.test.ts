jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: jest.fn() }) }))
import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { act } from '@testing-library/react'
import { saveKycAnswers } from '@/app/actions/kyc-paperwork-verification'
import type { PaperworkVerificationStep, SaveAnswersResult } from '@/app/actions/types/kyc-paperwork-verification.types'
import { clearAuthToken, setAuthToken } from '@/utils/auth-token'
import { SAVE_RETRY_DELAYS_MS, saveWithRetries, useAnswerForm } from '../useAnswerForm'

jest.mock('@/app/actions/kyc-paperwork-verification', () => ({ saveKycAnswers: jest.fn() }))
let mockUserId = 'user-a'
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => ({ user: { user: { userId: mockUserId } } }),
}))

const jwt = (userId: string) => `x.${btoa(JSON.stringify({ userId }))}.y`
const step = (id: PaperworkVerificationStep['id'], key: string): PaperworkVerificationStep => ({
    id,
    features: ['base'],
    fields: [{ key, kind: 'choice', required: true, options: ['a', 'b'], value: 'a' }],
    answered: false,
})
const purposeStep = step('purpose', 'bankPurpose')
const workStep = step('work', 'employmentStatus')
const save = jest.mocked(saveKycAnswers)

beforeEach(() => {
    jest.useFakeTimers()
    window.sessionStorage.clear()
    mockUserId = 'user-a'
    setAuthToken(jwt('user-a'))
    save.mockReset().mockResolvedValue({ kind: 'saved', next: null })
})

afterEach(() => {
    jest.useRealTimers()
})

describe('useAnswerForm silent retry backoff', () => {
    it('recovers silently from a transient 503 on attempt 1 without showing formError', async () => {
        save.mockResolvedValueOnce({ kind: 'retry' }).mockResolvedValueOnce({ kind: 'saved', next: 'work' })
        const view = renderHook(() => useAnswerForm([purposeStep], 'bank'))

        let outcome!: Awaited<ReturnType<typeof view.result.current.save>>
        let pending!: ReturnType<typeof view.result.current.save>
        act(() => {
            pending = view.result.current.save()
        })
        await act(async () => {
            await Promise.resolve()
        })
        expect(save).toHaveBeenCalledTimes(1)
        expect(view.result.current.saving).toBe(true)
        expect(view.result.current.formError).toBeNull()

        await act(async () => {
            await jest.advanceTimersByTimeAsync(SAVE_RETRY_DELAYS_MS[0] - 1)
        })
        expect(save).toHaveBeenCalledTimes(1)

        await act(async () => {
            await jest.advanceTimersByTimeAsync(1)
            outcome = await pending
        })
        expect(save).toHaveBeenCalledTimes(2)
        expect(outcome).toEqual({ ok: true, next: 'work' })
        expect(view.result.current.formError).toBeNull()
        expect(view.result.current.saving).toBe(false)
    })

    it('exhausts retries on persistent 503 and sets formError to retry with step metadata', async () => {
        save.mockResolvedValue({ kind: 'retry' })
        const view = renderHook(() => useAnswerForm([purposeStep], 'bank'))

        let outcome!: Awaited<ReturnType<typeof view.result.current.save>>
        let pending!: ReturnType<typeof view.result.current.save>
        act(() => {
            pending = view.result.current.save()
        })
        await act(async () => {
            await jest.advanceTimersByTimeAsync(SAVE_RETRY_DELAYS_MS[0] + SAVE_RETRY_DELAYS_MS[1])
            outcome = await pending
        })
        expect(save).toHaveBeenCalledTimes(SAVE_RETRY_DELAYS_MS.length + 1)
        expect(outcome).toEqual({ ok: false, error: 'retry', formError: 'retry', step: 'purpose' })
        expect(view.result.current.formError).toBe('retry')
        expect(view.result.current.saving).toBe(false)
    })

    it('treats thrown network rejections as retryable and preserves failing step on exhaustion', async () => {
        save.mockRejectedValueOnce(new Error('network reset')).mockResolvedValueOnce({ kind: 'saved', next: null })
        const recovered = renderHook(() => useAnswerForm([purposeStep], 'card'))
        let recoveredOutcome!: Awaited<ReturnType<typeof recovered.result.current.save>>
        let pending!: ReturnType<typeof recovered.result.current.save>
        act(() => {
            pending = recovered.result.current.save()
        })
        await act(async () => {
            await jest.advanceTimersByTimeAsync(SAVE_RETRY_DELAYS_MS[0])
            recoveredOutcome = await pending
        })
        expect(save).toHaveBeenCalledTimes(2)
        expect(recoveredOutcome).toEqual({ ok: true, next: null })
        expect(recovered.result.current.formError).toBeNull()

        save.mockReset().mockRejectedValue(new Error('offline'))
        const exhausted = renderHook(() => useAnswerForm([purposeStep], 'card'))
        let exhaustedOutcome!: Awaited<ReturnType<typeof exhausted.result.current.save>>
        act(() => {
            pending = exhausted.result.current.save()
        })
        await act(async () => {
            await jest.advanceTimersByTimeAsync(SAVE_RETRY_DELAYS_MS[0] + SAVE_RETRY_DELAYS_MS[1])
            exhaustedOutcome = await pending
        })
        expect(save).toHaveBeenCalledTimes(SAVE_RETRY_DELAYS_MS.length + 1)
        expect(exhaustedOutcome).toEqual({ ok: false, error: 'retry', formError: 'retry', step: 'purpose' })
        expect(exhausted.result.current.formError).toBe('retry')
    })

    it('skips already-saved steps when retrying a multi-step batch', async () => {
        save.mockResolvedValueOnce({ kind: 'saved', next: 'work' })
            .mockResolvedValueOnce({ kind: 'retry' })
            .mockResolvedValueOnce({ kind: 'saved', next: null })
        const view = renderHook(() => useAnswerForm([purposeStep, workStep], 'bank'))

        let outcome!: Awaited<ReturnType<typeof view.result.current.save>>
        let pending!: ReturnType<typeof view.result.current.save>
        act(() => {
            pending = view.result.current.save()
        })
        await act(async () => {
            await jest.advanceTimersByTimeAsync(SAVE_RETRY_DELAYS_MS[0])
            outcome = await pending
        })
        expect(outcome).toEqual({ ok: true, next: null })
        expect(save.mock.calls.map(([stepId]) => stepId)).toEqual(['purpose', 'work', 'work'])
        expect(view.result.current.formError).toBeNull()
    })

    it.each<[string, SaveAnswersResult]>([
        ['422 invalid', { kind: 'invalid', errors: { bankPurpose: 'invalid_option' } }],
        ['409 conflict', { kind: 'conflict', code: 'feature_not_selected' }],
        ['409 retry_later', { kind: 'conflict', code: 'retry_later' }],
        ['429 rate_limited', { kind: 'blocked', code: 'rate_limited' }],
        ['400 invalid_body', { kind: 'blocked', code: 'invalid_body' }],
        ['404 unknown_step', { kind: 'blocked', code: 'unknown_step' }],
    ])('does not retry non-retryable %s outcomes', async (_label, response) => {
        save.mockResolvedValueOnce(response)
        const view = renderHook(() => useAnswerForm([purposeStep], 'bank'))

        let outcome!: Awaited<ReturnType<typeof view.result.current.save>>
        await act(async () => {
            outcome = await view.result.current.save()
        })
        expect(save).toHaveBeenCalledTimes(1)
        expect(outcome.ok).toBe(false)
    })

    it('cancels retry backoff immediately on unmount without sending another request', async () => {
        save.mockResolvedValue({ kind: 'retry' })
        const view = renderHook(() => useAnswerForm([purposeStep], 'bank'))

        let pending!: ReturnType<typeof view.result.current.save>
        act(() => {
            pending = view.result.current.save()
        })
        await act(async () => {
            await Promise.resolve()
        })
        expect(save).toHaveBeenCalledTimes(1)

        // Unmounting during backoff aborts the sleep immediately without advancing timers.
        view.unmount()
        const outcome = await pending
        expect(outcome).toEqual({ ok: false, error: 'session_changed', formError: 'unavailable' })

        await act(async () => {
            await jest.advanceTimersByTimeAsync(10_000)
        })
        expect(save).toHaveBeenCalledTimes(1)
    })

    it.each(['switched', 'cleared'] as const)(
        'stops retrying when the session is %s during backoff',
        async (change) => {
            save.mockResolvedValue({ kind: 'retry' })
            const view = renderHook(() => useAnswerForm([purposeStep], 'bank'))

            let pending!: ReturnType<typeof view.result.current.save>
            act(() => {
                pending = view.result.current.save()
            })
            await act(async () => {
                await Promise.resolve()
            })
            expect(save).toHaveBeenCalledTimes(1)

            if (change === 'switched') {
                setAuthToken(jwt('user-b'))
            } else {
                await act(async () => {
                    await clearAuthToken()
                })
            }

            let outcome!: Awaited<ReturnType<typeof view.result.current.save>>
            await act(async () => {
                await jest.advanceTimersByTimeAsync(SAVE_RETRY_DELAYS_MS[0])
                outcome = await pending
            })
            expect(save).toHaveBeenCalledTimes(1)
            expect(outcome).toEqual({ ok: false, error: 'session_changed', formError: 'unavailable' })
            expect(view.result.current.formError).toBeNull()
        }
    )

    it('saveWithRetries forwards attemptId and stops if the token switches during backoff', async () => {
        save.mockResolvedValueOnce({ kind: 'retry' })
        const pending = saveWithRetries(
            [purposeStep],
            { bankPurpose: 'a' },
            'card',
            'user-a',
            () => true,
            'attempt-123'
        )
        await Promise.resolve()
        expect(save).toHaveBeenCalledWith(
            'purpose',
            { bankPurpose: 'a' },
            'card',
            'user-a',
            'attempt-123',
            expect.any(Function)
        )

        setAuthToken(jwt('user-b'))
        await jest.advanceTimersByTimeAsync(SAVE_RETRY_DELAYS_MS[0])
        await expect(pending).resolves.toEqual({ ok: false, error: 'session_changed', formError: 'unavailable' })
        expect(save).toHaveBeenCalledTimes(1)
    })
})
