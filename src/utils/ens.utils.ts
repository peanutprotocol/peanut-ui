import { JustaName } from '@justaname.id/sdk'
import { rpcUrls } from '@/constants/general.consts'
import { mainnet } from 'viem/chains'

/** The SDK takes one RPC URL, so a failed lookup asks the next public RPC. */
async function getPrimaryName(address: string, siteUrl: string, ensDomain: string) {
    let lastError: unknown
    for (const providerUrl of rpcUrls[mainnet.id]) {
        try {
            const justAName = JustaName.init({
                networks: [{ chainId: mainnet.id, providerUrl }],
                ensDomains: [
                    {
                        chainId: mainnet.id,
                        ensDomain,
                        apiKey: process.env.JUSTANAME_API_KEY || '', // i dont even have an API key but it works haha @facu
                    },
                ],
                config: { domain: 'peanut.me', origin: siteUrl },
            })
            return await justAName.subnames.getPrimaryNameByAddress({ address })
        } catch (error) {
            lastError = error
        }
    }
    throw lastError
}

/**
 * Resolves an Ethereum address to its username using JustaName ENS resolution
 * @param address - The Ethereum address to resolve
 * @param siteUrl - The site URL for origin configuration
 * @returns The username (without domain) or null if resolution fails
 */
export async function resolveAddressToUsername(address: string, siteUrl: string): Promise<string | null> {
    try {
        const ensDomain = process.env.NEXT_PUBLIC_JUSTANAME_ENS_DOMAIN

        if (!ensDomain || ensDomain.trim() === '') {
            console.error('ENS resolution: NEXT_PUBLIC_JUSTANAME_ENS_DOMAIN environment variable is not set')
            return null
        }

        const ensName = await getPrimaryName(address, siteUrl, ensDomain)

        if (ensName?.name) {
            // Strip domain to get username
            const username = ensName.name.endsWith(ensDomain)
                ? ensName.name.slice(0, -ensDomain.length).replace(/\.$/, '')
                : ensName.name.replace(/\.$/, '')
            return username
        }

        return null
    } catch (error) {
        console.error('ENS resolution error:', error)
        return null
    }
}
