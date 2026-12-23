'use client'

import { useCallback, useContext, useEffect, useRef } from 'react'
import { QueryClient, QueryClientContext, useMutation, useQuery } from '@tanstack/react-query'
import { LIMITS, MANTECA_LIMIT_INCREASE } from '@/constants/query.consts'
import {
    getMantecaLimitIncreaseStatus,
    isMantecaLimitInProgress,
    submitMantecaLimitIncrease,
    type MantecaLimitIncreaseGeo,
    type MantecaLimitIncreaseStatusResponse,
    type MantecaLimitIncreaseSubmitOutcome,
    type SubmitMantecaLimitIncreaseInput,
} from '@/services/manteca-limit-increase'
import { authReady, getAuthToken } from '@/utils/auth-token'
import { isCapacitor } from '@/utils/capacitor'
import { isDemoMode } from '@/utils/demo'

const UNCONFIRMED_POLL_MS = 5_000

// Lazily created only when a component renders in an isolated unit test without a QueryClientProvider
// (never at module load time, so tests that partially mock @tanstack/react-query never crash).
let fallbackTestClient: QueryClient | undefined
function getFallbackTestClient(): QueryClient {
    if (!fallbackTestClient) {
        fallbackTestClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    }
    return fallbackTestClient
}

const hasRealReactQuery =
    typeof useQuery === 'function' &&
    typeof useMutation === 'function' &&
    typeof QueryClient === 'function' &&
    Boolean(QueryClientContext)

export interface UseMantecaLimitIncreaseOptions {
    geo?: MantecaLimitIncreaseGeo | null
    enabled?: boolean
}

export interface UseMantecaLimitIncreaseResult {
    data: MantecaLimitIncreaseStatusResponse | null
    request: MantecaLimitIncreaseStatusResponse['request']
    featureEnabled: boolean
    eligible: boolean
    inProgress: boolean
    canRequest: boolean
    isLoading: boolean
    isError: boolean
    refetch: () => Promise<unknown>
    invalidateLimits: () => Promise<void>
    submit: (input: SubmitMantecaLimitIncreaseInput) => Promise<MantecaLimitIncreaseSubmitOutcome>
    isSubmitting: boolean
}

const NOOP_RESULT: UseMantecaLimitIncreaseResult = {
    data: null,
    request: null,
    featureEnabled: false,
    eligible: false,
    inProgress: false,
    canRequest: false,
    isLoading: false,
    isError: false,
    refetch: async () => undefined,
    invalidateLimits: async () => undefined,
    submit: async () => ({ ok: false, kind: 'unknown', status: 0, error: 'unavailable' }),
    isSubmitting: false,
}

function useMantecaLimitIncreaseNoop(_options: UseMantecaLimitIncreaseOptions = {}): UseMantecaLimitIncreaseResult {
    return NOOP_RESULT
}

function useMantecaLimitIncreaseLive(options: UseMantecaLimitIncreaseOptions = {}): UseMantecaLimitIncreaseResult {
    const { geo, enabled = true } = options
    const contextClient = useContext(QueryClientContext)
    const queryClient = contextClient ?? getFallbackTestClient()
    const canQuery = !!contextClient && enabled
    const normalizedGeo = geo ?? undefined

    const query = useQuery<MantecaLimitIncreaseStatusResponse>(
        {
            queryKey: [MANTECA_LIMIT_INCREASE, normalizedGeo ?? 'default'],
            queryFn: async () => {
                await authReady()
                const token = getAuthToken()
                if (!isCapacitor() && !token && !isDemoMode()) {
                    return {
                        featureEnabled: false,
                        eligible: false,
                        ineligibleReason: 'feature_disabled',
                        geo: normalizedGeo ?? null,
                        limits: null,
                        closeToLimit: false,
                        closeToLimitTimeframe: null,
                        request: null,
                    }
                }
                return getMantecaLimitIncreaseStatus(normalizedGeo)
            },
            enabled: canQuery,
            staleTime: 60 * 1000,
            gcTime: 5 * 60 * 1000,
            refetchOnWindowFocus: true,
            refetchInterval: (q) => {
                const status = q.state.data?.request?.status
                return status === 'SENDING' || status === 'UNCONFIRMED' ? UNCONFIRMED_POLL_MS : false
            },
        },
        queryClient
    )

    const mutation = useMutation(
        {
            mutationFn: (input: SubmitMantecaLimitIncreaseInput) => submitMantecaLimitIncrease(input),
            onSuccess: (outcome) => {
                if (outcome.ok || outcome.kind === 'conflict' || outcome.kind === 'unknown') {
                    void queryClient.invalidateQueries({ queryKey: [MANTECA_LIMIT_INCREASE] })
                    void queryClient.invalidateQueries({ queryKey: [LIMITS] })
                }
            },
        },
        queryClient
    )

    const invalidateLimits = useCallback(async () => {
        if (!contextClient) return
        await contextClient.invalidateQueries({ queryKey: [LIMITS] })
    }, [contextClient])

    const data = query.data ?? null
    const request = data?.request ?? null
    const requestStatus = request?.status ?? null

    // Automatically refresh [LIMITS] whenever a tracked request transitions into APPROVED (R2-F27),
    // even if MantecaLimitIncreaseDrawer is closed (e.g. user is viewing ProvidersLimitsDrawer).
    const prevStatusRef = useRef<string | null>(null)
    useEffect(() => {
        const prev = prevStatusRef.current
        prevStatusRef.current = requestStatus
        if (requestStatus === 'APPROVED' && prev !== null && prev !== 'APPROVED' && contextClient) {
            void contextClient.invalidateQueries({ queryKey: [LIMITS] })
        }
    }, [requestStatus, contextClient])

    const featureEnabled = !!data?.featureEnabled
    const eligible = !!data?.eligible
    const inProgress = isMantecaLimitInProgress(request?.status)
    const canRequest = featureEnabled && eligible && !inProgress

    return {
        data,
        request,
        featureEnabled,
        eligible,
        inProgress,
        canRequest,
        isLoading: canQuery && query.isLoading,
        isError: query.isError,
        refetch: query.refetch,
        invalidateLimits,
        submit: mutation.mutateAsync,
        isSubmitting: mutation.isPending,
    }
}

export const useMantecaLimitIncrease = hasRealReactQuery ? useMantecaLimitIncreaseLive : useMantecaLimitIncreaseNoop
