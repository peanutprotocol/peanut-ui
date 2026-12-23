import { JustaName } from '@justaname.id/sdk'
import { rpcUrls } from '@/constants/general.consts'
import { lookupPrimaryNameOnChain } from '@/utils/ens-onchain.utils'
import { mainnet } from 'viem/chains'

/**
 * JustaName's service answers the name and never asks `providerUrl`. When the
 * service fails, the chain itself answers, through the public RPCs.
 */
async function getPrimaryName(address: string, siteUrl: string, ensDomain: string): Promise<string> {
    try {
        const justAName = JustaName.init({
            networks: [{ chainId: mainnet.id, providerUrl: rpcUrls[mainnet.id][0] }],
            ensDomains: [
                {
                    chainId: mainnet.id,
                    ensDomain,
                    apiKey: process.env.JUSTANAME_API_KEY || '', // i dont even have an API key but it works haha @facu
                },
            ],
            config: { domain: 'peanut.me', origin: siteUrl },
        })
        return (await justAName.subnames.getPrimaryNameByAddress({ address }))?.name ?? ''
    } catch {
        return lookupPrimaryNameOnChain(address)
    }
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

        const name = await getPrimaryName(address, siteUrl, ensDomain)
        if (!name) return null

        // Strip domain to get username
        const username = name.endsWith(ensDomain) ? name.slice(0, -ensDomain.length) : name
        return username.replace(/\.$/, '')
    } catch (error) {
        console.error('ENS resolution error:', error)
        return null
    }
}
