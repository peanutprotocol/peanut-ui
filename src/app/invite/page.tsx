import InvitesPage from '@/components/Invites/InvitesPage'
import getOrigin from '@/lib/hosting/get-origin'
import { type Metadata } from 'next'
import { validateInviteCode } from '../actions/invites'
import { BASE_URL } from '@/constants/general.consts'
import { buildOgImageUrl } from '@/utils/og.utils'
import { SHARED_BADGE_PARAM } from '@/components/Badges/badge.utils'
import { fetchPreviewBadge } from '@/components/og/preview-badge'

export const dynamic = 'force-dynamic'

const JOIN_DESCRIPTION =
    'Join Peanut to send and receive money instantly, shop with merchants, and move funds across borders.'

async function getInviteCodeData(inviteCode: string) {
    if (!inviteCode) return null

    // runs on the server for the link preview: the api reads the offer market from the server's
    // region (CF-IPCountry), not the visitor's, so never read referralOfferEligible here
    const response = await validateInviteCode(inviteCode)

    if (response.data?.success && response.data.onboardingResolved) {
        return {
            username: response.data.username,
            isSystemInvite: response.data.isSystemInvite,
        }
    }

    return null
}

export async function generateMetadata({
    searchParams,
}: {
    params: Promise<{ id?: string }>
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}): Promise<Metadata> {
    const resolvedSearchParams = await searchParams
    const siteUrl: string = (await getOrigin()) || BASE_URL

    const inviteCode = resolvedSearchParams.code as string

    const inviteCodeData = await getInviteCodeData(inviteCode)

    let title = 'Invites | Peanut'

    // Generate OG image URL
    let ogImageUrl = '/metadata-img.png'

    let description = 'Invalid invite link'

    if (inviteCodeData?.isSystemInvite) {
        // the company account's code: links on our own pages carry it, and no person invited the reader
        title = 'Get the Peanut app'
        description = JOIN_DESCRIPTION
    } else if (inviteCodeData) {
        const badgeParam = resolvedSearchParams[SHARED_BADGE_PARAM]
        const sharedBadge = await fetchPreviewBadge(
            inviteCodeData.username,
            typeof badgeParam === 'string' ? badgeParam : null
        )
        title = sharedBadge
            ? `${inviteCodeData.username} earned the ${sharedBadge.name} badge on Peanut`
            : `${inviteCodeData.username} invited you to join Peanut`
        description = JOIN_DESCRIPTION

        if (!siteUrl) {
            console.error('Error: Unable to determine site origin')
        } else {
            ogImageUrl = buildOgImageUrl(
                {
                    username: inviteCodeData.username,
                    isInvite: true,
                    badgeCode: sharedBadge?.code,
                },
                siteUrl
            )
        }
    }

    return {
        title,
        description,
        ...(siteUrl ? { metadataBase: new URL(siteUrl) } : {}),
        icons: {
            icon: '/favicon.ico',
        },
        openGraph: {
            title,
            description,
            images: [{ url: ogImageUrl, width: 1200, height: 630 }],
            type: 'website',
            siteName: 'Peanut',
        },
        twitter: {
            card: 'summary_large_image',
            site: '@joinpeanut',
            creator: '@joinpeanut',
            title,
            description,
            images: [
                {
                    url: ogImageUrl,
                },
            ],
        },
    }
}

export default function InvitePage() {
    return <InvitesPage />
}
