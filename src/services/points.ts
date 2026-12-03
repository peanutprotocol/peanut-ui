import { type CalculatePointsRequest, PointsAction, type TierInfo } from './services.types'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const invitesGraphDataDecoder = customDecoder<NonNullable<InvitesGraphResponse['data']>>('InvitesGraphData', (body) => {
    if (!isRecord(body)) return null
    if (!Array.isArray(body.nodes) || !Array.isArray(body.edges) || !Array.isArray(body.p2pEdges)) return null
    if (!isRecord(body.stats)) return null
    const stats = body.stats
    if (
        !isFiniteNumber(stats.totalNodes) ||
        !isFiniteNumber(stats.totalEdges) ||
        !isFiniteNumber(stats.totalP2PEdges) ||
        !isFiniteNumber(stats.usersWithAccess) ||
        !isFiniteNumber(stats.orphans)
    ) {
        return null
    }
    if (
        !body.nodes.every((n) => isRecord(n) && typeof n.id === 'string' && typeof n.hasAppAccess === 'boolean') ||
        !body.edges.every(
            (e) =>
                isRecord(e) && typeof e.id === 'string' && typeof e.source === 'string' && typeof e.target === 'string'
        ) ||
        !body.p2pEdges.every(
            (e) =>
                isRecord(e) &&
                typeof e.source === 'string' &&
                typeof e.target === 'string' &&
                typeof e.bidirectional === 'boolean'
        )
    ) {
        return null
    }
    return body as unknown as NonNullable<InvitesGraphResponse['data']>
})

const isNullableFiniteNumber = (v: unknown): v is number | null => v === null || isFiniteNumber(v)

const tierInfoDecoder = customDecoder<TierInfo>('TierInfo', (body) =>
    isRecord(body) &&
    typeof body.userId === 'string' &&
    isFiniteNumber(body.directPoints) &&
    isFiniteNumber(body.transitivePoints) &&
    isFiniteNumber(body.totalPoints) &&
    isFiniteNumber(body.currentTier) &&
    isNullableFiniteNumber(body.nextTierThreshold) &&
    isNullableFiniteNumber(body.pointsToNextTier)
        ? (body as unknown as TierInfo)
        : null
)

const calculatePointsDecoder = customDecoder<{ estimatedPoints: number }>('CalculatePoints', (body) =>
    isRecord(body) && isFiniteNumber(body.estimatedPoints) ? { estimatedPoints: body.estimatedPoints } : null
)

type CashStatusData = {
    hasCashbackLeft: boolean
    lifetimeEarned: number
    lifetimeBreakdown: {
        cashback: number
        inviterRewards: number
        withdrawPerks: number
        depositPerks: number
        other: number
    }
    /** rewards v2 fields — present once backend ships */
    rewards?: {
        pendingUsd: number
        lifetimeEarnedUsd: number
    }
}

const cashStatusDecoder = customDecoder<CashStatusData>('CashStatus', (body) => {
    if (!isRecord(body)) return null
    if (typeof body.hasCashbackLeft !== 'boolean' || !isFiniteNumber(body.lifetimeEarned)) return null
    if (!isRecord(body.lifetimeBreakdown)) return null
    const lb = body.lifetimeBreakdown
    if (
        !isFiniteNumber(lb.cashback) ||
        !isFiniteNumber(lb.inviterRewards) ||
        !isFiniteNumber(lb.withdrawPerks) ||
        !isFiniteNumber(lb.depositPerks) ||
        !isFiniteNumber(lb.other)
    ) {
        return null
    }
    return body as unknown as CashStatusData
})

const externalNodesDataDecoder = customDecoder<NonNullable<ExternalNodesResponse['data']>>(
    'ExternalNodesData',
    (body) => {
        if (!isRecord(body) || !Array.isArray(body.nodes) || !isRecord(body.stats)) return null
        if (!isFiniteNumber(body.stats.total) || !isRecord(body.stats.byType)) return null
        if (
            !body.nodes.every(
                (n) =>
                    isRecord(n) &&
                    typeof n.id === 'string' &&
                    typeof n.type === 'string' &&
                    typeof n.label === 'string' &&
                    isRecord(n.userTxData)
            )
        ) {
            return null
        }
        return body as unknown as NonNullable<ExternalNodesResponse['data']>
    }
)

