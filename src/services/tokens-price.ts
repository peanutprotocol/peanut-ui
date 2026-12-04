'use client'

import { parsePositiveRate } from '@/lib/money'
import { validateNumericResponse } from '@/lib/numeric-response'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'

/**
 * Token prices are public (CORS + the per-IP rate limiter on /tokens/* are the
 * gate).
 */

import { apiFetch } from '@/utils/api-fetch'
import { type ITokenPriceData } from '@/interfaces/interfaces'

const tokenPriceDecoder = customDecoder<ITokenPriceData>('GET /tokens/price', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    if (
        parsePositiveRate(record.price) === null ||
        typeof record.decimals !== 'number' ||
        !Number.isInteger(record.decimals) ||
        record.decimals < 0 ||
        record.decimals > 36
    ) {
        return null
    }
    return body as ITokenPriceData
})

export async function fetchTokenPrice(tokenAddress: string, chainId: string): Promise<ITokenPriceData | undefined> {
    const qs = `address=${encodeURIComponent(tokenAddress)}&chainId=${encodeURIComponent(chainId)}`
    // includeAuth: false keeps a public rate lookup from queueing behind auth
    // hydration; it sends no token either way.
    const response = await apiFetch(`/tokens/price?${qs}`, { method: 'GET', includeAuth: false })
    if (response.status === 404) return undefined
    if (!response.ok) {
        const text = await response.text().catch(() => '')
        throw new Error(`Failed to fetch token price: ${response.status} ${text}`)
    }
    const decoded = await decodeApiResponse(response, tokenPriceDecoder, {
        route: '/tokens/price',
        method: 'GET',
        fallbackMessage: 'Token price is unavailable',
    })
    if (!decoded.ok) {
        throw new Error('Token price is unavailable')
    }
    return validateNumericResponse(decoded.data)
}
