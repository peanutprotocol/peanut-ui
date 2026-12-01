import type { ProviderId } from '@/types/provider.types'
import { providerIdFor } from '@/utils/provider.utils'

/**
 * The Manteca entity whose rail hit its monthly limit: its info drawer carries "Verify income".
 *
 * A resident of Brazil reads Avenia on the BRL row, so Manteca Brazil is not among the drawer's providers
 * even when its Pix rail is the one at the cap. Without its row the step has nowhere to show, as it
 * showed on the old limits page. So the entity at the cap joins the transfer providers, once.
 */
export function withCapNudgeProvider(transferProviders: ProviderId[], capCurrency: string | undefined): ProviderId[] {
    const atCap = capCurrency ? providerIdFor('manteca', capCurrency) : null
    return atCap && !transferProviders.includes(atCap) ? [...transferProviders, atCap] : transferProviders
}