// Once per session: repeated previews would otherwise flood the console (and
// Sentry via captureConsole) with the same failure.
let calculatePointsFailureLogged = false
const logCalculatePointsFailureOnce = (detail: unknown) => {
    if (calculatePointsFailureLogged) return
    calculatePointsFailureLogged = true
    console.error('calculatePoints: preview failed, degrading to no points estimate', detail)
}

/** Qualitative labels for anonymized data */
export type FrequencyLabel = 'rare' | 'occasional' | 'regular' | 'frequent'
export type VolumeLabel = 'small' | 'medium' | 'large' | 'whale'
export type SizeLabel = 'tiny' | 'small' | 'medium' | 'large' | 'huge'

/** P2P edge - can be full (with counts) or anonymized (with labels) */
export type P2PEdge = {
    source: string
    target: string
    type: 'SEND_LINK' | 'REQUEST_PAYMENT' | 'DIRECT_TRANSFER'
    bidirectional: boolean
    // Full mode (exact values) - optional in anonymized mode
    count?: number
    totalUsd?: number
    // Anonymized mode (qualitative labels) - optional in full mode
    frequency?: FrequencyLabel
    volume?: VolumeLabel
}

type InvitesGraphResponse = {
    success: boolean
    data: {
        nodes: Array<{
            id: string
            username: string
            hasAppAccess: boolean
            // Full mode fields - optional in payment mode
            directPoints?: number
            transitivePoints?: number
            totalPoints?: number
            createdAt?: string
            lastActiveAt?: string | null
            // Payment mode fields - optional in full mode
            size?: SizeLabel
            kycRegions: string[] | null
        }>
        edges: Array<{
            id: string
            source: string
            target: string
            type: 'DIRECT' | 'PAYMENT_LINK'
            createdAt: string
        }>
        p2pEdges: P2PEdge[]
        stats: {
            totalNodes: number
            totalEdges: number
            totalP2PEdges: number
            usersWithAccess: number
            orphans: number
        }
    } | null
    error?: string
}

/** External node types for payment destinations outside our user base */
export type ExternalNodeType = 'WALLET' | 'BANK' | 'MERCHANT'

/** Direction of payment flow for external nodes */
export type ExternalDirection = 'INCOMING' | 'OUTGOING'

/** Per-user transaction data with direction
 * Supports both full mode (with exact values) and anonymized mode (with labels)
 */
export type UserTxDataEntry = {
    direction: ExternalDirection
    // Full mode (exact values) - optional in anonymized mode
    txCount?: number
    totalUsd?: number
    // Anonymized mode (qualitative labels) - optional in full mode
    frequency?: FrequencyLabel
    volume?: VolumeLabel
}

/** External payment destination node
 * Supports both full mode and anonymized mode with optional fields
 */
export type ExternalNode = {
    id: string
    type: ExternalNodeType
    label: string
    userTxData: Record<string, UserTxDataEntry>
    // Full mode fields - optional in anonymized mode
    uniqueUsers?: number
    userIds?: string[]
    txCount?: number
    totalUsd?: number
    lastTxDate?: string
    // Anonymized mode fields - optional in full mode
    size?: SizeLabel
    frequency?: FrequencyLabel
    volume?: VolumeLabel
}

type ExternalNodesResponse = {
    success: boolean
    data: {
        nodes: ExternalNode[]
        stats: {
            total: number
            byType: {
                WALLET: number
                BANK: number
                MERCHANT: number
            }
            totalTxCount?: number
            totalVolumeUsd?: number
        }
    } | null
    error?: string
}

