import { parsePositiveRate } from '@/lib/money'
import { AccountType } from '@/interfaces/interfaces'
import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'

export interface ExchangeRateResponse {
    from: string
    to: string
    midmarket_rate: string
    buy_rate: string
    sell_rate: string
    updated_at: string
}

export type ExchangeRateFailure = 'timeout' | 'network' | 'http' | 'invalid_rate'

const exchangeRateDecoder = customDecoder<ExchangeRateResponse>('GET /bridge/exchange-rate', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    if (['buy_rate', 'sell_rate'].some((field) => parsePositiveRate(record[field]) === null)) return null
    return body as ExchangeRateResponse
})

/**
 * Fetch the current exchange rate for a given bank account type.
 *
 * This calls the `/bridge/exchange-rate` API endpoint.
 *
 * @param accountType - The type of bank account ('iban', 'us', 'clabe').
 * @param options.callerReportsFailures - The caller files the failure report; the fetch layer only leaves a breadcrumb.
 * @returns Either the successful response data, or an error with its status and failure kind.
 */
export async function getExchangeRate(
    accountType: AccountType,
    options: { callerReportsFailures?: boolean } = {}
): Promise<{ data?: ExchangeRateResponse; error?: string; status?: number; failure?: ExchangeRateFailure }> {
    try {
        const response = await serverFetch(`/bridge/exchange-rate?accountType=${accountType}`, {
            method: 'GET',
            ...options,
        })

        const decoded = await decodeApiResponse(response, exchangeRateDecoder, {
            route: '/bridge/exchange-rate',
            method: 'GET',
            fallbackMessage: 'Failed to fetch exchange rate.',
            invalidShapeMessage: 'Invalid exchange rate response.',
        })

        if (!decoded.ok) {
            if (decoded.kind === 'http') {
                const body =
                    decoded.body && typeof decoded.body === 'object' && !Array.isArray(decoded.body)
                        ? (decoded.body as Record<string, unknown>)
                        : null
                const error =
                    typeof body?.error === 'string' && body.error ? body.error : 'Failed to fetch exchange rate.'
                return { error, status: decoded.status, failure: 'http' }
            }
            return { error: 'Invalid exchange rate response.', status: decoded.status, failure: 'invalid_rate' }
        }

        return { data: decoded.data }
    } catch (error) {
        // apiFetch (or the caller, with callerReportsFailures) records the
        // failure; a second console exception here adds no diagnostic context.
        console.warn('Error calling get exchange rate API:', error)
        const failure = error instanceof Error && error.name === 'ConnectionTimeoutError' ? 'timeout' : 'network'
        if (error instanceof Error) {
            return { error: error.message, failure }
        }
        return { error: 'An unexpected error occurred.', failure }
    }
}
