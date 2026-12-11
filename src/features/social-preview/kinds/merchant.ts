import { MERCHANTS } from '@/data/merchants'
import type { ArtKey } from '../render/art'
import { cut, TITLE_MAX } from '../format'
import type { CardResult, SubjectOf } from '../types'
import { unreadableCard } from './default'

// Merchant pages are English, so the card is too: constants, not catalog keys (plan section 3.1)
const LINE = 'Pay here with Peanut'
const WORD = 'PEANUT'

/** Each merchant's committed photo and logo (render/art.ts); a merchant without a row gets the plain pink card. */
const MERCHANT_ART: Readonly<Record<string, { photo?: ArtKey; logo?: ArtKey }>> = {
    stain: { photo: 'merchant:stain:photo', logo: 'merchant:stain:logo' },
    badigitalnomads: { photo: 'merchant:badigitalnomads:photo' },
}

/**
 * Merchant pages (/m/<slug>): I3, the merchant's name "× PEANUT" beside their
 * photo. Title "{merchant} × Peanut" (bug 17), description the page's own.
 * Plan section 2.5.
 */
export function merchantCard(subject: SubjectOf<'merchant'>): CardResult {
    // hasOwn: a slug such as `constructor` must not resolve to an Object.prototype member
    const merchant = Object.hasOwn(MERCHANTS, subject.slug) ? MERCHANTS[subject.slug] : null
    if (!merchant) return unreadableCard()
    const title = cut(`${merchant.name} × Peanut`, TITLE_MAX)
    const art = Object.hasOwn(MERCHANT_ART, subject.slug) ? MERCHANT_ART[subject.slug] : {}
    return {
        spec: {
            v: 1,
            audience: 'page',
            locale: 'en',
            alt: title,
            t: 'merchant',
            name: merchant.name,
            word: WORD,
            ...art,
            line: LINE,
        },
        title,
        description: merchant.metaDescription,
        ogType: 'website',
    }
}