async function fetchInvitesGraph(
    endpoint: string,
    extraHeaders?: Record<string, string>,
    handleStatusError?: (status: number) => string | null
): Promise<InvitesGraphResponse> {
    try {
        const response = await serverFetch(endpoint, {
            method: 'GET',
            headers: extraHeaders,
            timeoutMs: 30_000, // large graph data can be slow
        })

        if (!response.ok) {
            console.error('getInvitesGraph: API request failed', response.status, response.statusText)

            // Handle custom status errors if provided
            const customError = handleStatusError?.(response.status)
            if (customError) {
                return { success: false, data: null, error: customError }
            }

            return { success: false, data: null, error: 'Failed to load invite graph. Please try again.' }
        }

        const decoded = await decodeApiResponse(response, invitesGraphDataDecoder, {
            route: endpoint.split('?')[0] || '/invites/graph',
            method: 'GET',
            fallbackMessage: 'Failed to load invite graph. Please try again.',
        })
        if (!decoded.ok) {
            return { success: false, data: null, error: 'Unexpected error loading graph.' }
        }
        return { success: true, data: decoded.data }
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
            console.error('getInvitesGraph: Request timeout after 30s')
            return { success: false, data: null, error: 'Request timeout. The graph is too large.' }
        } else {
            console.error('getInvitesGraph: Unexpected error', error)
            return { success: false, data: null, error: 'Unexpected error loading graph.' }
        }
    }
}

