import { MERCHANTS } from '@/data/merchants'
import type { MerchantArtKey } from './types'

/*
 * Merchant card art (I3): the photos the merchant page itself shows, read from
 * src/data/merchants.ts so the card and the page never name different files.
 * Photo: the first polaroid satori can draw (JPEG or PNG, never AVIF or WebP).
 * Logo: the page's lockup logo. A merchant without one gets no disc.
 */

type Role = 'photo' | 'logo'

const DRAWABLE = /^\/merchants\/[a-z0-9-]+\/[A-Za-z0-9._-]+\.(jpe?g|png)$/

const drawable = (src?: string) => (src && DRAWABLE.test(src) ? `public${src}` : null)

/** The repo path of a merchant's photo or logo, or null when the card cannot draw one. hasOwn keeps prototype keys out. */
export function merchantArtFile(slug: string, role: Role): string | null {
    const merchant = Object.hasOwn(MERCHANTS, slug) ? MERCHANTS[slug] : null
    if (!merchant) return null
    if (role === 'logo') return drawable(merchant.branding?.logoSrc)
    return merchant.polaroids?.map((polaroid) => drawable(polaroid.src)).find((file) => file !== null) ?? null
}

/** The art keys the merchant card draws; a missing file leaves its key out */
export function merchantArt(slug: string): { photo?: MerchantArtKey; logo?: MerchantArtKey } {
    const keys: { photo?: MerchantArtKey; logo?: MerchantArtKey } = {}
    for (const role of ['photo', 'logo'] as const) {
        if (merchantArtFile(slug, role)) keys[role] = `merchant:${slug}:${role}`
    }
    return keys
}
