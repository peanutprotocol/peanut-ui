import { getOfframpQuote } from '@/app/actions/offramp'
import { useQuery } from '@tanstack/react-query'

/** Bridge updates its rates about every 30 seconds; the quote follows. */
const QUOTE_REFRESH_MS = 30_000

/**
 * A withdrawal priced now by the API, Peanut's FX margin included: the USDC a
 * typed bank amount costs (TASK-23054), or the bank payout for typed USDC
 * (TASK-25700). Without an amount it returns only the rate, for the amount
 * step. No fallback rate: a failed quote is an error the screen must show,
 * never a guessed amount.
 */
export function useBridgeOfframpQuote({
    currency,
    destinationAmount,
    sourceAmount,
    enabled = true,
}: {
    /** Lowercase bank currency (eur, gbp, mxn, cop); null for a USD amount. */
    currency: string | null
    /** The bank amount the user typed. Not with `sourceAmount`. */
    destinationAmount?: string
    /** The USDC the user typed, 2 decimals at most. Not with `destinationAmount`. */
    sourceAmount?: string
    enabled?: boolean
}) {
    const { data, isFetching, isError, refetch } = useQuery({
        queryKey: ['bridgeOfframpQuote', currency, destinationAmount ?? null, sourceAmount ?? null],
        queryFn: async () => {
            const { data, error } = await getOfframpQuote(currency!, { destinationAmount, sourceAmount })
            if (!data) throw new Error(error ?? 'No offramp quote')
            return data
        },
        enabled: enabled && !!currency,
        refetchInterval: QUOTE_REFRESH_MS,
        retry: 2,
    })
    // A failed refresh keeps the last quote on screen, so the screen and any open
    // KYC or terms step stay mounted; `isError` says it is no longer current, and
    // a caller must not confirm it until a fresh quote lands.
    return { quote: data ?? null, isFetching, isError, refetch }
}
