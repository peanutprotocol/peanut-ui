import { formatUnits } from 'viem'
import { BASE_URL, STABLE_COINS } from '@/constants/general.consts'
import { parseSendLinkPreview, type SendLinkPreview } from '@/services/sendLinks'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { resolveAddressToUsername } from '@/utils/ens.utils'
import { getTokenDetails } from '@/utils/token.utils'
import type { Money, PreviewSubject, SubjectOf } from '../types'

const UNREADABLE: PreviewSubject = { kind: 'unreadable' }
const TIMEOUT_MS = 3000

type ClaimQuery = { c?: string | string[]; v?: string | string[]; i?: string | string[] }

const previewDecoder = customDecoder('SendLinkPreview', (body) => {
    const preview = parseSendLinkPreview(body)
    return preview.ok ? preview.value : null
})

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
 * The lookup carries no auth and no password: it shows only what the API's
 * preview allowlist shows. All callers share 30 lookups an hour (plan 1.7).
 */
export async function loadClaimSubject(query: ClaimQuery): Promise<PreviewSubject> {
    const chainId = one(query.c)
    const depositIdx = one(query.i)
    // links made before contract versions were in the URL are v4.3
    const contractVersion = one(query.v) || 'v4.3'
    if (!chainId || !/^\d+$/.test(chainId) || !depositIdx || !/^\d+$/.test(depositIdx)) return UNREADABLE
    if (!/^v[\d.]+$/.test(contractVersion)) return UNREADABLE
    try {
        const response = await serverFetch(`/send-links?c=${chainId}&v=${contractVersion}&i=${depositIdx}`, {
            method: 'GET',
            includeAuth: false,
            timeoutMs: TIMEOUT_MS,
            signal: AbortSignal.timeout(TIMEOUT_MS),
            // the default card is the designed answer to a failed read
            callerReportsFailures: true,
        })
        const preview = await decodeApiResponse(response, previewDecoder, {
            route: '/send-links',
            method: 'GET',
            fallbackMessage: 'The send link preview has the wrong shape.',
        })
        if (!preview.ok) return UNREADABLE
        const link = preview.data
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

const one = (value?: string | string[]): string | undefined => (typeof value === 'string' ? value.trim() : undefined)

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
        timer = setTimeout(() => resolve(null), TIMEOUT_MS)
    })
    try {
        const name = await Promise.race([resolveAddressToUsername(address, BASE_URL).catch(() => null), timeout])
        return name ?? undefined
    } finally {
        clearTimeout(timer)
    }
}
