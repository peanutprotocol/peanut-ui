import { cut, knerdFit, TITLE_MAX } from '../format'
import { canDrawPage } from '../language'
import { artFor, COMPARE_LEFT, flagFor, pageTypeOf } from '../page-types'
import { resolveCardStrings } from '../strings'
import type { CardLocale, CardResult, CardSpec, SubjectOf } from '../types'
import { defaultCard } from './default'

/*
 * Page cards, the headline family H1-H10 (plan section 2.3): a public page's
 * own headline, split around the name it is about, on the ground and art of
 * its page type. The helper still owns the page's title and description; the
 * card only draws them.
 */

// "| Peanut", "— Peanut", "| Ayuda Peanut", "| Ajuda Peanut" at the end (bug 14)
const BRAND_SUFFIX = /\s*[|—–-]\s*(Ajuda |Ayuda )?Peanut\s*$/
const NUMBER = /^[+-]?[\d.,]+\s?[KMB%]?$/
/** Below this Knerd size a kicker reads as small print: the card falls back to the plain title */
export const MIN_KICKER_SIZE = 90
const LINE_MAX = 90
const TITLE_TEXT_MAX = 110

type Split = { pre?: string; kicker: string; line?: string }
// one template's own fields, without the envelope every card shares
type CardBody = CardSpec extends infer S
    ? S extends CardSpec
        ? Omit<S, 'v' | 'audience' | 'locale' | 'alt'>
        : never
    : never

export const stripBrand = (headline: string): string => headline.replace(BRAND_SUFFIX, '').trim()

// one character, lower case, without its accent: "Á" -> "a"
const foldChar = (ch: string): string => {
    const folded = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    return [...folded].length === 1 ? folded : ch.toLowerCase()
}
const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch)

/**
 * The split rule: when the entity occurs in the headline as whole words
 * (case and accents ignored), the text before it is the pre-label, the entity
 * in capitals the kicker, and the text after it (leading ": — – -" dropped,
 * a leading "(2026)" unwrapped, first letter in capitals) the line.
 */
export function splitHeadline(headline: string, entity: string | undefined): Split | null {
    const name = entity?.trim()
    if (!name) return null
    const chars = [...headline]
    const folded = chars.map(foldChar)
    const target = [...name].map(foldChar)
    for (let i = 0; i + target.length <= chars.length; i++) {
        if (target.some((ch, j) => folded[i + j] !== ch)) continue
        if (isWordChar(chars[i - 1]) || isWordChar(chars[i + target.length])) continue
        const pre = chars.slice(0, i).join('').trim()
        const rest = chars
            .slice(i + target.length)
            .join('')
            .replace(/^\s*\(([^()]*)\)/, '$1')
            .replace(/^[\s:—–-]+/, '')
            .trim()
        return {
            pre: pre || undefined,
            kicker: chars
                .slice(i, i + target.length)
                .join('')
                .toUpperCase(),
            line: rest ? rest[0].toUpperCase() + rest.slice(1) : undefined,
        }
    }
    return null
}

export function pageCard(subject: SubjectOf<'page'>, locale: CardLocale): CardResult {
    const { title, description } = subject
    if (!canDrawPage(subject.locale, subject.headline))
        return defaultCard({ kind: 'default', title, description }, locale)
    const { locale: cardLocale, strings } = resolveCardStrings('page', locale)
    const page = strings.card
    const type = pageTypeOf(subject.canonical)
    const input = subject.card ?? {}
    const headline = stripBrand(subject.headline)
    const footer = strings.common.footer
    const chip = input.chip ?? (type.chip ? page.chip[type.chip] : '')
    const fallback = input.line ?? subject.subline

    // fixed hub copy, else the page's own kicker, else the split rule
    const words: Split | null = type.hubCopy
        ? page.hub[type.hubCopy]
        : input.kicker
          ? { pre: input.pre, kicker: input.kicker, line: fallback }
          : splitHeadline(headline, input.entity)
    const line = words?.line ? cut(words.line, LINE_MAX) : fallback ? cut(fallback, LINE_MAX) : undefined
    const plain = { t: 'plain', ground: type.ground, title: cut(headline, TITLE_TEXT_MAX), footer } as const

    const card = (): CardBody => {
        if (type.type === 'help') return { t: 'help', chip, title: cut(headline, TITLE_TEXT_MAX), footer }
        if (!words || type.type === 'status') return plain
        const { pre, kicker } = words
        if (NUMBER.test(kicker)) {
            return { t: 'number', chip, number: kicker, line: line ?? '', flag: flagFor(input.entity), footer }
        }
        if (type.type === 'compare') {
            const size = Math.min(knerdFit(COMPARE_LEFT, 540, 150), knerdFit(kicker, 460, 150))
            return size < MIN_KICKER_SIZE
                ? plain
                : { t: 'compare', chip, left: COMPARE_LEFT, vs: page.vs, right: kicker, line: line ?? '', footer }
        }
        const photo = input.photo ?? type.photo
        if (type.type === 'story' && photo) {
            return knerdFit(kicker, 680, 190) < MIN_KICKER_SIZE
                ? plain
                : { t: 'story', chip, kicker, line: line ?? '', photo, footer }
        }
        const size = knerdFit(kicker, 730, type.ksize)
        if (size < MIN_KICKER_SIZE) return plain
        const art = input.art ? artFor(input.art) : type.art
        return { t: 'headline', ground: type.ground, chip, pre, kicker, size, line, art, footer }
    }

    return {
        spec: { v: 1, audience: 'page', locale: cardLocale, alt: cut(title, TITLE_MAX), ...card() } as CardSpec,
        title,
        description,
        ogType: 'website',
    }
}
