jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: jest.fn() }) }))
import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { setAuthToken } from '@/utils/auth-token'
/**
 * Slava, 2026-10-27: answers typed before the ID check survive remounts
 * within this browser session. They never persist to localStorage.
 */
import { act } from '@testing-library/react'
import { saveKycAnswers } from '@/app/actions/kyc-paperwork-verification'
import type { PaperworkVerificationStep } from '@/app/actions/types/kyc-paperwork-verification.types'
import { useOptionalAuth } from '@/context/authContext'
import {
    forgetAnswerDraft,
    forgetAnswerDraftOnResidenceChange,
    forgetSavedAnswers,
    keepAnswerDraft,
    readAnswerDraft,
    sweepExpiredAnswerDrafts,
    withAnswerDraft,
} from '../answerDraft'
import { useAnswerForm } from '../useAnswerForm'

jest.mock('@/app/actions/kyc-paperwork-verification', () => ({ saveKycAnswers: jest.fn() }))
jest.mock('@/context/authContext', () => ({ useOptionalAuth: jest.fn() }))
const save = jest.mocked(saveKycAnswers)
const auth = jest.mocked(useOptionalAuth)
const signedIn = (userId: string, declared?: string) =>
    auth.mockReturnValue({
        user: {
            user: { userId },
            ...(declared && { residence: { verified: null, declared: { country: declared } } }),
        },
    } as never)

const PHONE: PaperworkVerificationStep = {
    id: 'phone',
    features: ['card'],
    answered: false,
    fields: [{ key: 'phone', kind: 'phone', required: true, value: null }],
}
const BIRTH: PaperworkVerificationStep = {
    id: 'birth',
    features: ['bank'],
    answered: false,
    fields: [
        { key: 'countryOfBirth', kind: 'country', required: true, value: null },
        { key: 'cityOfBirth', kind: 'place', required: true, value: null },
    ],
}

beforeEach(() => {
    window.sessionStorage.clear()
    window.localStorage.clear()
    jest.useRealTimers()
    save.mockReset()
    signedIn('user-1')
    setAuthToken(`x.${btoa(JSON.stringify({ userId: 'user-1' }))}.y`)
})

describe('the session draft', () => {
    test('belongs to one account', () => {
        keepAnswerDraft('user-1', { phone: '+351 912 345 678' })
        expect(readAnswerDraft('user-1')).toEqual({ phone: '+351 912 345 678' })
        expect(readAnswerDraft('user-2')).toEqual({})
        expect(readAnswerDraft(undefined)).toEqual({})
    })

    test('never keeps the tax number', () => {
        keepAnswerDraft('user-1', { taxId: '412-55-0198' })
        expect(window.sessionStorage.length).toBe(0)
        keepAnswerDraft('user-1', { taxId: '412-55-0198', street: 'Rua Augusta 1' })
        expect(readAnswerDraft('user-1')).toEqual({ street: 'Rua Augusta 1' })
    })

    test('drops what a save stored and keeps an answer edited since', () => {
        keepAnswerDraft('user-1', { countryOfBirth: 'UA', cityOfBirth: 'Kyiv' })
        forgetSavedAnswers('user-1', { countryOfBirth: 'UA', cityOfBirth: 'Odesa' })
        expect(readAnswerDraft('user-1')).toEqual({ cityOfBirth: 'Kyiv' })
        forgetSavedAnswers('user-1', { cityOfBirth: 'Kyiv' })
        expect(window.sessionStorage.length).toBe(0)
    })

    test('is gone after a week', () => {
        jest.useFakeTimers({ now: new Date('2026-10-27T10:00:00Z') })
        keepAnswerDraft('user-1', { phone: '+351 912 345 678' })
        jest.setSystemTime(new Date('2026-11-03T10:00:01Z'))
        expect(readAnswerDraft('user-1')).toEqual({})
        expect(window.sessionStorage.length).toBe(0)
    })

    test('fills only what the server has no value for, never a locked field', () => {
        const fields = [
            { key: 'phone', kind: 'phone' as const, required: true, value: '+14155550100' },
            { key: 'sex', kind: 'choice' as const, required: true, value: null, locked: true },
            { key: 'occupation', kind: 'choice' as const, required: true, value: null },
        ]
        const draft = { phone: '+351 912 345 678', sex: 'female', occupation: 'teacher' }
        expect(withAnswerDraft({ phone: '+14155550100', sex: '', occupation: '' }, fields, draft)).toEqual({
            phone: '+14155550100',
            sex: '',
            occupation: 'teacher',
        })
    })

    test('a device without storage keeps the answers in memory only', () => {
        const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError')
        })
        expect(() => keepAnswerDraft('user-1', { phone: '+1' })).not.toThrow()
        setItem.mockRestore()
    })
})

