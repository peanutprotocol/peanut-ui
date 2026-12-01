'use client'

import { getAuthToken, authReady } from '@/utils/auth-token'
import { isCapacitor } from '@/utils/capacitor'
import { useQuery } from '@tanstack/react-query'
import type { UserLimitsResponse } from '@/interfaces/interfaces'
import { LIMITS } from '@/constants/query.consts'
import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { isDemoMode } from '@/utils/demo'
import { parseUserLimits } from '@/services/user-limits'
import * as Sentry from '@/utils/sentry-lazy'

const userLimitsDecoder = customDecoder<UserLimitsResponse>('GET /users/limits', parseUserLimits)

interface UseLimitsOptions {
    enabled?: boolean
}

/**
 * hook to fetch user's fiat transaction limits
 * returns limits from bridge (na/europe/mx), manteca (latam) and avenia (BRL) providers
 * returns null values if user hasn't completed respective kyc
 */
export function useLimits(options: UseLimitsOptions = {}) {
    const { enabled = true } = options

    const fetchLimits = async (): Promise<UserLimitsResponse> => {
        // Web-only short-circuit: skip the request when logged out. On native
        // the token may still be hydrating at cold start, and in demo the
        // request routes to the demo interceptor — both just fetch.
        await authReady()
        const token = getAuthToken()
        if (!isCapacitor() && !token && !isDemoMode()) {
            return { manteca: null, bridge: null, avenia: null, unavailable: [] }
        }

        const response = await serverFetch('/users/limits', { method: 'GET' })

        // 400 means user has no kyc - return empty limits
        if (response.status === 400) {
            return { manteca: null, bridge: null, avenia: null, unavailable: [] }
        }

        if (!response.ok) {
            throw new Error(`Failed to fetch limits: ${response.statusText}`)
        }

        // a failed read checks no limit here (the API still refuses over one); the limits pages show their error
        const decoded = await decodeApiResponse(response, userLimitsDecoder, {
            route: '/users/limits',
            method: 'GET',
            fallbackMessage: 'The limits have the wrong shape.',
        })
        if (!decoded.ok) {
            Sentry.captureMessage('User limits have the wrong shape', {
                level: 'warning',
                extra: { route: '/users/limits', method: 'GET' },
            })
            throw new Error('The limits have the wrong shape.')
        }
        return decoded.data
    }

    const { data, isLoading, error, refetch, isRefetching } = useQuery({
        queryKey: [LIMITS],
        queryFn: fetchLimits,
        enabled,
        staleTime: 5 * 60 * 1000, // 5 minutes - limits don't change often
        gcTime: 10 * 60 * 1000,
        refetchOnMount: true,
        refetchOnWindowFocus: true,
    })

    return {
        limits: data ?? null,
        bridgeLimits: data?.bridge ?? null,
        mantecaLimits: data?.manteca ?? null,
        aveniaLimits: data?.avenia ?? null,
        isLoading,
        error,
        refetch,
        isRefetching,
        // convenience flags
        hasBridgeLimits: !!data?.bridge,
        hasMantecaLimits: !!data?.manteca && data.manteca.length > 0,
    }
}
