/**
 * Every picker reads the saved accounts from the cached user. A deleted account
 * must leave that list and stay out of it: a profile read that began before the
 * delete still holds the account.
 */
import React from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { USER } from '@/constants/query.consts'
import {
    mantecaWithdrawIntent,
    pendingChargeSendKey,
    writePendingChargeSend,
} from '@/features/payments/shared/utils/pending-charge-send'
import { useRemoveAccount } from '../useRemoveAccount'
import { WithdrawalNotConfirmedError } from '../withdrawal-not-confirmed-error'

const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))

const BRIDGE_ACCOUNT = { id: 'bridge-account', type: 'iban' }
const MANTECA_ACCOUNT = { id: 'manteca-account', type: 'manteca' }
const PROFILE = { user: { userId: 'user' }, accounts: [BRIDGE_ACCOUNT, MANTECA_ACCOUNT] }

function setup() {
    const client = new QueryClient()
    client.setQueryData([USER], PROFILE)
    const { result } = renderHook(() => useRemoveAccount(), {
        wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    })
    return { client, remove: result.current, profile: () => client.getQueryData([USER]) }
}

beforeEach(() => {
    jest.clearAllMocks()
    localStorage.clear()
    mockApiFetch.mockResolvedValue({ ok: true, status: 200 })
})

it.each([
    ['Bridge', BRIDGE_ACCOUNT, MANTECA_ACCOUNT],
    ['Manteca', MANTECA_ACCOUNT, BRIDGE_ACCOUNT],
])('takes a deleted %s account off the list, without reading the profile again', async (_provider, deleted, kept) => {
    const { remove, profile } = setup()

    await act(() => remove(deleted.id))

    expect(profile()).toEqual({ ...PROFILE, accounts: [kept] })
    expect(mockApiFetch).toHaveBeenCalledTimes(1)
})

it('keeps a deleted account off the list when a profile read from before the delete answers late', async () => {
    const { client, remove, profile } = setup()
    let answer = (_profile: typeof PROFILE) => {}
    const read = client
        .fetchQuery({ queryKey: [USER], queryFn: () => new Promise<typeof PROFILE>((resolve) => (answer = resolve)) })
        .catch(() => undefined)

    await act(() => remove(BRIDGE_ACCOUNT.id))
    answer(PROFILE)
    await read

    expect(profile()).toEqual({ ...PROFILE, accounts: [MANTECA_ACCOUNT] })
})

it('keeps the account and reports the failure when the delete fails', async () => {
    mockApiFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'no' }) })
    const { remove, profile } = setup()

    await expect(remove(BRIDGE_ACCOUNT.id)).rejects.toBeDefined()

    expect(profile()).toEqual(PROFILE)
})

it('keeps an account whose withdrawal is not confirmed: the hold ends only through that account', async () => {
    writePendingChargeSend(pendingChargeSendKey('user', mantecaWithdrawIntent(MANTECA_ACCOUNT.id)), {
        chargeId: 'order',
        startedAt: Date.now(),
        userOps: [],
        backendBroadcast: true,
    })
    const { remove, profile } = setup()

    await expect(remove(MANTECA_ACCOUNT.id)).rejects.toBeInstanceOf(WithdrawalNotConfirmedError)
    expect(mockApiFetch).not.toHaveBeenCalled()
    expect(profile()).toEqual(PROFILE)

    await act(() => remove(BRIDGE_ACCOUNT.id))
    expect(profile()).toEqual({ ...PROFILE, accounts: [MANTECA_ACCOUNT] })
})
