import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import type { PreviewSubject } from '../types'

/*
 * What every card loader shares (plan section 1.7): the unreadable subject,
 * the 3 s budget and the public read. A read carries no auth, so the owner's
 * visit and a crawler's visit build the same card.
 */

/** Any failed, slow or unknown read: the crawler gets the site default */
export const UNREADABLE: PreviewSubject = { kind: 'unreadable' }
/** A slow API cannot hold the page longer than this */
export const READ_TIMEOUT_MS = 3000

export type Query = string | string[] | undefined
/** One query value, trimmed: the first of a repeated param, as searchParams.get gives the page; an empty one is none */
export const one = (value: Query): string | undefined => (Array.isArray(value) ? value[0] : value)?.trim() || undefined

/** A public GET, parsed to the fields a card prints; null when the read fails or has the wrong shape. Throws on a network failure or timeout. */
export async function readPublic<T>(route: string, url: string, parse: (body: unknown) => T | null): Promise<T | null> {
    const response = await serverFetch(url, {
        method: 'GET',
        includeAuth: false,
        timeoutMs: READ_TIMEOUT_MS,
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
        // the default card is the designed answer to a failed read
        callerReportsFailures: true,
    })
    const decoded = await decodeApiResponse(response, customDecoder(route, parse), {
        route,
        method: 'GET',
        fallbackMessage: `The preview read of ${route} has the wrong shape.`,
    })
    return decoded.ok ? decoded.data : null
}
