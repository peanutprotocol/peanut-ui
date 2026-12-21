import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { creatorPageExperiment } from '@/features/creator-pages/experiments'
import { creatorInvitePath } from '@/features/creator-pages/invite-path'
import { creatorPageLocale } from '@/features/creator-pages/locale'
import { OG_OWLS_SLUG, owlInvite } from '@/features/creator-pages/pages/og-owls/invite'
import { selectCreatorPage } from '@/features/creator-pages/registry'
import { creatorUsernameFromSegment } from '@/features/creator-pages/route-username'

// The variant and the language depend on the request's cookies and headers. No loading.tsx or Suspense above the
// page: either would turn the 307 into a soft 200 and stream the page in a hidden block.
export const dynamic = 'force-dynamic'

type CreatorPageRouteProps = {
    params: Promise<{ username: string }>
    searchParams?: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata({ params }: CreatorPageRouteProps): Promise<Metadata> {
    const [{ username: segment }, cookieStore, requestHeaders] = await Promise.all([params, cookies(), headers()])
    if (segment === OG_OWLS_SLUG) {
        const { owlMetadata } = await import('@/features/creator-pages/pages/og-owls/OgOwlsPage')
        return owlMetadata
    }
    const username = creatorUsernameFromSegment(segment)
    const title = username
        ? creatorPageExperiment(username)?.title[creatorPageLocale(cookieStore, requestHeaders)]
        : undefined
    return { ...(title ? { title } : {}), robots: { index: false, follow: false } }
}

/**
 * peanut.me/c/<username>: the creator's landing page, a 307 to their invite when they have none, or a
 * 404 for a segment that cannot be a username.
 */
export default async function CreatorPageRoute({ params, searchParams }: CreatorPageRouteProps) {
    const { username: segment } = await params
    // A hyphenated campaign slug cannot be a username. Only this exact route
    // loads the campaign, outside the creator experiment and its cookies.
    if (segment === OG_OWLS_SLUG) {
        const { OgOwlsPage } = await import('@/features/creator-pages/pages/og-owls/OgOwlsPage')
        return <OgOwlsPage invite={owlInvite((await searchParams) ?? {})} />
    }
    const username = creatorUsernameFromSegment(segment)
    if (!username) notFound()
    const selection = await selectCreatorPage(username)
    if (!selection) redirect(creatorInvitePath(username))
    const { Page, props } = selection
    return <Page {...props} />
}
