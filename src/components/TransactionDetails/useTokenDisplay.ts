'use client'

import { captureException } from '@sentry/nextjs'
import { useQuery } from '@tanstack/react-query'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { resolveChainRegistryEntry } from '@/constants/chainRegistry.consts'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { isRecord } from '@/utils/is-record'

const coingeckoTokenDecoder = customDecoder<{ symbol: string; icon: string }>('GET coingecko/contract', (body) => {
    if (!isRecord(body) || typeof body.symbol !== 'string') return null
    if (!isRecord(body.image) || typeof body.image.large !== 'string') return null
    return { symbol: body.symbol, icon: body.image.large }
})

interface TokenDisplayData {
    symbol: string
    icon: string | undefined
}

/**
 * Token symbol + icon for the receipt's token-and-network row. Wire data wins;
 * CoinGecko fills a missing icon or symbol. The lookup is optional metadata:
 * a failure never hides a symbol the wire already knows.
 * Tanstack query (not useState/useEffect) per the DS state decision table.
 */
export function useTokenDisplay(transaction: TransactionDetails | null): TokenDisplayData | null {
    const details = transaction?.tokenDisplayDetails
    // history uses chainId "0" for Solana, which only the chain name resolves
    const platformId = (
        resolveChainRegistryEntry(details?.chainId ?? '') ?? resolveChainRegistryEntry(details?.chainName ?? '')
    )?.coingeckoPlatformId
    const needsFetch =
        !!details && !(details.tokenIconUrl && details.tokenSymbol) && !!platformId && !!transaction?.tokenAddress

    const { data } = useQuery({
        queryKey: ['coingecko-token', platformId, transaction?.tokenAddress],
        enabled: needsFetch,
        staleTime: Infinity,
        retry: false,
        queryFn: async (): Promise<{ symbol: string; icon: string } | null> => {
            // network errors come from ad blockers, offline users and 429s without
            // cors headers — not actionable, so they fall back without a report
            const res = await fetch(
                `https://api.coingecko.com/api/v3/coins/${platformId}/contract/${transaction!.tokenAddress}`
            ).catch(() => null)
            // 404 = token not listed, 429 = rate limited; the fallback icon covers both
            if (!res || res.status === 404 || res.status === 429) return null
            try {
                if (!res.ok) throw new Error(`CoinGecko API error: ${res.status} ${res.statusText}`)
                const decoded = await decodeApiResponse(res, coingeckoTokenDecoder, {
                    route: 'GET coingecko/contract',
                    fallbackMessage: 'CoinGecko API returned invalid response',
                })
                if (!decoded.ok) throw new Error(decoded.error)
                return decoded.data
            } catch (error) {
                captureException(error)
                return null
            }
        },
    })

    // || not ??: getTokenLogo returns '' for unknown symbols
    const symbol = details?.tokenSymbol || data?.symbol
    return symbol ? { symbol, icon: details?.tokenIconUrl || data?.icon } : null
}
