import type { Metadata } from 'next'
import { couldBeRecipient, isReservedRoute } from '@/constants/routes'
import { socialPreview } from '@/features/social-preview/social-preview'
import { loadRequestSubject } from '@/features/social-preview/subjects/request'

// a person's link is never indexed and names no canonical
const NOINDEX_META = { robots: { index: false, follow: false }, alternates: { canonical: null } } as const

/**
 * Metadata for a payment link, shared by the root `/<recipient>` catch-all and
 * the `/pay/<recipient>` route those links are printed under: one card for
 * both, from the request behind the link (?id, ?chargeId, else the URL).
 */
export async function requestLinkMetadata(
    segments: string[] | undefined,
    query: { id?: string | string[]; chargeId?: string | string[] }
): Promise<Metadata> {
    const first = segments?.[0]
    // a reserved route or anything that cannot be a recipient 404s: the not-found page owns the title
    if (!first || isReservedRoute(`/${first}`) || !couldBeRecipient(first)) return { ...NOINDEX_META }
    return { ...socialPreview(await loadRequestSubject({ segments, ...query })), ...NOINDEX_META }
}
