import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'
import { buildGraphEndpoint } from './query'
import { P2P_EDGE_TYPES, type ExplorerGraphResponse } from './types'

const REQUEST_TIMEOUT_MS = 30_000

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isNullableString = (v: unknown): v is string | null => v === null || typeof v === 'string'
const isP2PEdgeType = (v: unknown): boolean =>
    typeof v === 'string' && (P2P_EDGE_TYPES as readonly string[]).includes(v)

function isExplorerNode(v: unknown): boolean {
    if (!isRecord(v)) return false
    return (
        typeof v.id === 'string' &&
        isNullableString(v.username) &&
        typeof v.hasAppAccess === 'boolean' &&
        isFiniteNumber(v.directPoints) &&
        isFiniteNumber(v.transitivePoints) &&
        isFiniteNumber(v.totalPoints) &&
        isNullableString(v.createdAt) &&
        isNullableString(v.lastActiveAt) &&
        (v.kycRegions === null || (Array.isArray(v.kycRegions) && v.kycRegions.every((r) => typeof r === 'string')))
    )
}

function isInviteEdge(v: unknown): boolean {
    if (!isRecord(v)) return false
    return (
        typeof v.id === 'string' &&
        typeof v.source === 'string' &&
        typeof v.target === 'string' &&
        (v.type === 'DIRECT' || v.type === 'PAYMENT_LINK') &&
        typeof v.createdAt === 'string'
    )
}

function isP2PEdge(v: unknown): boolean {
    if (!isRecord(v)) return false
    return (
        typeof v.source === 'string' &&
        typeof v.target === 'string' &&
        isP2PEdgeType(v.type) &&
        isFiniteNumber(v.count) &&
        isFiniteNumber(v.totalUsd) &&
        typeof v.bidirectional === 'boolean'
    )
}

function isExplorerStats(v: unknown): boolean {
    if (!isRecord(v)) return false
    return (
        isFiniteNumber(v.totalNodes) &&
        isFiniteNumber(v.totalEdges) &&
        isFiniteNumber(v.totalP2PEdges) &&
        isFiniteNumber(v.usersWithAccess) &&
        isFiniteNumber(v.orphans)
    )
}

const explorerGraphDecoder = customDecoder<ExplorerGraphResponse>('GET /invites/graph', (body) => {
    if (
        !isRecord(body) ||
        !Array.isArray(body.nodes) ||
        !Array.isArray(body.edges) ||
        !Array.isArray(body.p2pEdges) ||
        !isExplorerStats(body.stats) ||
        !body.nodes.every(isExplorerNode) ||
        !body.edges.every(isInviteEdge) ||
        !body.p2pEdges.every(isP2PEdge)
    ) {
        return null
    }
    return body as unknown as ExplorerGraphResponse
})

export class PaymentNetworkApiError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly code?: string
    ) {
        super(message)
        this.name = 'PaymentNetworkApiError'
    }
}

function errorMessage(status: number): string {
    // The endpoint never 401s: an expired or missing session also surfaces as 403.
    if (status === 403) return 'Your signed-in account does not have access to this explorer.'
    return 'The live payment network is unavailable. Try again.'
}

// serverFetch discards caller AbortSignals (it fetches with its own timeout
// controller) and never rethrows AbortError: its internal timeout surfaces as
// ConnectionTimeoutError. So no signal parameter — cancellation is not possible.
export async function fetchPaymentNetwork(topNodes: number): Promise<ExplorerGraphResponse> {
    try {
        const response = await serverFetch(buildGraphEndpoint(topNodes), {
            method: 'GET',
            cache: 'no-store',
            timeoutMs: REQUEST_TIMEOUT_MS,
        })
        if (!response.ok) {
            throw new PaymentNetworkApiError(errorMessage(response.status), response.status)
        }
        const decoded = await decodeApiResponse(response, explorerGraphDecoder, {
            route: 'GET /invites/graph',
            fallbackMessage: errorMessage(503),
        })
        if (!decoded.ok) {
            throw new PaymentNetworkApiError(errorMessage(503), 503, 'NETWORK_ERROR')
        }
        return decoded.data
    } catch (error) {
        if (error instanceof PaymentNetworkApiError) throw error
        if (error instanceof Error && error.name === 'ConnectionTimeoutError') {
            throw new PaymentNetworkApiError('The graph request timed out. Try fewer top users.', 408, 'TIMEOUT')
        }
        throw new PaymentNetworkApiError(errorMessage(503), 503, 'NETWORK_ERROR')
    }
}
