import { findSharedBadge, sharedBadgeArt, sharedBadgeCode } from '@/components/Badges/badge.utils'
import { usersApi } from '@/services/users'

export type PreviewBadge = { code: string; name: string; artPath: string }

type HeldBadges = Parameters<typeof findSharedBadge>[0]
const liveBadges = async (username: string): Promise<HeldBadges> => (await usersApi.getByUsername(username)).badges

// the title and the image must agree, so a badge without local art keeps today's preview;
// any failed lookup keeps it too, because a chat app's crawler must never see an error
export async function fetchPreviewBadge(
    username: string | null | undefined,
    badgeParam: string | null | undefined,
    badgesOf: (username: string) => Promise<HeldBadges> = liveBadges
): Promise<PreviewBadge | null> {
    const code = sharedBadgeCode(badgeParam)
    const artPath = sharedBadgeArt(code)
    // encoding keeps a slash inside the segment, but a bare dot segment would still climb the api path
    if (!username || username === '.' || username === '..' || !code || !artPath) return null
    try {
        const badge = findSharedBadge(await badgesOf(username.toLowerCase()), code)
        return badge ? { code, name: badge.name, artPath } : null
    } catch {
        return null
    }
}
