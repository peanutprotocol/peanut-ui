import { formatUnits } from 'viem'
import { BASE_URL, STABLE_COINS } from '@/constants/general.consts'
import { parseSendLinkPreview, type SendLinkPreview } from '@/services/sendLinks'
import { resolveAddressToUsername } from '@/utils/ens.utils'
import { getParamsFromLink } from '@/utils/peanut-link.utils'
import { getTokenDetails } from '@/utils/token.utils'
import type { Money, PreviewSubject, SubjectOf } from '../types'
import { one, type Query, READ_TIMEOUT_MS, readPublic, UNREADABLE } from './read'

type ClaimQuery = { c?: Query; v?: Query; i?: Query }

const parsePreview = (body: unknown) => {
    const preview = parseSendLinkPreview(body)
    return preview.ok ? preview.value : null
}

// the send-link statuses a card knows; anything else (creating, FAILED, a new one) is unreadable
const CARD_STATUS: Record<string, SubjectOf<'claim'>['status']> = {
    completed: 'open',
    CLAIMING: 'open',
    CLAIMED: 'claimed',
    CANCELLED: 'cancelled',
}

/**
 * The send link behind /claim?c=<chain>&v=<version>&i=<deposit index>. Never
 * throws: a missing slot, an unknown link, an unknown status, a failed or slow
 * lookup gives an unreadable subject, so the crawler gets the site default.
 * The lookup sends no password: it shows only what the API's preview
 * allowlist shows. All callers share 30 lookups an hour (plan 1.7).
 */
export async function loadClaimSubject(query: ClaimQuery): Promise<PreviewSubject> {
    const chainId = one(query.c)
    const depositIdx = one(query.i)
    if (!chainId || !/^\d+$/.test(chainId) || !depositIdx || !/^\d+$/.test(depositIdx)) return UNREADABLE
    try {
        // the page's own rule for a link without a version, so the card shows the deposit the page opens
        const params = new URLSearchParams({ c: chainId, v: one(query.v) ?? '' })
        const { contractVersion } = getParamsFromLink(`${BASE_URL}/claim?${params}`)
        if (!/^v[\d.]+$/.test(contractVersion)) return UNREADABLE
        const link = await readPublic(
            '/send-links',
            `/send-links?c=${chainId}&v=${contractVersion}&i=${depositIdx}`,
            parsePreview
        )
        if (!link) return UNREADABLE
        const status = Object.hasOwn(CARD_STATUS, link.status) ? CARD_STATUS[link.status] : null
        if (!status) return UNREADABLE
        return {
            kind: 'claim',
            status,
            sender: { name: link.sender?.username || (await ensName(link.senderAddress)), address: link.senderAddress },
            amount: usdAmount(link),
            // createdAt and initiatorLocale arrive with peanut-api-ts#2550; until then the card is English, without a date
            sentOn: typeof link.createdAt === 'string' ? link.createdAt : undefined,
            initiatorLocale: typeof link.initiatorLocale === 'string' ? link.initiatorLocale : null,
        }
    } catch {
        return UNREADABLE
    }
}

/**
 * The amount in USD when the link holds a USD stablecoin the token list knows;
 * otherwise none, and the open link shows the site default (plan 2.1). Dust
 * under a cent has no amount either: "USD 0" would be wrong.
 */
function usdAmount(link: SendLinkPreview): Money | undefined {
    const token = getTokenDetails({ tokenAddress: link.tokenAddress as `0x${string}`, chainId: link.chainId })
    if (!token || !STABLE_COINS.includes(token.symbol.toUpperCase())) return undefined
    if (!/^\d+$/.test(link.amount.value)) return undefined
    const amount = formatUnits(BigInt(link.amount.value), token.decimals)
    return Number(amount) >= 0.01 ? { amount, currency: 'USD' } : undefined
}

/** The sender's Peanut ENS name when they have no handle; a slow lookup gives up after 3 s. */
async function ensName(address: string): Promise<string | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), READ_TIMEOUT_MS)
    })
    try {
        const name = await Promise.race([resolveAddressToUsername(address, BASE_URL).catch(() => null), timeout])
        return name ?? undefined
    } finally {
        clearTimeout(timer)
    }
}
