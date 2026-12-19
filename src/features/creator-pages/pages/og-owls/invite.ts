import { cleanMarketingValue } from '@/utils/attribution-values'
import { UTM_MEDIUMS, UTM_SOURCES, withUtm } from '@/utils/utm.utils'

export const OG_OWLS_SLUG = 'og-owls'

// Only the organic /go/og-owls link lands here. As on /go, visitors can fill
// the two optional tags, never override the inviter, badge or channel.
export function owlInvite(params: Record<string, string | string[] | undefined>) {
    return withUtm(
        '/invite',
        {
            source: UTM_SOURCES.TWITTER,
            medium: UTM_MEDIUMS.SOCIAL,
            campaign: OG_OWLS_SLUG,
            content: typeof params.utm_content === 'string' ? cleanMarketingValue(params.utm_content) : undefined,
            term: typeof params.utm_term === 'string' ? cleanMarketingValue(params.utm_term) : undefined,
        },
        { code: 'squirrel', badge_campaign: OG_OWLS_SLUG }
    )
}
