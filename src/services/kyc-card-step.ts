import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponseOrThrow } from '@/utils/api-decode'

const PROGRESS = ['waiting', 'declined', 'processing', 'delivered', 'failed'] as const
/** Where the person's card order stands, as the card provider reports it. The gate opens only when the money arrives. */
export type CardOrderProgress = (typeof PROGRESS)[number]

export type CardOrder = {
    /** who takes the card, as shown to the person */
    provider: string
    progress: CardOrderProgress
    /** the provider's checkout page, while the order can still be paid */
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
export async function openCardOrder(): Promise<CardOrder | null> {
    const response = await serverFetch(PATH, {
        method: 'POST',
        idempotent: true,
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
export async function readCardOrderProgress(): Promise<CardOrderProgress | null> {
    const response = await serverFetch(PATH, { method: 'GET' })
    if (response.status === 409) return null
    return decodeApiResponseOrThrow(response, PROGRESS_DECODER, {
        route: PATH,
        method: 'GET',
        fallbackMessage: 'Failed to read the card order',
    })
}
