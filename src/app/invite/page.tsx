import InvitesPage from '@/components/Invites/InvitesPage'
import getOrigin from '@/lib/hosting/get-origin'
import { type Metadata } from 'next'
import { validateInviteCode } from '../actions/invites'
import { BASE_URL } from '@/constants/general.consts'
import { buildOgImageUrl } from '@/utils/og.utils'
import { findSharedBadge, SHARED_BADGE_PARAM, sharedBadgeCode, type SharedBadge } from '@/components/Badges/badge.utils'
import { usersApi } from '@/services/users'

export const dynamic = 'force-dynamic'

async function getInviteCodeData(inviteCode: string) {
    if (!inviteCode) return null

    const response = await validateInviteCode(inviteCode)

    if (response.data?.success && response.data.onboardingResolved) {
        return {
            username: response.data.username,
        }
    }

    return null
}

// a badge the inviter's public profile does not list gives today's preview, never an error
async function getSharedBadge(username: string, code: string | null): Promise<SharedBadge | null> {
    if (!code) return null
    try {
        return findSharedBadge((await usersApi.getByUsername(username)).badges, code)
    } catch {
        return null
    }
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

    if (inviteCodeData) {
        const badgeParam = resolvedSearchParams[SHARED_BADGE_PARAM]
        const sharedBadge = await getSharedBadge(
            inviteCodeData.username,
            sharedBadgeCode(typeof badgeParam === 'string' ? badgeParam : null)
        )
        title = sharedBadge
            ? `${inviteCodeData.username} earned the ${sharedBadge.name} badge on Peanut`
            : `${inviteCodeData.username} invited you to join Peanut`
        description =
            'Join Peanut to send and receive money instantly, shop with merchants, and move funds across borders.'

        if (!siteUrl) {
            console.error('Error: Unable to determine site origin')
        } else {
            ogImageUrl = buildOgImageUrl(
                {
                    username: inviteCodeData.username,
                    isInvite: true,
                    badge: sharedBadge ? { code: sharedBadge.code, name: sharedBadge.name } : undefined,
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
