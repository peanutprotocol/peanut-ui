import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { parseLegacyInviteAcquisition, type LegacyInviteAcquisition } from '@/services/invite-acquisition'
import { isTypedCampaignOnlyInviteResponse, resolveInviteResolutionFlags } from '@/services/invite-response'

const inviteValidateDecoder = customDecoder<Record<string, unknown>>('POST /invites/validate', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    return body as Record<string, unknown>
})

// country is the friend's own residence answer; without it the api decides the offer by the request's ip
export async function validateInviteCode(
    inviteCode: string,
    country?: string,
    timeoutMs?: number
): Promise<{
    data?: {
        success: boolean
        attributionResolved: boolean
        onboardingResolved: boolean
        username: string
        legacyAcquisition?: LegacyInviteAcquisition
        /** The code belongs to the company account (`SQUIRRELINVITESYOU`, merchant codes), not to a person. */
        isSystemInvite?: boolean
        referralOfferEligible: boolean
    }
    error?: string
    /** HTTP status of a rejected lookup; absent when the request itself failed. */
    status?: number
}> {
    try {
        const response = await serverFetch('/invites/validate', {
            method: 'POST',
            includeAuth: false,
            ...(timeoutMs === undefined ? {} : { timeoutMs }),
            body: JSON.stringify({ inviteCode, ...(country ? { country } : {}) }),
        })

        const decoded = await decodeApiResponse(response, inviteValidateDecoder, {
            route: '/invites/validate',
            method: 'POST',
            fallbackMessage: 'Failed to validate invite code.',
        })

        let data: unknown
        if (!decoded.ok) {
            if (decoded.kind === 'http') {
                const typedCampaignOnly = decoded.status === 409 && isTypedCampaignOnlyInviteResponse(decoded.body)
                if (!typedCampaignOnly) {
                    const error =
                        decoded.body &&
                        typeof decoded.body === 'object' &&
                        typeof (decoded.body as { error?: unknown }).error === 'string'
                            ? (decoded.body as { error: string }).error
                            : 'Failed to validate invite code.'
                    return { error, status: decoded.status }
                }
                data = decoded.body
            } else {
                return { error: decoded.error }
            }
        } else {
            data = decoded.data
        }

        const body = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
        const username = typeof body.username === 'string' ? body.username : ''
        const resolution = resolveInviteResolutionFlags(data, username.trim().length > 0)
        const legacyAcquisition = parseLegacyInviteAcquisition(body.legacyAcquisition)
        const isSystemInvite = body.attributionKind === 'SYSTEM'

        return {
            data: {
                success: true,
                ...resolution,
                username,
                legacyAcquisition,
                ...(isSystemInvite ? { isSystemInvite } : {}),
                // the api answers for the visitor's market only; the reward sweep never pays on a company code
                referralOfferEligible: body.referralOfferEligible === true && !isSystemInvite,
            },
        }
    } catch (error) {
        console.error('Error calling validate invite code API:', error)
        if (error instanceof Error) {
            return { error: error.message }
        }
        return { error: 'An unexpected error occurred.' }
    }
}
