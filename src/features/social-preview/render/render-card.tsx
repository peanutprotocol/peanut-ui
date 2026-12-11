import type { ReactElement } from 'react'
import { ImageResponse } from 'next/og'
import sharp from 'sharp'
import { CARD_HEIGHT, CARD_WIDTH } from '../social-preview'
import type { CardSpec } from '../types'
import { cardFonts } from './fonts'
import { AppCard } from './templates/app'
import { CompareCard } from './templates/compare'
import { BlogCard } from './templates/blog'
import { BadgeCard } from './templates/badge'
import { CreatorCard } from './templates/creator'
import { DefaultCard } from './templates/default'
import { HeadlineCard } from './templates/headline'
import { HelpCard } from './templates/help'
import { NumberCard } from './templates/number'
import { PlainCard } from './templates/plain'
import { StoryCard } from './templates/story'
import { ProfileCard } from './templates/profile'
import { BadgeCard } from './templates/badge'
import { InviteCard } from './templates/invite'
import { MerchantCard } from './templates/merchant'
import { ClaimCard } from './templates/claim'
import { ClosedCard } from './templates/closed'
import { ReceiptCard } from './templates/receipt'
import { RequestCard } from './templates/request'
import { PotCard } from './templates/pot'

type Template = CardSpec['t']
type SpecOf<T extends Template> = Extract<CardSpec, { t: T }>

/** One renderer per template. Each card PR adds its template here. */
const TEMPLATES: { [T in Template]: (spec: SpecOf<T>) => ReactElement } = {
    default: (spec) => <DefaultCard spec={spec} />,
    headline: (spec) => <HeadlineCard spec={spec} />,
    compare: (spec) => <CompareCard spec={spec} />,
    number: (spec) => <NumberCard spec={spec} />,
    story: (spec) => <StoryCard spec={spec} />,
    help: (spec) => <HelpCard spec={spec} />,
    plain: (spec) => <PlainCard spec={spec} />,
    blog: (spec) => <BlogCard spec={spec} />,
    app: (spec) => <AppCard spec={spec} />,
    profile: (spec) => <ProfileCard spec={spec} />,
    invite: (spec) => <InviteCard spec={spec} />,
    badge: (spec) => <BadgeCard spec={spec} />,
    creator: (spec) => <CreatorCard spec={spec} />,
    merchant: (spec) => <MerchantCard spec={spec} />,
    claim: (spec) => <ClaimCard spec={spec} />,
    closed: (spec) => <ClosedCard spec={spec} />,
    receipt: (spec) => <ReceiptCard spec={spec} />,
    request: (spec) => <RequestCard spec={spec} />,
    pot: (spec) => <PotCard spec={spec} />,
}

export type CardFormat = 'png' | 'jpeg'

/** Flat cards are palette PNGs; photo cards (story, creator, merchant) are JPEGs. */
export const CARD_FORMAT: Record<Template, CardFormat> = {
    default: 'png',
    headline: 'png',
    compare: 'png',
    number: 'png',
    story: 'jpeg',
    help: 'png',
    plain: 'png',
    blog: 'png',
    app: 'png',
    profile: 'png',
    invite: 'png',
    badge: 'png',
    creator: 'jpeg',
    merchant: 'jpeg',
    claim: 'png',
    closed: 'png',
    receipt: 'png',
    request: 'png',
    pot: 'png',
}

/**
 * Satori's PNG is too big for WhatsApp (~300 KB; D-A was 316 KB), so every card
 * is re-encoded. Palette PNG shows no banding on the flat cards; JPEG keeps
 * photos small.
 */
export async function encodeCard(raw: Uint8Array, format: CardFormat): Promise<Uint8Array> {
    const image = sharp(raw)
    const encoded =
        format === 'png'
            ? await image.png({ palette: true, quality: 90, effort: 7 }).toBuffer()
            : await image.jpeg({ quality: 86, mozjpeg: true }).toBuffer()
    return new Uint8Array(encoded)
}

/** The element satori draws for a spec */
export const cardElement = (spec: CardSpec): ReactElement =>
    (TEMPLATES[spec.t] as (spec: CardSpec) => ReactElement)(spec)

/** Draws a card. Throws when satori or sharp fails; serve.ts answers with the default card. */
export async function renderCard(spec: CardSpec): Promise<Response> {
    const image = new ImageResponse(cardElement(spec), { width: CARD_WIDTH, height: CARD_HEIGHT, fonts: cardFonts() })
    const format = CARD_FORMAT[spec.t]
    const body = await encodeCard(new Uint8Array(await image.arrayBuffer()), format)
    return new Response(body as BodyInit, { headers: { 'Content-Type': `image/${format}` } })
}
