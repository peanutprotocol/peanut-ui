import React from 'react'
import { act, renderHook } from '@testing-library/react'
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import type { Address } from 'viem'
import { AuthContext } from '@/context/authContext'
import { DirectSendFlowProvider, useDirectSendFlowContext, type DirectSendRecipient } from '../DirectSendFlowContext'
import { readSendDraft, writeSendDraft } from '../sendDraft'

// Chip BLOCKING on ui#4447: on a cold load the recipient can resolve before /users/me. A draft read then
// would use the guest key and copy a guest's amount and comment into the account that signs in.
const recipient = {
    username: 'alice',
    address: '0x0000000000000000000000000000000000000001' as Address,
} as DirectSendRecipient

type Auth = React.ContextType<typeof AuthContext>
const authOf = (isFetchingUser: boolean, userId: string | null) =>
    ({ isFetchingUser, user: userId ? { user: { userId } } : null }) as unknown as Auth

function renderWithAuth(initialAuth: Auth) {
    let auth = initialAuth
    const Nuqs = withNuqsTestingAdapter()
    const hook = renderHook(() => useDirectSendFlowContext(), {
        wrapper: ({ children }) => (
            <Nuqs>
                <AuthContext.Provider value={auth}>
                    <DirectSendFlowProvider initialRecipient={recipient}>{children}</DirectSendFlowProvider>
                </AuthContext.Provider>
            </Nuqs>
        ),
    })
    return {
        ...hook,
        settle: (next: Auth) => {
            auth = next
            hook.rerender()
        },
    }
}

beforeEach(() => window.sessionStorage.clear())

it('waits for auth, then restores the signed-in account draft', () => {
    writeSendDraft('u1', 'alice', { amount: '25', message: 'Dinner' })

    const { result, settle } = renderWithAuth(authOf(true, null))
    expect(result.current.amount).toBe('')
    expect(result.current.attachment.message).toBeUndefined()

    settle(authOf(false, 'u1'))
    expect(result.current.amount).toBe('25')
    expect(result.current.usdAmount).toBe('25')
    expect(result.current.attachment.message).toBe('Dinner')
    expect(readSendDraft('u1', 'alice')).toEqual({ amount: '25', message: 'Dinner' })
})

// independent review of ui#4447: drafts must not cross accounts when the account changes on the page,
// and a guest (or a failed /users/me, which also reads as no user) keeps no draft at all
it('never writes what was typed under one account into another one', () => {
    writeSendDraft('u1', 'alice', { amount: '25', message: 'Dinner' })
    const { result, settle } = renderWithAuth(authOf(false, 'u1'))
    act(() => result.current.setAttachment({ message: 'for u1 only' }))
    expect(readSendDraft('u1', 'alice')?.message).toBe('for u1 only')

    settle(authOf(false, 'u2'))
    act(() => result.current.setAttachment({ message: 'typed after the switch' }))
    expect(readSendDraft('u2', 'alice')).toBeNull()
    expect(readSendDraft('u1', 'alice')?.message).toBe('for u1 only')
})

it('keeps no draft for a guest, so a later sign-in has nothing to copy', () => {
    const { result, settle } = renderWithAuth(authOf(false, null))
    act(() => result.current.setAttachment({ message: 'guest note' }))
    expect(window.sessionStorage.length).toBe(0)

    settle(authOf(false, 'u1'))
    act(() => result.current.setAttachment({ message: 'guest note, still' }))
    expect(readSendDraft('u1', 'alice')).toBeNull()
})

it('restores at once when auth has already answered', () => {
    writeSendDraft('u1', 'alice', { amount: '12', message: 'Lunch' })
    const { result } = renderWithAuth(authOf(false, 'u1'))
    expect(result.current.amount).toBe('12')
    expect(result.current.attachment.message).toBe('Lunch')
})
