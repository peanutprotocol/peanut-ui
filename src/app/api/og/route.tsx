import { ImageResponse } from 'next/og'
import { NextResponse, type NextRequest } from 'next/server'
import { promises as fs } from 'fs'
import path from 'path'
import getOrigin from '@/lib/hosting/get-origin'
import { InviteCardOG } from '@/components/og/InviteCardOG'
import { BASE_URL } from '@/constants/general.consts'
import { fetchPreviewBadge } from '@/components/og/preview-badge'
import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'

export const runtime = 'nodejs' //node.js instead of edge!

// loads a font once and keeps it cached in the module
const fontDir = path.join(process.cwd(), 'src', 'assets', 'fonts')
const getFont = async (file: string) => {
    try {
        return await fs.readFile(path.join(fontDir, file))
    } catch (err) {
        console.error(`Failed to load font "${file}":`, err)
        throw new Error(`Font file "${file}" could not be loaded`)
    }
}

// the brand masters are read from disk and inlined, so the card does not
// depend on a public/ copy being served
const brandDir = path.join(process.cwd(), 'src', 'assets', 'brand')
const getSvgDataUri = async (file: string) => {
    const svg = await fs.readFile(path.join(brandDir, file), 'utf-8')
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

export async function GET(req: NextRequest) {
    // grab the full origin (protocol + host + port)
    const origin = (await getOrigin()) || BASE_URL

    // fetch the two fonts and the wordmark in parallel
    let montserratMedium, montserratSemibold, wordmark
    try {
        ;[montserratMedium, montserratSemibold, wordmark] = await Promise.all([
            getFont('montserrat-medium.ttf'),
            getFont('montserrat-semibold.ttf'),
            getSvgDataUri('wordmark.svg'),
        ])
    } catch (err) {
        console.error('Error loading fonts for OG image:', err)
        return new NextResponse('Internal Server Error', { status: 500 })
    }

    const { searchParams } = new URL(req.url)
    const username = searchParams.get('username') || 'someone'
    const isInvite = searchParams.get('isInvite') || 'false'

    // create an object with all arrow SVG paths
    const arrowSrcs = {
        topLeft: `${origin}/arrows/top-left-arrows.svg`,
        topRight: `${origin}/arrows/top-right-arrow.svg`,
        bottomLeft: `${origin}/arrows/bottom-left-arrow.svg`,
        bottomRight: `${origin}/arrows/bottom-right-arrow.svg`,
        topRight2: `${origin}/arrows/top-right-arrow-2.svg`,
    }

    if (isInvite === 'true') {
        const badgeParam = searchParams.get('badge')
        // captures need the badge sticker without a live inviter, so dev and preview builds can read the
        // demo user's badges instead; DEV_TOOLS_ENABLED is false on a production build, which ignores the param
        const demoBadges = DEV_TOOLS_ENABLED && searchParams.get('demoBadges') === 'true'
        const previewBadge = await fetchPreviewBadge(
            username,
            badgeParam,
            demoBadges ? async () => (await import('@/constants/demo-data')).DEMO_USER.user.badges ?? [] : undefined
        )
        // a badge card reads live profile data, so it must not take next's year-long immutable cache;
        // a rejected or failed lookup is not cached at all. the plain card keeps today's caching.
        const badgeHeaders = badgeParam
            ? { 'Cache-Control': previewBadge ? 'public, max-age=300, s-maxage=300' : 'no-store' }
            : undefined
        return new ImageResponse(
            <InviteCardOG
                username={username}
                badge={
                    previewBadge ? { name: previewBadge.name, artSrc: `${origin}${previewBadge.artPath}` } : undefined
                }
                scribbleSrc={`${origin}/scribble.svg`}
                iconSrc={`${origin}/icons/peanut-icon.svg`}
                logoSrc={wordmark}
                arrowSrcs={arrowSrcs}
            />,
            {
                width: 1200,
                height: 630,
                ...(badgeHeaders ? { headers: badgeHeaders } : {}),
                fonts: [
                    { name: 'Montserrat Medium', data: montserratMedium, style: 'normal' },
                    { name: 'Montserrat SemiBold', data: montserratSemibold, style: 'normal' },
                ],
            }
        )
    }

    // every other card is drawn by the sealed generator, /api/og/[audience]
    return new ImageResponse(<div style={{}}>Peanut</div>, {
        width: 1200,
        height: 630,
        fonts: [{ name: 'Montserrat', data: montserratMedium, style: 'normal' }],
    })
}
