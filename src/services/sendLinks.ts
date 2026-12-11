import { jsonParse, jsonStringify, getFromLocalStorage, saveToLocalStorage } from '@/utils/general.utils'
import { generateKeysFromString, getParamsFromLink } from '@/utils/peanut-link.utils'
import type { SendLink } from '@/services/services.types'
import { apiFetch, serverFetch } from '@/utils/api-fetch'
import { apiErrorFromResponse } from '@/services/api-error'
import { sendLinkReadProof } from '@/utils/send-link-proof.utils'
import { narrow, nullable, oneOf, optional, record, text, type Narrowed } from '@/utils/json-shape'

export type { SendLink } from '@/services/services.types'
export { getParamsFromLink } from '@/utils/peanut-link.utils'

export type ClaimLinkData = SendLink & { link: string; password: string }

const CLAIM_LINK_SLOT_PREFIX = 'claim-link-slot'
// KYC review between opening a link and returning to claim can span days.
const CLAIM_LINK_TTL_SECONDS = 7 * 24 * 60 * 60
// Claim status must not wait behind the API's recent-create cache or a slow
// replica/on-chain fallback. The fetch helper may retry a GET once, so the
// caller-visible transport budget is still bounded to roughly two attempts.
export const CLAIM_STATUS_TIMEOUT_MS = 5_000

/**
 * The query for GET /send-links/:pubKey and its /status twin: the deposit slot
 * plus the link-key proof, which the API needs before it shows the note and
 * the people on the link.
 */
async function sendLinkReadPath(link: string, suffix: '' | '/status'): Promise<string> {
    const params = getParamsFromLink(link)
    const { address: pubKey, privateKey } = generateKeysFromString(params.password)
    const proof = await sendLinkReadProof(privateKey, pubKey, params.chainId)
    return `/send-links/${pubKey}${suffix}?c=${params.chainId}&v=${params.contractVersion}&i=${params.depositIdx}&proof=${proof}`
}

/**
 * Resolve the link used to fetch + claim a send link, hardened against the
 * auth/KYC redirect mangling the URL's `#p=` password fragment (TASK-20193).
 *
 * The recipient opens `/claim?c=&v=&i=#p=<password>`; the password derives the
 * deterministic pubKey the backend is keyed on. The guest → /setup → KYC →
 * /claim flow fully remounts the page, and across that multi-hop redirect the
 * fragment can come back corrupted while the `c/v/i` query survives — so the
 * remounted page derives the WRONG pubKey and gets a 404 "Send link not found",
 * dead-ending the claim.
 *
 * Fix: key the pristine link by its deposit slot (chain:version:index, which
 * the redirect preserves) in localStorage when the link is first opened.
 * First write wins, so the correct password stays authoritative even if a
 * later remount arrives with a broken fragment.
 */
export const resolveClaimLink = (currentLink: string): string => {
    if (typeof window === 'undefined') return currentLink
    let params: ReturnType<typeof getParamsFromLink>
    try {
        params = getParamsFromLink(currentLink)
    } catch {
        return currentLink
    }
    // Without a real deposit slot we can't key the link — leave it untouched.
    if (!params.chainId || Number.isNaN(params.depositIdx)) return currentLink

    const key = `${CLAIM_LINK_SLOT_PREFIX}::${params.chainId}:${params.contractVersion}:${params.depositIdx}`
    const stored = getFromLocalStorage(key)
    if (typeof stored === 'string' && stored) return stored // pristine link wins
    if (params.password) saveToLocalStorage(key, currentLink, CLAIM_LINK_TTL_SECONDS)
    return currentLink
}

/**
 * The body of GET /send-links?c&v&i, the password-less lookup that only link
 * previews call (peanut-api-ts `toLinkPreview`, an allowlist). The amount
 * arrives in token units as the API's BigInt envelope. `initiatorLocale` and
 * `createdAt` arrive with peanut-api-ts#2550; an older API leaves them out.
 */
export type SendLinkPreview = {
    chainId: string
    depositIdx: number
    contractVersion: string
    /** a SendLinkStatus; the reader maps the ones it knows */
    status: string
    amount: { '@type': 'BigInt'; value: string }
    tokenAddress: string
    senderAddress: string
    sender: { username: string } | null
    /** App language of the sender, for link previews (BCP 47). Null when unknown. */
    initiatorLocale?: string | null
    /** When the link was made (ISO 8601) */
    createdAt?: string
}

const SEND_LINK_PREVIEW = record({
    chainId: text,
    status: text,
    amount: record({ '@type': oneOf({ BigInt: true }), value: text }),
    tokenAddress: text,
    senderAddress: text,
    sender: nullable(record({ username: text })),
    initiatorLocale: optional(nullable(text)),
    createdAt: optional(text),
})

export const parseSendLinkPreview = (value: unknown): Narrowed<SendLinkPreview> => narrow(value, SEND_LINK_PREVIEW)

