import type { Metadata } from 'next'
import { BASE_URL } from '@/constants/general.consts'
import { OG_LOCALE_MAP } from '@/i18n/config'
import { cookies, headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { creatorPageExperiment } from '@/features/creator-pages/experiments'
import { creatorInvitePath } from '@/features/creator-pages/invite-path'
import { creatorLinkPreview, creatorLinkPreviewImagePath } from '@/features/creator-pages/link-preview'
import { creatorPageLocale } from '@/features/creator-pages/locale'
import { selectCreatorPage } from '@/features/creator-pages/registry'
import { creatorUsernameFromSegment } from '@/features/creator-pages/route-username'

// The variant and the language depend on the request's cookies and headers. No loading.tsx or Suspense above the
// page: either would turn the 307 into a soft 200 and stream the page in a hidden block.
export const dynamic = 'force-dynamic'

type CreatorPageRouteProps = { params: Promise<{ username: string }> }

export async function generateMetadata({ params }: CreatorPageRouteProps): Promise<Metadata> {
    const [{ username: segment }, cookieStore, requestHeaders] = await Promise.all([params, cookies(), headers()])
    const username = creatorUsernameFromSegment(segment)
    const title = username
        ? creatorPageExperiment(username)?.title[creatorPageLocale(cookieStore, requestHeaders)]
        : undefined
    return {
        ...(title ? { title } : {}),
        robots: { index: false, follow: false },
        ...(username ? linkPreviewMetadata(username) : {}),
    }
}

/**
 * The creator's own link preview, the same for every variant and visitor, so the root layout's
 * generic card never shows. Next replaces openGraph and twitter whole, so each is complete here.
 */
function linkPreviewMetadata(username: string): Metadata {
    const preview = creatorLinkPreview(username)
    if (!preview) return {}
    const image = creatorLinkPreviewImagePath(username)
    return {
        description: preview.description,
        openGraph: {
            type: 'website',
            title: preview.title,
            description: preview.description,
            url: `${BASE_URL}/c/${username}`,
            siteName: 'Peanut',
            locale: OG_LOCALE_MAP[preview.locale],
            images: [{ url: image, width: 1200, height: 630, alt: preview.imageAlt, type: 'image/jpeg' }],
        },
        twitter: {
            card: 'summary_large_image',
            title: preview.title,
            description: preview.description,
            images: [{ url: image, alt: preview.imageAlt }],
            site: '@joinpeanut',
        },
    }
}

/**
 * peanut.me/c/<username>: the creator's landing page, a 307 to their invite when they have none, or a
 * 404 for a segment that cannot be a username.
 */
export default async function CreatorPageRoute({ params }: CreatorPageRouteProps) {
    const username = creatorUsernameFromSegment((await params).username)
    if (!username) notFound()
    const selection = await selectCreatorPage(username)
    if (!selection) redirect(creatorInvitePath(username))
    const { Page, props } = selection
    return <Page {...props} />
}
