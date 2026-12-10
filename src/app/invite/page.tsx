import InvitesPage from '@/components/Invites/InvitesPage'
import { type Metadata } from 'next'
import { SHARED_BADGE_PARAM } from '@/components/Badges/badge.utils'
import { socialPreview } from '@/features/social-preview/social-preview'
import { loadInviteSubject } from '@/features/social-preview/subjects/invite'

export const dynamic = 'force-dynamic'

type SearchParams = { [key: string]: string | string[] | undefined }
const one = (value: SearchParams[string]) => (typeof value === 'string' ? value : null)

// the link preview: I1, or I4 for a shared badge the inviter holds; the site default when the lookup fails
export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
    const search = await searchParams
    return socialPreview(
        await loadInviteSubject({
            code: one(search.code),
            badge: one(search[SHARED_BADGE_PARAM]),
            demoBadges: one(search.demoBadges),
        })
    )
}

export default function InvitePage() {
    return <InvitesPage />
}
