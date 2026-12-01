import { promises as fs } from 'fs'
import path from 'path'
import { ImageResponse } from 'next/og'
import { NextResponse } from 'next/server'
import sharp from 'sharp'
import { CreatorLinkPreviewCard } from '@/features/creator-pages/CreatorLinkPreviewCard'
import { creatorLinkPreview } from '@/features/creator-pages/link-preview'
import { creatorUsernameFromSegment } from '@/features/creator-pages/route-username'

export const runtime = 'nodejs'

// Read from disk, not fetched from the site: a Vercel preview answers its own fetches with a login wall.
// The files are listed in next.config.js outputFileTracingIncludes.
const read = (...parts: string[]) => fs.readFile(path.join(process.cwd(), ...parts))
const dataUri = (bytes: Buffer, type: string) => `data:${type};base64,${bytes.toString('base64')}`

/**
 * The link-preview image of /c/<username>: the same bytes for every variant, visitor and crawler.
 * Under /c/ and not /api/: robots.txt disallows /api/ for most crawlers.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ username: string }> }) {
    const username = creatorUsernameFromSegment((await params).username)
    const preview = username && creatorLinkPreview(username)
    if (!username || !preview) return new NextResponse('Not found', { status: 404 })

    const [extraBold, black, lockup, portrait, name] = await Promise.all([
        read('src', 'assets', 'fonts', 'roboto-flex-800.ttf'),
        read('src', 'assets', 'fonts', 'roboto-flex-900.ttf'),
        read('src', 'assets', 'brand', 'logo-lockup.svg'),
        read('public', 'creator-pages', username, preview.portrait),
        read('public', 'creator-pages', username, preview.name),
    ])

    const png = new ImageResponse(
        <CreatorLinkPreviewCard
            kicker={preview.kicker}
            headline={preview.headline}
            lockupSrc={dataUri(lockup, 'image/svg+xml')}
            portraitSrc={dataUri(portrait, 'image/png')}
            nameSrc={dataUri(name, 'image/png')}
        />,
        {
            width: 1200,
            height: 630,
            fonts: [
                { name: 'Roboto Flex', data: extraBold, weight: 800, style: 'normal' },
                { name: 'Roboto Flex', data: black, weight: 900, style: 'normal' },
            ],
        }
    )
    // The photo makes the PNG about 460 kB. WhatsApp drops preview images over about 300 kB, so the
    // card is sent as a JPEG of about 70 kB.
    const jpeg = await sharp(Buffer.from(await png.arrayBuffer()))
        .jpeg({ quality: 85, mozjpeg: true })
        .toBuffer()
    return new NextResponse(new Uint8Array(jpeg), {
        headers: {
            'Content-Type': 'image/jpeg',
            // Not next/og's year-long `immutable`: a changed card reaches new unfurls within a day.
            'Cache-Control': 'public, max-age=86400',
        },
    })
}
