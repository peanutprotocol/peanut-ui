import type { ArtKey } from './render/art'
import type { Ground, HeadlineArt } from './types'

/*
 * Page type by canonical path: which headline template, ground, chip and art
 * a page card gets. Plan: mono projects/social-previews/architecture.md,
 * section 2.3 (page types table). Chips are catalog keys (socialPreview.page.chip);
 * feature pages bring their own chip.
 */

/** The compare card's own word, drawn opposite the competitor (H4) */
export const COMPARE_LEFT = 'PEANUT'

export type ChipKey =
    | 'country'
    | 'send'
    | 'receive'
    | 'payWith'
    | 'deposit'
    | 'withdraw'
    | 'compare'
    | 'useCase'
    | 'story'
    | 'help'
    | 'hub'
    | 'pricing'
    | 'networks'

/** Hubs whose card copy is fixed in the catalog (socialPreview.page.hub) */
export type HubCopyKey = 'content' | 'help' | 'stories'

export type PageType = {
    type:
        | 'country'
        | 'send'
        | 'receive'
        | 'pay-with'
        | 'deposit'
        | 'withdraw'
        | 'compare'
        | 'feature'
        | 'use-case'
        | 'story'
        | 'help'
        | 'hub'
        | 'pricing'
        | 'status'
        | 'other'
    ground: Ground
    chip?: ChipKey
    /** the largest Knerd size of the kicker (the mock's ksize) */
    ksize: number
    art?: HeadlineArt
    photo?: ArtKey
    hubCopy?: HubCopyKey
}

// Country art exists for these four only; other countries get none (plan 2.3)
const COUNTRY_STICKER: Record<string, { sticker: ArtKey; flag?: ArtKey }> = {
    argentina: { sticker: 'ar-mate', flag: 'flag-ar' },
    brazil: { sticker: 'br-tucano', flag: 'flag-br' },
    colombia: { sticker: 'co-arepa' },
    mexico: { sticker: 'mx-taco' },
}

// Yape has no logo art: no disc
const PAYMENT_LOGO: Record<string, ArtKey> = { mercadopago: 'mercado-pago', pix: 'pix' }

const walking: HeadlineArt = { kind: 'single', art: 'peanut-walking' }

const STORY_PHOTO: Record<string, ArtKey> = { lynn: 'story-lynn', mei: 'story-mei' }

// a country named on a number card (H6), in any card language
const FLAG_BY_NAME: Record<string, ArtKey> = { argentina: 'flag-ar', brazil: 'flag-br', brasil: 'flag-br' }

const countryArt = (slug: string | undefined): HeadlineArt | undefined => {
    const art = slug ? COUNTRY_STICKER[slug] : undefined
    return art && { kind: 'sticker-flag', ...art }
}

/** A flag for a country name, for the number card (H6) */
export const flagFor = (name: string | undefined): ArtKey | undefined =>
    name ? FLAG_BY_NAME[name.trim().toLowerCase()] : undefined

/**
 * The art a feature page names, placed by what it is: a payment logo goes in
 * the disc (H3), a country sticker comes with its flag (H1), anything else is
 * one image (H5).
 */
export function artFor(key: ArtKey): HeadlineArt {
    if (Object.values(PAYMENT_LOGO).includes(key)) return { kind: 'disc', logo: key }
    const country = Object.values(COUNTRY_STICKER).find(({ sticker }) => sticker === key)
    if (country) return { kind: 'sticker-flag', ...country }
    return { kind: 'single', art: key }
}

const PAGE = (type: PageType['type'], ground: Ground, chip?: ChipKey, rest: Partial<PageType> = {}): PageType => ({
    type,
    ground,
    chip,
    ksize: 150,
    ...rest,
})

// /en, /es-419, /es-ar, /pt-br, /zh-hans
const LOCALE_PREFIX = /^\/(en|es-419|es-ar|pt-br|zh-hans)(?=\/|$)/i

/** The page type of a canonical path ('/es-ar/argentina') or URL. */
export function pageTypeOf(canonical: string | undefined): PageType {
    const path = canonical ? new URL(canonical, 'https://peanut.me').pathname.replace(/\/+$/, '') : ''
    const localized = LOCALE_PREFIX.test(path)
    const parts = path.replace(LOCALE_PREFIX, '').split('/').filter(Boolean)
    const [section, a, b, c] = parts

    if (!localized) {
        // star landing pages and the English tools have no locale prefix
        const feature = ['peanut-card', 'us-europe-accounts', 'request-links', 'self-custody', 'qr-payments', 'tools']
        return feature.includes(section) ? PAGE('feature', 'pink', undefined, { ksize: 132 }) : PAGE('other', 'pink')
    }
    switch (section) {
        case 'send-money-to':
            return PAGE('send', 'green', 'send', { art: countryArt(a) })
        case 'send-money-from':
            // /send-money-from/<from>/to/<to>: the destination's art
            return PAGE('send', 'green', 'send', { art: b === 'to' ? countryArt(c) : undefined })
        case 'receive-money-from':
            return PAGE('receive', 'green', 'receive', { art: countryArt(a) })
        case 'pay-with': {
            const logo = a ? PAYMENT_LOGO[a] : undefined
            return PAGE('pay-with', 'yellow', 'payWith', { art: logo && { kind: 'disc', logo } })
        }
        case 'deposit':
            return PAGE('deposit', 'yellow', 'deposit')
        case 'withdraw':
            return PAGE('withdraw', 'yellow', 'withdraw')
        case 'compare':
            return PAGE('compare', 'cream', 'compare')
        case 'use-cases':
            return PAGE('use-case', 'pink', 'useCase', { art: { kind: 'single', art: 'phone-buddy' } })
        case 'stories':
            return a
                ? PAGE('story', 'yellow', 'story', { photo: STORY_PHOTO[a] })
                : PAGE('hub', 'sky', 'hub', { ksize: 170, hubCopy: 'stories', art: walking })
        case 'help':
            return a
                ? PAGE('help', 'cream', 'help')
                : PAGE('hub', 'sky', 'hub', { ksize: 170, hubCopy: 'help', art: walking })
        case 'content':
            return PAGE('hub', 'sky', 'hub', { ksize: 170, hubCopy: a ? undefined : 'content', art: walking })
        case 'pricing':
            return PAGE('pricing', 'pink', 'pricing')
        case 'supported-networks':
            return PAGE('pricing', 'pink', 'networks')
        case 'status':
            return PAGE('status', 'pink')
        case 'tools':
            return PAGE('feature', 'pink', undefined, { ksize: 132 })
        case undefined:
            return PAGE('other', 'pink')
        default:
            // /[locale]/[country]: every other single segment is a country hub
            return parts.length === 1
                ? PAGE('country', 'pink', 'country', { art: countryArt(section) })
                : PAGE('other', 'pink')
    }
}
