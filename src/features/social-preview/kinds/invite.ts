import { cardName, cut, printable, TITLE_MAX } from '../format'
import { fillIn, resolveCardStrings } from '../strings'
import type { BadgeArtKey, CardLocale, CardResult, InviteSpec, SubjectOf } from '../types'
import { unreadableCard } from './default'

// "Most Restaurants at Devconnect" is 30; the template shrinks, then cuts, to fit
const BADGE_NAME_MAX = 32

/**
 * Invite links. I1 by default; I4 when the link shares a badge the inviter
 * holds, with the plain invite inside it for when the art cannot be fetched. The card speaks the inviter's
 * language (ruling 2). Plan section 2.5.
 */
export function inviteCard(subject: SubjectOf<'invite'>, locale: CardLocale): CardResult {
    const name = cardName(subject.inviter)
    if (!name) return unreadableCard()
    const { locale: cardLocale, strings } = resolveCardStrings('invite', locale)
    const { intro, word, cta, title: titleLine } = strings.card
    const title = cut(fillIn(titleLine, { name }), TITLE_MAX)
    const spec: InviteSpec = {
        v: 1,
        audience: 'card',
        locale: cardLocale,
        alt: title,
        t: 'invite',
        intro: fillIn(intro, { name }),
        word,
        tagline: taglineOf(strings.common.footer),
        cta,
    }
    const badge = subject.badge
    const badgeName = badge ? cut(printable(badge.name), BADGE_NAME_MAX).replace(/\s+…$/, '…') : ''
    if (badge && badgeName) return badgeCard(name, badge.art, badgeName, locale, spec)
    return { spec, title, description: strings.common.footer, ogType: 'website' }
}

function badgeCard(
    name: string,
    badgeArt: BadgeArtKey,
    badgeName: string,
    locale: CardLocale,
    fallback: InviteSpec
): CardResult {
    const { locale: cardLocale, strings } = resolveCardStrings('badge', locale)
    const { kickerTop, kickerBottom, line, cta, title: titleLine, description } = strings.card
    const title = cut(fillIn(titleLine, { name, badge: badgeName }), TITLE_MAX)
    return {
        spec: {
            v: 1,
            audience: 'card',
            locale: cardLocale,
            alt: title,
            t: 'badge',
            badgeArt,
            kicker: [kickerTop, kickerBottom],
            badgeName,
            line: fillIn(line, { name }),
            cta,
            fallback,
        },
        title,
        description,
        ogType: 'website',
    }
}

/** The site line as I1 sets it, one sentence per line: "Get paid globally." / "Spend locally." */
export function taglineOf(footer: string): [string, string] {
    const [first, ...rest] = footer.split(/(?<=\.)\s+/)
    return [first, rest.join(' ')]
}