export const pointsApi = {
    getTierInfo: async (): Promise<{ success: boolean; data: TierInfo | null }> => {
        try {
            const response = await serverFetch('/points', {
                method: 'GET',
            })
            if (!response.ok) {
                console.error('getTierInfo: API request failed', response.status, response.statusText)
                return { success: false, data: null }
            }

            const decoded = await decodeApiResponse(response, tierInfoDecoder, {
                route: '/points',
                method: 'GET',
                fallbackMessage: 'Failed to load tier info',
            })
            if (!decoded.ok) {
                console.error('getTierInfo: Invalid response shape', decoded)
                return { success: false, data: null }
            }
            return { success: true, data: decoded.data }
        } catch (error) {
            console.error('getTierInfo: Unexpected error', error)
            return { success: false, data: null }
        }
    },

    calculatePoints: async ({
        actionType,
        usdAmount,
        otherUserId,
    }: CalculatePointsRequest): Promise<{ estimatedPoints: number } | null> => {
        // Preview-only endpoint: a failure resolves to null so points UI degrades
        // silently and can never block a payment flow.
        try {
            const body: { actionType: PointsAction; usdAmount: number; otherUserId?: string } = {
                actionType,
                usdAmount,
            }

            if (otherUserId) {
                body.otherUserId = otherUserId
            }

            const response = await serverFetch('/points/calculate', {
                method: 'POST',
                body: JSON.stringify(body),
            })

            if (!response.ok) {
                logCalculatePointsFailureOnce(`API request failed: ${response.status} for action ${actionType}`)
                return null
            }

            const decoded = await decodeApiResponse(response, calculatePointsDecoder, {
                route: '/points/calculate',
                method: 'POST',
                fallbackMessage: 'Failed to calculate points',
            })
            if (!decoded.ok) {
                logCalculatePointsFailureOnce(`Invalid points preview response for action ${actionType}`)
                return null
            }

            return { estimatedPoints: decoded.data.estimatedPoints }
        } catch (error) {
            logCalculatePointsFailureOnce(error)
            return null
        }
    },

    getInvitesGraph: async (
        apiKey: string,
        options?: { mode?: 'full' | 'payment'; topNodes?: number; includeNewDays?: number }
    ): Promise<InvitesGraphResponse> => {
        const isPaymentMode = options?.mode === 'payment'
        const params = new URLSearchParams()
        if (isPaymentMode) {
            params.set('mode', 'payment')
        }
        if (options?.topNodes && options.topNodes > 0) {
            params.set('topNodes', options.topNodes.toString())
        }
        if (options?.includeNewDays && options.includeNewDays > 0) {
            params.set('includeNewDays', options.includeNewDays.toString())
        }
        const endpoint = `/invites/graph${params.toString() ? `?${params}` : ''}`
        // Full mode: JWT + the backend's team whitelist (its api-key check is a no-op).
        // Payment mode still needs the server's password, which no client passes any more.
        const headers: Record<string, string> = isPaymentMode ? {} : { 'api-key': apiKey }
        return fetchInvitesGraph(endpoint, headers, (status) => {
            if (status === 403) {
                return 'Access denied. Only authorized users can access this tool.'
            } else if (status === 401) {
                return isPaymentMode ? 'Invalid or missing password.' : 'Invalid API key or authentication token.'
            }
            return null
        })
    },

    getUserInvitesGraph: async (): Promise<InvitesGraphResponse> => {
        return fetchInvitesGraph('/invites/user-graph')
    },

    getCashStatus: async (): Promise<{
        success: boolean
        data: {
            hasCashbackLeft: boolean
            lifetimeEarned: number
            lifetimeBreakdown: {
                cashback: number
                inviterRewards: number
                withdrawPerks: number
                depositPerks: number
                other: number
            }
            /** rewards v2 fields — present once backend ships */
            rewards?: {
                pendingUsd: number
                lifetimeEarnedUsd: number
            }
        } | null
    }> => {
        try {
            const response = await serverFetch('/points/cash-status', {
                method: 'GET',
            })
            if (!response.ok) {
                console.error('getCashStatus: API request failed', response.status, response.statusText)
                return { success: false, data: null }
            }

            const decoded = await decodeApiResponse(response, cashStatusDecoder, {
                route: '/points/cash-status',
                method: 'GET',
                fallbackMessage: 'Failed to load cash status',
            })
            if (!decoded.ok) {
                console.error('getCashStatus: Invalid response shape', decoded)
                return { success: false, data: null }
            }
            return { success: true, data: decoded.data }
        } catch (error) {
            console.error('getCashStatus: Unexpected error', error)
            return { success: false, data: null }
        }
    },

    getExternalNodes: async (
        apiKey: string,
        options?: {
            mode?: 'full' | 'payment'
            minConnections?: number
            types?: ExternalNodeType[]
            limit?: number
            topNodes?: number
        }
    ): Promise<ExternalNodesResponse> => {
        try {
            const isPaymentMode = options?.mode === 'payment'

            // Build query params
            const params = new URLSearchParams()
            if (options?.mode) {
                params.set('mode', options.mode)
            }
            if (options?.minConnections) {
                params.set('minConnections', options.minConnections.toString())
            }
            if (options?.types?.length) {
                params.set('types', options.types.join(','))
            }
            if (options?.limit) {
                params.set('limit', options.limit.toString())
            }
            if (options?.topNodes && options.topNodes > 0) {
                params.set('topNodes', options.topNodes.toString())
            }

            const path = `/invites/graph/external${params.toString() ? `?${params}` : ''}`

            // Build custom headers:
            // - Payment mode: no API key required (uses password auth)
            // - Full mode: API key required
            const headers: Record<string, string> = {}
            if (!isPaymentMode) {
                headers['api-key'] = apiKey
            }

            const response = await serverFetch(path, {
                method: 'GET',
                headers,
            })

            if (!response.ok) {
                if (response.status === 403) {
                    return { success: false, data: null, error: 'Access denied.' }
                }
                return { success: false, data: null, error: 'Failed to load external nodes.' }
            }

            const decoded = await decodeApiResponse(response, externalNodesDataDecoder, {
                route: '/invites/graph/external',
                method: 'GET',
                fallbackMessage: 'Failed to load external nodes.',
            })
            if (!decoded.ok) {
                return { success: false, data: null, error: 'Unexpected error loading external nodes.' }
            }
            return { success: true, data: decoded.data }
        } catch (error) {
            console.error('getExternalNodes: Unexpected error', error)
            return { success: false, data: null, error: 'Unexpected error loading external nodes.' }
        }
    },
}
