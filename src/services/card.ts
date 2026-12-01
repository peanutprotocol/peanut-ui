import { authReady, getAuthToken } from '@/utils/auth-token'
import { customDecoder, decodeApiResponseOrThrow } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { isDemoMode } from '@/utils/demo'
import { isCapacitor } from '@/utils/capacitor'

/** Geography is checked again by the backend when the user applies. */
export interface CardInfoResponse {
    isEligible: boolean
    /** Known prohibited residence. Unknown country must still reach verification. */
    geoProhibited?: boolean
    eligibilityReason?: string
}

const CARD_INFO_DECODER = customDecoder<CardInfoResponse>('GET /card', (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const record = value as Record<string, unknown>
    if (typeof record.isEligible !== 'boolean') return null
    if (record.geoProhibited !== undefined && typeof record.geoProhibited !== 'boolean') return null
    if (record.eligibilityReason !== undefined && typeof record.eligibilityReason !== 'string') return null
    return {
        isEligible: record.isEligible,
        ...(record.geoProhibited !== undefined ? { geoProhibited: record.geoProhibited } : {}),
        ...(record.eligibilityReason !== undefined ? { eligibilityReason: record.eligibilityReason } : {}),
    }
})

export class CardAuthenticationRequiredError extends Error {
    constructor() {
        super('Authentication required')
        this.name = 'CardAuthenticationRequiredError'
    }
}

/**
 * Fail fast — loud and local — instead of an opaque 401 from an
 * unauthenticated request. apiFetch itself awaits authReady() and attaches
 * the Bearer token; this only checks one exists. Web-only, same shape as
 * rain.ts: on Capacitor a legacy cookie-jar session holds no JS-readable
 * token (auth rides apiFetch's native transport), so reading the token here
 * would wrongly 401 native — the exact bug the header above documents.
 * Demo mode has no JWT — skip so the request reaches apiFetch's demo
 * interceptor (which serves /card). (The old api-key header was dead
 * weight: PEANUT_API_KEY has no NEXT_PUBLIC_ prefix so it is undefined in
 * the client bundle, and the backend dropped its api-key requirement — see
 * api-fetch.ts.)
 */
async function assertAuthenticated(): Promise<void> {
    if (isDemoMode() || isCapacitor()) return
    await authReady()
    if (!getAuthToken()) throw new CardAuthenticationRequiredError()
}

export const cardApi = {
    /** GET /card — residence eligibility. */
    getInfo: async (): Promise<CardInfoResponse> => {
        await assertAuthenticated()
        const response = await apiFetch('/card', {
            method: 'GET',
            cache: 'no-store',
        })
        return decodeApiResponseOrThrow(response, CARD_INFO_DECODER, {
            route: '/card',
            method: 'GET',
            fallbackMessage: 'Failed to get card info',
        })
    },

    /**
     * POST /card/funding-pending — the user sent a bank transfer from the card's funding step. The API
     * keeps that for 7 days, so the push for the landing deposit opens the card step (TASK-25169). No
     * body: the session names the user.
     */
    markFundingPending: async (): Promise<void> => {
        await assertAuthenticated()
        // the caller reports: a 404 (the API that keeps the marker is not deployed yet; peanut-api-ts#2314
        // ships first) is no error, and the push stays the plain receipt; anything else throws, and
        // CardFundingStep sends that to Sentry
        const response = await apiFetch('/card/funding-pending', { method: 'POST', callerReportsFailures: true })
        if (response.status === 404) return
        if (!response.ok) throw new Error(`Failed to mark card funding pending: ${response.status}`)
    },
}