type CreateLinkBody = {
    pubKey: string
    reference?: string
    attachment?: File | Blob
    mimetype?: string
    filename?: string
    txHash?: string
    chainId?: string
    depositIdx?: number
    contractVersion?: string
    amount?: bigint
    tokenAddress?: string
    // Set only for collateral-funded ("mixed") links: the Rain prepare intent
    // id (`intentId` from useSpendBundle). Lets the backend adopt that intent as
    // the canonical SEND_LINK instead of creating a duplicate.
    preparationId?: string
}

type UpdateLinkBody = {
    pubKey: string
    txHash: string
    chainId: string
    depositIdx: number
    contractVersion: string
    amount: bigint
    tokenAddress: string
}

export const sendLinksApi = {
    create: async (sendLink: CreateLinkBody): Promise<SendLink> => {
        let requestBody: FormData | string

        // check if attachment is a File or Blob object
        if (sendLink.attachment && (sendLink.attachment instanceof File || sendLink.attachment instanceof Blob)) {
            requestBody = new FormData()

            requestBody.append(
                'attachment',
                sendLink.attachment,
                sendLink.filename || (sendLink.attachment as File).name
            )

            // append other properties from sendLink to FormData
            // exclude 'attachment', its already handled above
            for (const key in sendLink) {
                if (sendLink.hasOwnProperty(key) && key !== 'attachment') {
                    const value = sendLink[key as keyof CreateLinkBody]
                    if (value !== undefined && value !== null) {
                        // convert numbers, bigints, booleans to string for FormData
                        if (typeof value === 'bigint' || typeof value === 'number' || typeof value === 'boolean') {
                            requestBody.append(key, value.toString())
                        } else if (typeof value === 'string') {
                            requestBody.append(key, value)
                        }
                    }
                }
            }
        } else {
            // no file, or attachment is not a File/Blob, send as JSON —
            // apiFetch sets Content-Type: application/json for string bodies
            // and carries the native-transport cookie fallback for tokenless
            // native sessions. Known limit (same as before this refactor):
            // the multipart branch cannot ride that fallback — FormData does
            // not survive the native bridge (native-http.ts), so a tokenless
            // native session uploading an attachment still goes out on the
            // webview fetch without credentials.
            requestBody = jsonStringify(sendLink)
        }

        // demo mode is handled inside apiFetch (the POST /send-links demo
        // handler serves a canned link and never reads the body)
        const response = await apiFetch('/send-links', {
            method: 'POST',
            body: requestBody,
        })

        if (!response.ok) {
            throw await apiErrorFromResponse(response, 'Failed to create send link')
        }
        const responseText = await response.text()
        const data: SendLink = jsonParse(responseText)
        return data
    },

    update: async (sendLink: UpdateLinkBody): Promise<SendLink> => {
        const response = await serverFetch(`/send-links/${sendLink.pubKey}`, {
            method: 'PATCH',
            body: jsonStringify(sendLink),
        })
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`)
        }
        const data: SendLink = jsonParse(await response.text())
        return data
    },

    get: async (link: string): Promise<SendLink> => {
        // no-store instead of a Date.now() cache-buster: prevents cached 404s
        // during DB replication lag without defeating react-query dedupe
        const response = await serverFetch(await sendLinkReadPath(link, ''), {
            method: 'GET',
            cache: 'no-store',
        })
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`)
        }
        const data: SendLink = jsonParse(await response.text())
        return data
    },

    getClaimStatus: async (link: string): Promise<SendLink> => {
        const response = await serverFetch(await sendLinkReadPath(link, '/status'), {
            method: 'GET',
            cache: 'no-store',
            timeoutMs: CLAIM_STATUS_TIMEOUT_MS,
            silentTimeout: true,
        })
        // Keep UI and API releases independently deployable while the status
        // route rolls out. The legacy endpoint is slower, but it is preferable
        // to leaving a settled claim stuck in the processing state.
        if (response.status === 404) {
            return sendLinksApi.get(link)
        }
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`)
        }
        const data: SendLink = jsonParse(await response.text())
        return data
    },

    // REMOVED: claim() and autoClaimLink() methods
    // These methods were INSECURE as they sent passwords to the backend.
    // All claims now use SDK's claimLinkGasless() which signs client-side
    // and only sends signatures to /claim endpoint.

    /**
     * associates a logged-in user with a claim transaction.
     * this is called after an external wallet claim is successful.
     * it helps the backend link the claim to the user's history.
     * @param txhash - the transaction hash of the successful claim.
     */
    associateClaim: async (txHash: string): Promise<void> => {
        // Fastify's body-parser rejects PATCH with no body as "Pass a valid json".
        // Send an empty JSON object so the request makes it past the parser.
        const response = await serverFetch(`/send-links/claim/${txHash}/associate-user`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        })

        if (!response.ok) {
            const errorText = await response.text()
            console.error('Failed to associate user with claim:', errorText)
            // not throwing error because the claim itself was successful.
        }
    },
}
