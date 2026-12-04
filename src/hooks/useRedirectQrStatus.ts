import { useQuery } from '@tanstack/react-query'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'

interface RedirectQrStatusData {
    claimed: boolean
    available: boolean
    redirectUrl?: string
    claimedAt?: string | null
}

const redirectQrStatusDecoder = customDecoder<RedirectQrStatusData>('GET /qr/{code}', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    if (typeof record.claimed !== 'boolean' || typeof record.available !== 'boolean') return null
    if (record.redirectUrl !== undefined && typeof record.redirectUrl !== 'string') return null
    if (record.claimedAt !== undefined && record.claimedAt !== null && typeof record.claimedAt !== 'string') return null
    return {
        claimed: record.claimed,
        available: record.available,
        ...(record.redirectUrl !== undefined ? { redirectUrl: record.redirectUrl } : {}),
        ...(record.claimedAt !== undefined ? { claimedAt: record.claimedAt } : {}),
    }
})

async function fetchRedirectQrStatus(code: string): Promise<RedirectQrStatusData> {
    const response = await serverFetch(`/qr/${code}`, {
        method: 'GET',
        redactTelemetry: true,
    })
    if (!response.ok) {
        throw new Error('Failed to fetch redirect QR status')
    }
    const decoded = await decodeApiResponse(response, redirectQrStatusDecoder, {
        route: '/qr/{code}',
        method: 'GET',
        fallbackMessage: 'Failed to fetch redirect QR status',
    })
    if (!decoded.ok) {
        throw new Error('Failed to fetch redirect QR status')
    }
    return decoded.data
}

export function useRedirectQrStatus(code: string | null | undefined) {
    return useQuery({
        queryKey: ['redirect-qr-status', code],
        queryFn: () => fetchRedirectQrStatus(code!),
        enabled: !!code,
        staleTime: 0, // Always fetch fresh data for redirect QR status
        refetchOnMount: true,
    })
}
