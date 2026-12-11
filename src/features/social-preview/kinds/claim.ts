import { fillIn, resolveCardStrings } from '../strings'
import { cardName, cut, formatAmount, formatCardDate, TITLE_MAX } from '../format'
import type { CardLocale, CardResult, SubjectOf } from '../types'
import { defaultCard, unreadableCard } from './default'

/**
 * Send links (/claim). Open: M3, the amount for the receiver. Claimed: M4, the
 * link is spent, with no amount (bug 6). Cancelled: the same closed card with
 * its own title. The card speaks the sender's language (ruling 2). A link in a
 * token that is no USD stablecoin gets the site default (plan 2.1, 3.2).
 */
export function claimCard(subject: SubjectOf<'claim'>, locale: CardLocale): CardResult {
    const name = cardName(subject.sender)
    if (!name) return unreadableCard()
    if (subject.status !== 'open') return closedClaimCard(subject, name, locale)
    if (subject.amount?.currency !== 'USD') return defaultCard({ kind: 'default' }, locale)

    const { locale: cardLocale, strings } = resolveCardStrings('claim', locale)
    const { kicker, intro, cta, title: titleLine } = strings.card
    const amount = formatAmount(subject.amount, cardLocale)
    const title = cut(fillIn(titleLine, { name, amount }), TITLE_MAX)
    return {
        spec: {
            v: 1,
            audience: 'card',
            locale: cardLocale,
            alt: title,
            t: 'claim',
            kicker,
            intro: fillIn(intro, { name }),
            amount,
            cta,
        },
        title,
        description: `${cta}.`,
        ogType: 'website',
    }
}

function closedClaimCard(subject: SubjectOf<'claim'>, name: string, locale: CardLocale): CardResult {
    const { locale: cardLocale, strings } = resolveCardStrings('claimClosed', locale)
    const { claimedTitle, cancelledTitle, sentOn, sentBy } = strings.card
    const date = subject.sentOn ? formatCardDate(subject.sentOn, strings.common.monthsShort) : null
    // a cancelled link was never collected: it names the sender, not the day
    const line = subject.status === 'claimed' && date ? fillIn(sentOn, { name, day: date }) : fillIn(sentBy, { name })
    const title = subject.status === 'claimed' ? claimedTitle : cancelledTitle
    return {
        spec: {
            v: 1,
            audience: 'card',
            locale: cardLocale,
            alt: cut(title, TITLE_MAX),
            t: 'closed',
            title,
            line,
            cta: strings.common.openPeanut,
        },
        title: cut(title, TITLE_MAX),
        description: line,
        ogType: 'website',
    }
}
