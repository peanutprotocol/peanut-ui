import { findSharedBadge, safeBadgeIconUrl, sharedBadgeCode } from '@/components/Badges/badge.utils'
import { usersApi } from '@/services/users'

export type PreviewBadge = { code: string; name: string; artSrc: string }

// satori rasterizes svg and png stickers; skip other formats so the og image never fails
const OG_PREVIEW_ART_EXT = /\.(?:svg|png)$/

type HeldBadges = Parameters<typeof findSharedBadge>[0]
const liveBadges = async (username: string): Promise<HeldBadges> => (await usersApi.getByUsername(username)).badges

// the title and the image must agree, so a badge without safe api art keeps today's preview;
// any failed lookup keeps it too, because a chat app's crawler must never see an error
export async function fetchPreviewBadge(
    username: string | null | undefined,
    badgeParam: string | null | undefined,
    badgesOf: (username: string) => Promise<HeldBadges> = liveBadges
): Promise<PreviewBadge | null> {
    const code = sharedBadgeCode(badgeParam)
    // encoding keeps a slash inside the segment, but a bare dot segment would still climb the api path
    if (!username || username === '.' || username === '..' || !code) return null
    try {
        const badge = findSharedBadge(await badgesOf(username.toLowerCase()), code)
        const artSrc = badge ? safeBadgeIconUrl(badge.icon) : null
        return badge && artSrc && OG_PREVIEW_ART_EXT.test(artSrc) ? { code, name: badge.name, artSrc } : null
    } catch {
        return null
    }
}
