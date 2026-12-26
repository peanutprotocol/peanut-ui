import { resolveCardStrings } from '../strings'
import { cut, formatCardDate, knerdFit, TITLE_MAX } from '../format'
import { canDrawPage } from '../language'
import type { ArtKey } from '../render/art'
import type { CardResult, CardLocale, Ground, SubjectOf } from '../types'
import { defaultCard } from './default'

/*
 * B-A, every blog post (ruling 3): a tilted Knerd kicker, the post title, art
 * and a black footer with date and author. Plan: mono
 * projects/social-previews/architecture.md, section 2.4.
 */

type TagLook = { ground: Ground; art: ArtKey }

// ground and art follow the post's first tag
const TAG_LOOKS: Record<string, TagLook> = {
    earn: { ground: 'yellow', art: 'coin-usd-face' },
    rewards: { ground: 'sky', art: 'phone-buddy' },
    brazil: { ground: 'green', art: 'br-tucano' },
    card: { ground: 'sky', art: 'peanut-card-hand' },
}
const OTHER_TAG: TagLook = { ground: 'pink', art: 'peanut-waving-hello' }

/** Longest kicker a card draws (the content rule for og_kicker) */
export const KICKER_MAX_CHARS = 12
/** The kicker box: fitted to this width, at most this size */
export const KICKER_WIDTH = 740
export const KICKER_MAX_PX = 200
// below this size the kicker no longer reads as the card's main line
const KICKER_MIN_PX = 90
// blog titles are under 50 characters today; the template also clips at the footer
const BLOG_TITLE_MAX = 100

type TagWords = Record<string, { kicker: string }>

/**
 * The frontmatter og_kicker, else the first tag: its word for the locale when
 * the catalog has one, else the tag itself with hyphens as spaces. Left out
 * when there is none, or it is too long to stay the card's main line.
 */
export function blogKicker(subject: SubjectOf<'blog'>, tagWords: TagWords): string | undefined {
    const tag = subject.firstTag?.trim().toLowerCase()
    const word = subject.kicker?.trim() || (tag && (tagWords[tag]?.kicker ?? tag.replace(/-+/g, ' ')))
    const kicker = word?.replace(/\s+/g, ' ').toUpperCase()
    if (!kicker || [...kicker].length > KICKER_MAX_CHARS) return undefined
    return knerdFit(kicker, KICKER_WIDTH, KICKER_MAX_PX) < KICKER_MIN_PX ? undefined : kicker
}

const capitalized = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

export function blogCard(subject: SubjectOf<'blog'>, locale: CardLocale): CardResult {
    const { locale: cardLocale, strings } = resolveCardStrings('blog', locale)
    const look = TAG_LOOKS[subject.firstTag?.trim().toLowerCase() ?? ''] ?? OTHER_TAG
    const author = capitalized(subject.author.trim())
    const date = formatCardDate(subject.date, strings.common.monthsShort)
    const title = `${subject.title} | Peanut`
    const article = {
        ...(date ? { publishedTime: new Date(subject.date).toISOString() } : {}),
        authors: [author],
    }
    if (!canDrawPage(subject.locale, subject.title)) {
        const { spec } = defaultCard({ kind: 'default', title }, locale)
        return { spec, title, description: subject.description, ogType: 'article', article }
    }
    return {
        spec: {
            v: 1,
            audience: 'page',
            locale: cardLocale,
            alt: cut(title, TITLE_MAX),
            t: 'blog',
            ground: look.ground,
            chip: strings.card.chip,
            kicker: blogKicker(subject, strings.card.tags),
            title: cut(subject.title, BLOG_TITLE_MAX),
            art: look.art,
            meta: date ? `${date} · ${author}` : author,
        },
        title,
        description: subject.description,
        ogType: 'article',
        article,
    }
}
