import { decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { apiErrorFromResponse } from './api-error'
import type { Account } from '@/interfaces/interfaces'

const RENAME_ACCOUNT_DECODER = openApiDecoder('PATCH /users/accounts/{id}')

export const accountsApi = {
    /** Name a saved account, or clear the name with an empty string. */
    rename: async (id: string, label: string): Promise<Account> => {
        const response = await apiFetch(`/users/accounts/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ label }),
        })
        const body = await decodeApiResponseOrThrow(response, RENAME_ACCOUNT_DECODER, {
            route: '/users/accounts/{id}',
            method: 'PATCH',
            fallbackMessage: 'Failed to rename account',
        })
        return body.account as unknown as Account
    },

    /** Hide a saved bank account. Past payments keep it, and adding it again brings it back. */
    remove: async (id: string): Promise<void> => {
        // The API answers a repeated delete the same way, so a lost answer is safe to send again.
        const response = await apiFetch(`/users/accounts/${id}`, { method: 'DELETE', idempotent: true })
        if (!response.ok) throw await apiErrorFromResponse(response, 'Failed to delete bank account')
    },
}
