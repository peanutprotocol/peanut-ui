/**
 * Every picker reads the saved accounts from the cached user. A deleted account
 * must leave that list even when the refresh after the delete fails, because a
 * failed refresh keeps the profile that still holds it.
 */
import React from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { USER } from '@/constants/query.consts'
import { useRemoveAccount } from '../useRemoveAccount'

const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
const mockFetchUser = jest.fn()
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ fetchUser: mockFetchUser }) }))

const BRIDGE_ACCOUNT = { id: 'bridge-account', type: 'iban' }
const MANTECA_ACCOUNT = { id: 'manteca-account', type: 'manteca' }

function setup() {
    const client = new QueryClient()
    client.setQueryData([USER], { user: { userId: 'user' }, accounts: [BRIDGE_ACCOUNT, MANTECA_ACCOUNT] })
    const { result } = renderHook(() => useRemoveAccount(), {
        wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    })
    return { remove: result.current, profile: () => client.getQueryData([USER]) }
}

beforeEach(() => jest.clearAllMocks())

it.each([
    ['Bridge', BRIDGE_ACCOUNT, MANTECA_ACCOUNT],
    ['Manteca', MANTECA_ACCOUNT, BRIDGE_ACCOUNT],
])('takes a deleted %s account off the list although the refresh fails', async (_provider, deleted, survivor) => {
    mockApiFetch.mockResolvedValue({ ok: true, status: 200 })
    mockFetchUser.mockRejectedValue(new Error('429'))
    const { remove, profile } = setup()

    await act(() => remove(deleted.id))

    expect(mockFetchUser).toHaveBeenCalledTimes(1)
    expect(profile()).toEqual({ user: { userId: 'user' }, accounts: [survivor] })
})

it('keeps the account and reports the failure when the delete fails', async () => {
    mockApiFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'no' }) })
    const { remove, profile } = setup()

    await expect(remove(BRIDGE_ACCOUNT.id)).rejects.toBeDefined()

    expect(mockFetchUser).not.toHaveBeenCalled()
    expect(profile()).toMatchObject({ accounts: [BRIDGE_ACCOUNT, MANTECA_ACCOUNT] })
})
