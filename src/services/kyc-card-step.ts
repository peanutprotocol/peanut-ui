import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponseOrThrow } from '@/utils/api-decode'

const PROGRESS = [
    'waiting',
    'declined',
    /** the quote ran out before a payment: opening the order again renews it */
    'expired',
    /** the card is being charged; the bank may still ask its own question in the checkout page */
    'paying',
    /** charged, the money is being sent */
    'processing',
    'delivered',
    'failed',
    /** the provider ended the order without saying how */
    'unknown',
] as const
/** Where the person's card order stands, as the card provider reports it. The gate opens only when the money arrives. */
export type CardOrderProgress = (typeof PROGRESS)[number]

export type CardOrder = {
    /** who takes the card, as shown to the person */
    provider: string
    progress: CardOrderProgress
    /** the provider's checkout page, while the order can still be paid or its payment can still fail */
    checkoutUrl?: string
}

const PATH = '/users/kyc-gate/card-order'

const progressOf = (body: unknown): CardOrderProgress | null =>
    PROGRESS.find((known) => known === (body as { progress?: unknown } | null)?.progress) ?? null

// custom decoders until the synced OpenAPI snapshot carries this route
const ORDER_DECODER = customDecoder(`POST ${PATH}`, (body): CardOrder | null => {
    const progress = progressOf(body)
    const { provider, checkoutUrl } = (body ?? {}) as Record<string, unknown>
    if (!progress || typeof provider !== 'string') return null
    return { provider, progress, ...(typeof checkoutUrl === 'string' ? { checkoutUrl } : {}) }
})
const PROGRESS_DECODER = customDecoder(`GET ${PATH}`, progressOf)

/**
 * Opens the person's one card order for the gate's $10, or returns the one they have. The API reads the wallet and the
 * amount itself. Null = the card is not available now.
 */
export async function openCardOrder(signal: AbortSignal): Promise<CardOrder | null> {
    const response = await serverFetch(PATH, {
        method: 'POST',
        // not `idempotent`: that sends a second POST after a failed one, and the caller asks again itself
        signal,
        // the answer holds the link that pays this order
        redactTelemetry: true,
    })
    if (response.status === 409) return null
    return decodeApiResponseOrThrow(response, ORDER_DECODER, {
        route: PATH,
        method: 'POST',
        fallbackMessage: 'Failed to open the card order',
    })
}

/** Null = the order can no longer be paid by card. */
export async function readCardOrderProgress(signal: AbortSignal): Promise<CardOrderProgress | null> {
    const response = await serverFetch(PATH, { method: 'GET', signal })
    if (response.status === 409) return null
    return decodeApiResponseOrThrow(response, PROGRESS_DECODER, {
        route: PATH,
        method: 'GET',
        fallbackMessage: 'Failed to read the card order',
    })
}
