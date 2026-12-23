import { PEANUT_API_URL, rpcUrls } from '@/constants/general.consts'
import { authReady, getAuthHeaders } from '@/utils/auth-token'
import { BUNDLER_URL, PAYMASTER_URL, PEANUT_WALLET_CHAIN } from '@/constants/zerodev.consts'
import type { PublicClient, Chain, Transport } from 'viem'
import { createPublicClient, http, fallback } from 'viem'
import { arbitrum, arbitrumSepolia, base, bsc, linea, mainnet, optimism, polygon } from 'viem/chains'
import { getChain } from '@/utils/chain-registry'

// Type-only: emits no code, so viem's chain registry stays out of the bundle.
type ViemChains = typeof import('viem/chains')
export type ChainId = ViemChains[keyof ViemChains]['id']

const RANK_INTERVAL_MS = 5 * 60_000

/** Resolves at once in a visible tab and on the server, else when the tab becomes visible. */
const tabVisible = (): Promise<void> =>
    new Promise((resolve) => {
        if (typeof document === 'undefined' || !document.hidden) return resolve()
        const onChange = () => {
            if (document.hidden) return
            document.removeEventListener('visibilitychange', onChange)
            resolve()
        }
        document.addEventListener('visibilitychange', onChange)
    })

/**
 * viem's ranking loop runs for the life of the page and has no stop. In a hidden
 * tab the probe waits, and the loop with it, so the tab sends nothing. It must not
 * report a success instead: ten of those would replace every real sample and put a
 * dead RPC back in front.
 */
export const probeWhenVisible = async ({ transport }: { transport: ReturnType<Transport> }): Promise<unknown> => {
    await tabVisible()
    return transport.request({ method: 'net_listening' })
}

/** The chains our API answers (peanut-api-ts, src/rpc-proxy/policy.ts). */
const API_RPC_CHAINS: ReadonlySet<number> = new Set([
    mainnet.id,
    optimism.id,
    bsc.id,
    polygon.id,
    base.id,
    arbitrum.id,
    arbitrumSepolia.id,
])

/** POST /rpc/:chainId on our API. It answers 503 while it is switched off there. */
const apiRpc = (chainId: number): Transport =>
    http(`${PEANUT_API_URL}/rpc/${chainId}`, {
        onFetchRequest: async (_request, init) => {
            // native reads the session from storage after a cold start
            await authReady()
            return { ...init, headers: { ...(init.headers as Record<string, string>), ...getAuthHeaders() } }
        },
    })

/**
 * Asks `last` only when every ranked RPC failed. It stays out of the ranking, or
 * its low latency would put it first. Both are built once: viem's `fallback`
 * builds its transports again for every request, and a ranked one starts a probe
 * loop each time that never ends.
 */
export const withLastRpc =
    (ranked: Transport, last: Transport): Transport =>
    (params) => {
        const once = { ...params, retryCount: 0 }
        const [rankedRpc, lastRpc] = [ranked(once), last(once)]
        return fallback([() => rankedRpc, () => lastRpc])(params)
    }

/**
 * Returns viem transport with fallback
 *
 * @see https://viem.sh/docs/clients/transports/fallback#fallback-transport
 */
export function getTransportWithFallback(chainId: ChainId): Transport {
    const providerUrls = rpcUrls?.[chainId]
    if (!providerUrls || !Array.isArray(providerUrls) || providerUrls.length === 0) {
        // viem uses the chain's default RPC
        return http()
    }
    const hasLastRpc = API_RPC_CHAINS.has(chainId)
    const ranked = fallback(
        providerUrls.map((u) => http(u)),
        // viem measures latency and stability, and asks the best RPC first
        {
            rank: { interval: RANK_INTERVAL_MS, ping: probeWhenVisible },
            // one round of the public RPCs, then ours; `withLastRpc` retries the whole
            ...(hasLastRpc ? { retryCount: 0 } : {}),
        }
    )
    return hasLastRpc ? withLastRpc(ranked, apiRpc(chainId)) : ranked
}

