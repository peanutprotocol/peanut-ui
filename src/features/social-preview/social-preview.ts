import { cardFor } from './card-for'
import { resolveCardLocale } from './language'
import { sealCard } from './seal'
import type { CardSpec, PreviewSubject, SocialPreview } from './types'

export const CARD_WIDTH = 1200
export const CARD_HEIGHT = 630

/**
 * Title, description, Open Graph and Twitter tags for one link, from one
 * sealed card. Synchronous and pure: loaders do the lookups first.
 *
 * openGraph and twitter always come together: Next merges metadata key by key,
 * so a page with only openGraph would keep the root layout's Twitter image.
 * The image address is relative; the root layout's metadataBase resolves it.
 */
export function socialPreview(subject: PreviewSubject): SocialPreview {
    const { spec, title, description, ogType, article } = cardFor(subject, resolveCardLocale(subject))
    const url = cardImageUrl(spec)
    return {
        title,
        description,
        openGraph: {
            type: ogType,
            title,
            description,
            siteName: 'Peanut',
            images: [{ url, width: CARD_WIDTH, height: CARD_HEIGHT, alt: spec.alt }],
            ...article,
        },
        twitter: {
            card: 'summary_large_image',
            site: '@joinpeanut',
            creator: '@joinpeanut',
            title,
            description,
            images: [{ url, alt: spec.alt }],
        },
    }
}

/** The card's image address, relative: /api/og/<audience>?t=<sealed spec> */
export const cardImageUrl = (spec: CardSpec): string => `/api/og/${spec.audience}?t=${sealCard(spec)}`
