import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import type { FeatureReverificationConflict } from '@/app/actions/types/kyc-reverification.types'
import { kycClientHeaders } from '@/utils/kyc-client-headers'
import { featureReverificationConflict } from '@/utils/kyc-reverification'

export interface IncreaseLimitsResponse {
    token: string | null
    applicantId?: string | null
    status: string
    message?: string
}

const increaseLimitsDecoder = customDecoder<IncreaseLimitsResponse>('POST /users/increase-limits', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    if (typeof record.status !== 'string') return null
    if (record.token !== null && typeof record.token !== 'string') return null
    if (record.applicantId !== undefined && record.applicantId !== null && typeof record.applicantId !== 'string') {
        return null
    }
    if (record.message !== undefined && typeof record.message !== 'string') return null
    return {
        token: record.token,
        ...(record.applicantId !== undefined ? { applicantId: record.applicantId } : {}),
        status: record.status,
        ...(record.message !== undefined ? { message: record.message } : {}),
    }
})

export const initiateIncreaseLimits = async (): Promise<{
    data?: IncreaseLimitsResponse
    error?: string
    code?: string
    reverification?: FeatureReverificationConflict
}> => {
    try {
        const response = await serverFetch('/users/increase-limits', {
            method: 'POST',
            headers: kycClientHeaders(),
            body: JSON.stringify({}),
        })

        const decoded = await decodeApiResponse(response, increaseLimitsDecoder, {
            route: '/users/increase-limits',
            method: 'POST',
            fallbackMessage: 'Failed to initiate limit increase',
        })

        if (!decoded.ok) {
            if (decoded.kind === 'http') {
                const reverification = featureReverificationConflict(decoded.status, decoded.body)
                if (reverification) return { reverification }
                const body =
                    decoded.body && typeof decoded.body === 'object' && !Array.isArray(decoded.body)
                        ? (decoded.body as Record<string, unknown>)
                        : null
                return {
                    code: typeof body?.code === 'string' ? body.code : undefined,
                    error:
                        (typeof body?.userMessage === 'string' && body.userMessage) ||
                        (typeof body?.message === 'string' && body.message) ||
                        (typeof body?.error === 'string' && body.error) ||
                        'Failed to initiate limit increase',
                }
            }
            return { error: decoded.error }
        }

        return { data: decoded.data }
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : 'An unexpected error occurred'
        return { error: message }
    }
}
