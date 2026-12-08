'use client'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { SYMBOLS_BY_CURRENCY_CODE } from '@/constants/currency-symbols.consts'
import { useDebounce } from '@/hooks/useDebounce'
import type { useCurrency } from '@/hooks/useCurrency'
import { pixApi } from '@/services/pix'
import { toApiDecimal } from '@/features/pix/pixFlow.utils'
import { pixQuoteAmountBrl, pixQuotePrice } from '@/features/pix/pixQuote.utils'

/** How long after the last keystroke an amount counts as settled: only then is it quoted or kept. */
export const TYPING_SETTLE_MS = 400

/**
 * The BRL price an amount step converts with, from the route provider's
 * indicative quote (GET /pix/quote), in the shape `useCurrency` returns. The
 * reais on screen are quoted once they reach the route's minimum
 * (`route.limits`), so the estimate is the quote's own number for that amount,
 * the same one the review shows; before an amount is typed, or below the
 * minimum, the minimum is quoted, an amount the provider takes. `enabled`: the
 * amount step is on screen; no other step needs a quote, and one on a route
 * that is not ready is refused.
 *
 * `quotesTypedAmount`: the quote is for the reais on screen, not the minimum, so its price is the
 * amount's own rate. `quotePending`: the reais on screen are quotable and their quote is not in hand
 * yet, so the screen loads instead of showing an older amount's figures.
 */
export function usePixQuoteCurrency(
    operation: 'deposit' | 'withdraw',
    typedBrl: string | undefined,
    minimumBrl: string | null,
    enabled: boolean
): ReturnType<typeof useCurrency> & { quotesTypedAmount: boolean; quotePending: boolean } {
    const settledBrl = useDebounce(typedBrl, TYPING_SETTLE_MS)
    const amountBrl = pixQuoteAmountBrl(settledBrl, minimumBrl)
    const quote = useQuery({
        queryKey: ['pix-quote', operation, amountBrl],
        queryFn: () => pixApi.quote({ operation, amountBrl: amountBrl! }),
        enabled: enabled && !!amountBrl,
        // the field keeps the last price while the next amount is quoted; `quotePending` hides its figure
        placeholderData: keepPreviousData,
        staleTime: 30_000,
        retry: false,
    })
    // the field converts with amount ÷ USDC, every fee in, and the rate row shows the same price
    const price = quote.data ? pixQuotePrice(quote.data) : null
    // the amount on screen now, not the debounced one: an older quote's price is never this amount's
    const typed = toApiDecimal(typedBrl ?? '', 2)
    const quotesTypedAmount = !!quote.data && !quote.isPlaceholderData && !!typed && amountBrl === typed
    return {
        quotesTypedAmount,
        quotePending:
            enabled &&
            !!typed &&
            pixQuoteAmountBrl(typedBrl, minimumBrl) === typed &&
            !quotesTypedAmount &&
            !quote.isError,
        code: 'BRL',
        symbol: SYMBOLS_BY_CURRENCY_CODE.BRL,
        price: price ? { buy: price, sell: price } : null,
        isLoading: enabled && quote.isLoading,
        isError: quote.isError && !quote.data,
        refetch: () => void quote.refetch(),
    }
}
