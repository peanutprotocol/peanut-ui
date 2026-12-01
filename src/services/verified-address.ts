import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'

/**
 * The logged-in user's own verified postal address, as `GET
 * /users/me/verified-address` returns it. Country is ISO 3166-1 alpha-2.
 */
export interface VerifiedAddress {
    streetLine1: string
    city: string
    postalCode: string
    subdivisionCode: string | null
    countryCode: string | null
}

function isUsable(body: unknown): body is VerifiedAddress {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false
    const value = body as Record<string, unknown>
    // The three the form needs. A partial address prefills nothing, because
    // half a filled form is worse than an empty one.
    return (
        typeof value.streetLine1 === 'string' &&
        !!value.streetLine1 &&
        typeof value.city === 'string' &&
        !!value.city &&
        typeof value.postalCode === 'string' &&
        !!value.postalCode
    )
}

// Accept either a usable address or an empty object `{}` (used by demo-api to mean
// "nothing to prefill") without emitting false contract errors; non-object bodies
// or invalid JSON still report through api-decode and fall back to null.
const VERIFIED_ADDRESS_DECODER = customDecoder<{ address: VerifiedAddress | null }>(
    'GET /users/me/verified-address',
    (body) => {
        if (!body || typeof body !== 'object' || Array.isArray(body)) return null
        if (!isUsable(body)) {
            return Object.keys(body as Record<string, unknown>).length === 0 ? { address: null } : null
        }
        const { streetLine1, city, postalCode, subdivisionCode, countryCode } = body
        return {
            address: {
                streetLine1,
                city,
                postalCode,
                subdivisionCode: typeof subdivisionCode === 'string' && subdivisionCode ? subdivisionCode : null,
                countryCode: typeof countryCode === 'string' && countryCode ? countryCode.toUpperCase() : null,
            },
        }
    }
)

export const verifiedAddressApi = {
    /**
     * The address, or null when there is nothing to prefill.
     *
     * Null is the answer to every unhappy case the route defines — 204 (no
     * approved identity, no usable address, the provider was slow), 401, 429,
     * and a 404 from a deployment that does not have the route yet. None of
     * them is a failure the user should be told about: the form simply asks,
     * which is what it did before this existed. Only a network fault throws,
     * and the caller treats that the same way.
     */
    get: async (signal?: AbortSignal): Promise<VerifiedAddress | null> => {
        const response = await apiFetch('/users/me/verified-address', { method: 'GET', signal })
        if (response.status === 204 || !response.ok) return null
        const decoded = await decodeApiResponse(response, VERIFIED_ADDRESS_DECODER, {
            route: '/users/me/verified-address',
            method: 'GET',
            fallbackMessage: 'Could not read verified address',
        })
        return decoded.ok ? decoded.data.address : null
    },
}
