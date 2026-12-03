import { unstable_cache } from '@/utils/no-cache'
import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { normalizeEnsName } from '@/lib/validation/ens'

const ensAddressDecoder = customDecoder<{ address: string }>('GET /ens/:ensName', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    if (typeof record.address !== 'string') return null
    return { address: record.address }
})

export const resolveEns = unstable_cache(
    async (ensName: string, chainId?: string): Promise<string | undefined> => {
        // Central gate before the name becomes a URL path segment, so a call
        // site that skips validation cannot put free text on the wire. The
        // guard returns the form to send, so the two cannot drift apart.
        // Undefined is what callers already handle for an unresolved name.
        const name = normalizeEnsName(ensName)
        if (!name) return undefined

        // ENSIP-11: names can hold a distinct address per chain — resolve for
        // the destination chain, not just mainnet. Backend falls back to the
        // ETH (coinType 60) record when no chain-specific record exists.
        const numericChainId = chainId ? Number(chainId) : undefined
        const query = numericChainId && Number.isInteger(numericChainId) ? `?chainId=${numericChainId}` : ''
        const response = await serverFetch(`/ens/${encodeURIComponent(name)}${query}`, {
            method: 'GET',
        })
        if (response.status === 404) return undefined

        const decoded = await decodeApiResponse(response, ensAddressDecoder, {
            route: '/ens/:ensName',
            method: 'GET',
            fallbackMessage: 'Failed to resolve ENS name',
        })
        if (!decoded.ok) throw new Error(decoded.error)

        return decoded.data.address
    },
    ['resolveEns'],
    {
        revalidate: 5 * 60, // 5 minutes
    }
)
