import { decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { apiErrorFromResponse } from './api-error'
import type { SavedAddress } from '@/interfaces/interfaces'

export interface SaveAddressInput {
    address: string
    chainId: string
    nickname: string
}

const LIST_SAVED_ADDRESSES_DECODER = openApiDecoder('GET /users/saved-addresses')
const SAVE_ADDRESS_DECODER = openApiDecoder('POST /users/saved-addresses')
const RENAME_ADDRESS_DECODER = openApiDecoder('PATCH /users/saved-addresses/{id}')

export const savedAddressesApi = {
    list: async (): Promise<SavedAddress[]> => {
        const response = await apiFetch('/users/saved-addresses', { method: 'GET' })
        const body = await decodeApiResponseOrThrow(response, LIST_SAVED_ADDRESSES_DECODER, {
            route: '/users/saved-addresses',
            method: 'GET',
            fallbackMessage: 'Failed to load saved addresses',
        })
        return body.savedAddresses
    },

    save: async (input: SaveAddressInput): Promise<SavedAddress> => {
        const response = await apiFetch('/users/saved-addresses', { method: 'POST', body: JSON.stringify(input) })
        const body = await decodeApiResponseOrThrow(response, SAVE_ADDRESS_DECODER, {
            route: '/users/saved-addresses',
            method: 'POST',
            fallbackMessage: 'Failed to save address',
        })
        return body.savedAddress
    },

    rename: async (id: string, nickname: string): Promise<SavedAddress> => {
        const response = await apiFetch(`/users/saved-addresses/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ nickname }),
        })
        const body = await decodeApiResponseOrThrow(response, RENAME_ADDRESS_DECODER, {
            route: '/users/saved-addresses/{id}',
            method: 'PATCH',
            fallbackMessage: 'Failed to rename address',
        })
        return body.savedAddress
    },

    remove: async (id: string): Promise<void> => {
        const response = await apiFetch(`/users/saved-addresses/${id}`, { method: 'DELETE' })
        if (!response.ok) throw await apiErrorFromResponse(response, 'Failed to delete address')
    },
}
