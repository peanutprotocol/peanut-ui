import { parsePositiveRate } from '@/lib/money'
import { useQuery } from '@tanstack/react-query'
import { AccountType } from '@/interfaces/interfaces'
import { getOnrampQuote, type OnrampQuoteResponse } from '@/app/actions/onramp-quote'

interface UseOnrampQuoteProps {
    /** Caller's source bank account type. Maps 1:1 to source fiat currency. */
    accountType: AccountType
    enabled?: boolean
}

interface UseOnrampQuoteReturn {
    /** Rate the user receives net of Peanut's fee; equal to grossRate when there is none. */
    netRate: number
    /** Peanut's fee as a fraction (0.003 = 0.3%): the EUR deposit fee on EUR, 0 elsewhere. */
    peanutFee: number
    /** Bridge's raw rate, exposed for display parity with exchange-rate flows. */
    grossRate: number
    isLoading: boolean
    isError: boolean
    /** Settles once the quote has been read from the API again. */
    refetch: () => Promise<unknown>
}

/**
 * Net onramp rate for a fiat-in → USDC-out flow. Always use this (not
 * `useExchangeRate`, which quotes the withdrawal side) on onramp UIs —
 * `sourceAmount * netRate` gives the USDC the user receives. Peanut's fee
 * (the EUR deposit fee, on EUR only) is already inside netRate; `peanutFee`
 * states it so the screen can show it as its own row.
 */
export function useOnrampQuote({ accountType, enabled = true }: UseOnrampQuoteProps): UseOnrampQuoteReturn {
    const { data, isFetching, isError, refetch } = useQuery<OnrampQuoteResponse | null>({
        queryKey: ['onrampQuote', accountType],
        queryFn: async () => {
            const { data, error } = await getOnrampQuote(accountType)
            if (error) throw new Error(error)
            return data ?? null
        },
        staleTime: 5 * 60 * 1000,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: true,
        refetchInterval: 5 * 60 * 1000,
        enabled: enabled && !!accountType,
    })

    return {
        netRate: isError || !data ? 0 : (parsePositiveRate(data.netRate) ?? 0),
        grossRate: isError || !data ? 0 : (parsePositiveRate(data.grossRate) ?? 0),
        peanutFee: isError || !data ? 0 : Math.max(0, Number(data.peanutFee) || 0),
        isLoading: isFetching,
        isError,
        refetch: () => refetch(),
    }
}
