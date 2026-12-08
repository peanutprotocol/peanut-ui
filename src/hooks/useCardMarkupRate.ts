import { useQuery } from '@tanstack/react-query'
import { fetchCardMarkup, type CardMarkup } from '@/utils/fx.utils'

/**
 * Live card-vs-local-rail markup for the currencies where the comparison is
 * meaningful. Single source for every card-comparison surface — the qr-pay
 * confirm/success rows, the post-card-spend nudge, and the merchant pages.
 *
 * The model itself lives in the backend (`GET /fx/card-markup`), computed
 * against the same market snapshot the displayed rate comes from. This hook
 * never rejects and never falls back to a hardcoded static percentage: if the
 * rate is unavailable, stale, or shows no saving, it returns `null` so callers
 * hide the savings claim rather than showing an unverified number.
 *
 * Cached 5 minutes client-side; the response is shared-cacheable for 5 minutes
 * as well.
 *
 * `mantecaPriceUsdToLocal` is optional: pass it when the caller already holds a
 * locked price (the qr-pay confirm screen does) so the saving shown is measured
 * against the price the user will actually get.
 */
export function useCardMarkupRate(currencyCode: string | null | undefined, mantecaPriceUsdToLocal?: number | null) {
    return useQuery<CardMarkup | null>({
        queryKey: ['cardMarkup', currencyCode?.toUpperCase(), mantecaPriceUsdToLocal ?? null],
        queryFn: async () => {
            const code = currencyCode!.toUpperCase()
            try {
                const markup = await fetchCardMarkup(code, mantecaPriceUsdToLocal)
                return markup?.source === 'live' ? markup : null
            } catch {
                // Never block a payment surface and never advertise a saving
                // when live observations could not be obtained.
                return null
            }
        },
        enabled: !!currencyCode,
        staleTime: 5 * 60 * 1000,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: true,
    })
}