describe('expired drafts', () => {
    test('of every account are removed at app start, fresh ones and other keys stay', () => {
        jest.useFakeTimers({ now: new Date('2026-10-27T10:00:00Z') })
        keepAnswerDraft('user-old', { phone: '+351 912 345 678' })
        jest.setSystemTime(new Date('2026-11-02T10:00:00Z'))
        keepAnswerDraft('user-fresh', { phone: '+14155550100' })
        window.sessionStorage.setItem('peanut:kycAnswerDraft:user-broken', '{not json')
        window.sessionStorage.setItem('peanut:declaredResidence:user-old', 'PT')
        jest.setSystemTime(new Date('2026-11-03T10:00:01Z'))

        sweepExpiredAnswerDrafts()

        expect(window.sessionStorage.getItem('peanut:kycAnswerDraft:user-old')).toBeNull()
        expect(window.sessionStorage.getItem('peanut:kycAnswerDraft:user-broken')).toBeNull()
        expect(readAnswerDraft('user-fresh')).toEqual({ phone: '+14155550100' })
        expect(window.sessionStorage.getItem('peanut:declaredResidence:user-old')).toBe('PT')
    })
})

describe('a change of declared residence', () => {
    test('drops answers typed for the old country', () => {
        keepAnswerDraft('user-1', { street: 'Rua Augusta 1' }, 'PT')
        forgetAnswerDraftOnResidenceChange('user-1', 'PT')
        expect(readAnswerDraft('user-1', 'PT')).toEqual({ street: 'Rua Augusta 1' })
        forgetAnswerDraftOnResidenceChange('user-1', 'ES')
        expect(window.sessionStorage.length).toBe(0)
    })

    test('keeps the draft while the residence is unknown', () => {
        keepAnswerDraft('user-1', { street: 'Rua Augusta 1' }, 'PT')
        forgetAnswerDraftOnResidenceChange('user-1', undefined)
        expect(readAnswerDraft('user-1')).toEqual({ street: 'Rua Augusta 1' })
    })

    test('is read as no draft, so the old address never fills the new country', () => {
        keepAnswerDraft('user-1', { street: 'Rua Augusta 1' }, 'PT')
        expect(readAnswerDraft('user-1', 'ES')).toEqual({})
        expect(window.sessionStorage.length).toBe(0)
    })

    test("starts a new draft instead of mixing in the old country's answers", () => {
        keepAnswerDraft('user-1', { street: 'Rua Augusta 1' }, 'PT')
        keepAnswerDraft('user-1', { phone: '+34 600 000 000' }, 'ES')
        expect(readAnswerDraft('user-1', 'ES')).toEqual({ phone: '+34 600 000 000' })
    })

    test("on a question screen follows the account's declared residence", () => {
        signedIn('user-1', 'PT')
        const before = renderHook(() => useAnswerForm([PHONE]))
        act(() => before.result.current.change('phone', '+351 912 345 678'))
        before.unmount()

        signedIn('user-1', 'ES')
        const after = renderHook(() => useAnswerForm([PHONE]))
        expect(after.result.current.values).toEqual({ phone: '' })
        expect(window.sessionStorage.length).toBe(0)
    })
})

