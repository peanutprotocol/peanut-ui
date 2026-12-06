import { validateInviteCode } from '@/app/actions/invites'
import { customDecoder, decodeApiResponse, openApiDecoder } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { toInviteCode } from '@/utils/general.utils'
import { EInviteType, type PointsInvitesResponse } from './services.types'
import { badgeCampaignClaimsFromPayload, type BadgeCampaignClaim } from './badge-campaigns'
import { parseLegacyInviteAcquisition, type LegacyInviteAcquisition } from './invite-acquisition'
import { isTypedCampaignOnlyInviteResponse, resolveInviteResolutionFlags } from './invite-response'

type AcceptInviteResolution = {
    attributionResolved: boolean
    onboardingResolved: boolean
    claims: BadgeCampaignClaim[]
    legacyAcquisition?: LegacyInviteAcquisition
}

export type AcceptInviteResult =
    | ({ success: true } & AcceptInviteResolution)
    | ({ success: false; retryable: boolean; status?: number } & AcceptInviteResolution)

function failedAcceptInvite(retryable: boolean, status?: number): AcceptInviteResult {
    return {
        success: false,
        retryable,
        ...(status === undefined ? {} : { status }),
        attributionResolved: false,
        onboardingResolved: false,
        claims: [],
    }
}

function isRetryableInviteStatus(status: number): boolean {
    return status >= 500 || status === 408 || status === 425 || status === 429
}

const acceptInviteBodyDecoder = customDecoder<Record<string, unknown>>('POST /invites/accept', (body) =>
    body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
)
const getPointsInvitesDecoder = openApiDecoder('GET /points/invites')

export type ValidateInviteResult = {
    success: boolean
    /** The API answered that no such invite or user exists (not a failed request). */
    notFound?: boolean
    attributionResolved: boolean
    onboardingResolved: boolean
    username: string
    legacyAcquisition?: LegacyInviteAcquisition
    /** The api's answer for the friend's offer line; the api owns the market list. */
    referralOfferEligible: boolean
}

export const invitesApi = {
    acceptInvite: async (inviteCode: string, type: EInviteType, campaignTag?: string): Promise<AcceptInviteResult> => {
        let response: Response
        try {
            response = await serverFetch('/invites/accept', {
                method: 'POST',
                // Normalize here so hand-typed input (`@alice `, ` Alice`) works no
                // matter which screen collected it. Legacy ALICEINVITESYOU610 codes
                // pass through unchanged in meaning — the BE uppercases before parsing.
                // Inviter attribution and campaign acquisition remain separate
                // fields. Published send links still carry one opaque campaign
                // tag through this compatibility call.
                body: JSON.stringify({ inviteCode: toInviteCode(inviteCode), type, campaignTag }),
            })
        } catch {
            return failedAcceptInvite(true)
        }

        const decoded = await decodeApiResponse(response, acceptInviteBodyDecoder, {
            route: '/invites/accept',
            method: 'POST',
            fallbackMessage: 'Failed to accept invite',
        })
        if (!decoded.ok && decoded.kind !== 'http') {
            return failedAcceptInvite(isRetryableInviteStatus(response.status), response.status)
        }
        const body: unknown = decoded.ok ? decoded.data : decoded.body
        const typedCampaignOnly =
            response.status === 409 &&
            isTypedCampaignOnlyInviteResponse(body) &&
            !!body &&
            typeof body === 'object' &&
            Array.isArray((body as { claims?: unknown }).claims)
        if (!response.ok && !typedCampaignOnly) {
            // Transport failures, server failures, and explicitly transient
            // throttling/timeouts retain the referral. Invalid/forbidden codes
            // are terminal so they cannot become a future referral later.
            return failedAcceptInvite(isRetryableInviteStatus(response.status), response.status)
        }
        const legacyAcquisition = parseLegacyInviteAcquisition(
            body && typeof body === 'object' ? (body as { legacyAcquisition?: unknown }).legacyAcquisition : undefined
        )
        const resolution = resolveInviteResolutionFlags(body, response.ok)
        return {
            success: true,
            ...resolution,
            claims: legacyAcquisition ? badgeCampaignClaimsFromPayload(body, [legacyAcquisition.campaignTag]) : [],
            ...(legacyAcquisition ? { legacyAcquisition } : {}),
        }
    },

    getInvites: async (): Promise<PointsInvitesResponse> => {
        try {
            // Cash status already supplies pending rewards on the rewards page;
            // ask the API not to repeat that aggregate in this list request.
            // Contract and query-schema support land in peanut-api-ts#1623.
            const response = await serverFetch('/points/invites?includePending=false', {
                method: 'GET',
            })
            if (!response.ok) {
                throw new Error('Failed to fetch invites')
            }
            const decoded = await decodeApiResponse(response, getPointsInvitesDecoder, {
                route: '/points/invites',
                method: 'GET',
                fallbackMessage: 'Failed to fetch invites',
            })
            if (!decoded.ok) {
                throw new Error('Failed to fetch invites')
            }
            return decoded.data
        } catch (e) {
            console.log(e)
            throw new Error('Failed to fetch invites')
        }
    },

    validateInviteCode: async (inviteCode: string, country?: string): Promise<ValidateInviteResult> => {
        try {
            const res = await validateInviteCode(toInviteCode(inviteCode), country)
            return {
                success: res.data?.success || false,
                ...(res.status === 400 || res.status === 404 ? { notFound: true } : {}),
                attributionResolved: res.data?.attributionResolved === true,
                onboardingResolved: res.data?.onboardingResolved === true,
                username: res.data?.username || '',
                legacyAcquisition: res.data?.legacyAcquisition,
                referralOfferEligible: res.data?.referralOfferEligible === true,
            }
        } catch (e) {
            console.error('Error validating invite code:', e)
            return {
                success: false,
                attributionResolved: false,
                onboardingResolved: false,
                username: '',
                referralOfferEligible: false,
            }
        }
    },
}