const ZERODEV_V3_URL = process.env.NEXT_PUBLIC_ZERO_DEV_RECOVERY_BUNDLER_URL
const zerodevV3Url = (chainId: number | string) => `${ZERODEV_V3_URL}/chain/${chainId}`

/**
 * This is a mapping of chain ID to the public client and chain details
 * This is for the standard chains supported in the app. Arbitrum is always included
 * as it's the primary wallet chain. Additional chains (mainnet, base, linea) are only
 * included if NEXT_PUBLIC_ZERO_DEV_RECOVERY_BUNDLER_URL is configured.
 * Note: PUBLIC_CLIENTS_BY_CHAIN and peanutPublicClient are now exported from here to avoid circular dependencies
 */
// Primary wallet chain is picked by PEANUT_WALLET_CHAIN (env-overridable in
// zerodev.consts.ts). Sandbox uses arbitrumSepolia, prod uses arbitrum.
export const PUBLIC_CLIENTS_BY_CHAIN: Record<
    string,
    {
        client: PublicClient
        chain: Chain
        bundlerUrl: string
        paymasterUrl: string
    }
> = {
    // Primary wallet chain - always included (configurable via NEXT_PUBLIC_PEANUT_WALLET_CHAIN_ID)
    [PEANUT_WALLET_CHAIN.id]: {
        // PEANUT_WALLET_CHAIN is the arbitrum | arbitrumSepolia union (env-driven).
        // Cast here so the rest of the map literal infers cleanly.
        client: createPublicClient({
            transport: getTransportWithFallback(PEANUT_WALLET_CHAIN.id as ChainId),
            chain: PEANUT_WALLET_CHAIN as Chain,
            pollingInterval: 500,
        }),
        chain: PEANUT_WALLET_CHAIN as Chain,
        bundlerUrl: BUNDLER_URL,
        paymasterUrl: PAYMASTER_URL,
    },
}

// Conditionally add recovery chains if env var is configured
if (ZERODEV_V3_URL) {
    const mainnetUrl = zerodevV3Url(mainnet.id)
    if (mainnetUrl) {
        PUBLIC_CLIENTS_BY_CHAIN[mainnet.id] = {
            client: createPublicClient({
                transport: getTransportWithFallback(mainnet.id),
                chain: mainnet,
                pollingInterval: 12000,
            }),
            chain: mainnet,
            bundlerUrl: mainnetUrl,
            paymasterUrl: mainnetUrl,
        }
    }

    const baseUrl = zerodevV3Url(base.id)
    if (baseUrl) {
        PUBLIC_CLIENTS_BY_CHAIN[base.id] = {
            client: createPublicClient({
                transport: getTransportWithFallback(base.id),
                chain: base,
                pollingInterval: 2000,
            }) as PublicClient,
            chain: base,
            bundlerUrl: baseUrl,
            paymasterUrl: baseUrl,
        }
    }

    const lineaUrl = zerodevV3Url(linea.id)
    if (lineaUrl) {
        PUBLIC_CLIENTS_BY_CHAIN[linea.id] = {
            client: createPublicClient({
                transport: getTransportWithFallback(linea.id),
                chain: linea,
                pollingInterval: 3000,
            }),
            chain: linea,
            bundlerUrl: lineaUrl,
            paymasterUrl: lineaUrl,
        }
    }
}

export const peanutPublicClient = PUBLIC_CLIENTS_BY_CHAIN[PEANUT_WALLET_CHAIN.id].client

/**
 * Clients for the wallet and recovery chains exist at start. Any other chain
 * is looked up in viem's chain registry, which loads on first use.
 */
export async function getPublicClient(chainId: ChainId): Promise<PublicClient> {
    const client: PublicClient | undefined = PUBLIC_CLIENTS_BY_CHAIN[chainId]?.client
    if (client) return client
    const chain = await getChain(chainId)
    if (!chain) throw new Error(`No chain found for chainId ${chainId}`)
    return createPublicClient({
        transport: getTransportWithFallback(chainId),
        chain,
    })
}