describe('a question screen', () => {
    test('reopens in the same session with what was typed but not saved', () => {
        const before = renderHook(() => useAnswerForm([BIRTH]))
        act(() => before.result.current.change('countryOfBirth', 'UA'))
        act(() => before.result.current.change('cityOfBirth', 'Odesa'))
        before.unmount()

        const after = renderHook(() => useAnswerForm([BIRTH]))
        expect(after.result.current.values).toEqual({ countryOfBirth: 'UA', cityOfBirth: 'Odesa' })
    })

    test('forgets the answers once Sumsub has them', async () => {
        save.mockResolvedValue({ kind: 'saved', next: null })
        const { result } = renderHook(() => useAnswerForm([PHONE]))
        act(() => result.current.change('phone', '+351 912 345 678'))
        expect(readAnswerDraft('user-1')).toEqual({ phone: '+351 912 345 678' })
        await act(async () => {
            await result.current.save()
        })
        expect(save).toHaveBeenCalledWith('phone', { phone: '+351912345678' }, undefined, 'user-1')
        expect(readAnswerDraft('user-1')).toEqual({})
    })

    test('keeps the answers when the save fails', async () => {
        jest.useFakeTimers()
        save.mockResolvedValue({ kind: 'retry' })
        const { result } = renderHook(() => useAnswerForm([PHONE]))
        act(() => result.current.change('phone', '+351 912 345 678'))
        let pending!: ReturnType<typeof result.current.save>
        act(() => {
            pending = result.current.save()
        })
        await act(async () => {
            await jest.advanceTimersByTimeAsync(5_000)
            await pending
        })
        expect(save).toHaveBeenCalledTimes(3)
        expect(readAnswerDraft('user-1')).toEqual({ phone: '+351 912 345 678' })
    })

    test('signed out, nothing is written to the device', () => {
        auth.mockReturnValue(null)
        const { result } = renderHook(() => useAnswerForm([PHONE]))
        act(() => result.current.change('phone', '+351 912 345 678'))
        expect(window.sessionStorage.length).toBe(0)
        forgetAnswerDraft(undefined)
    })
})

describe('persistent draft removal', () => {
    test('keeps answers only in session storage', () => {
        keepAnswerDraft('user-1', { phone: '+351 912 345 678', street: 'Rua Augusta 1' }, 'PT')
        expect(window.sessionStorage.getItem('peanut:kycAnswerDraft:user-1')).toContain('Rua Augusta 1')
        expect(window.localStorage.length).toBe(0)
        window.sessionStorage.clear()
        expect(readAnswerDraft('user-1', 'PT')).toEqual({})
    })

    test('purges every old persistent draft without importing answers or deleting unrelated data', () => {
        window.localStorage.setItem(
            'peanut:kycAnswerDraft:user-1',
            JSON.stringify({
                values: { street: 'Do not restore this address' },
                updatedAt: Date.now(),
                residence: 'PT',
            })
        )
        window.localStorage.setItem('peanut:kycAnswerDraft:user-2', '{broken')
        window.localStorage.setItem('peanut:declaredResidence:user-1', 'PT')
        window.localStorage.setItem('unrelated', 'keep me')
        sweepExpiredAnswerDrafts()
        expect(window.localStorage.getItem('peanut:kycAnswerDraft:user-1')).toBeNull()
        expect(window.localStorage.getItem('peanut:kycAnswerDraft:user-2')).toBeNull()
        expect(window.localStorage.getItem('peanut:declaredResidence:user-1')).toBe('PT')
        expect(window.localStorage.getItem('unrelated')).toBe('keep me')
        expect(readAnswerDraft('user-1', 'PT')).toEqual({})
        expect(window.sessionStorage.length).toBe(0)
    })

    test('explicit forgetting clears this account from both stores and preserves another session draft', () => {
        keepAnswerDraft('user-1', { street: 'Rua Augusta 1' })
        keepAnswerDraft('user-2', { cityOfBirth: 'Kyiv' })
        window.localStorage.setItem('peanut:kycAnswerDraft:user-1', 'old persistent answers')
        forgetAnswerDraft('user-1')
        expect(readAnswerDraft('user-1')).toEqual({})
        expect(window.localStorage.getItem('peanut:kycAnswerDraft:user-1')).toBeNull()
        expect(readAnswerDraft('user-2')).toEqual({ cityOfBirth: 'Kyiv' })
    })
})
