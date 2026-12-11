import { fillIn, resolveCardStrings } from '../strings'
import { cardName, cut, TITLE_MAX } from '../format'
import type { CardLocale, CardResult, SubjectOf } from '../types'
import { unreadableCard } from './default'

/**
 * P, a person's profile link (/<username>, /send/<username>,
 * /request/<username>): the card kept from before the sweep, in the profile
 * owner's language. A person card: noindex, cached a day.
 */
export function profileCard(subject: SubjectOf<'profile'>, locale: CardLocale): CardResult {
    const name = cardName(subject.person)
    if (!name) return unreadableCard()
    const { locale: cardLocale, strings } = resolveCardStrings('profile', locale)
    const { lead, with: withLine, title: titleLine, description } = strings.card
    const title = cut(fillIn(titleLine, { name }), TITLE_MAX)
    return {
        spec: { v: 1, audience: 'card', locale: cardLocale, alt: title, t: 'profile', lead, name, with: withLine },
        title,
        description: fillIn(description, { name }),
        ogType: 'website',
    }
}
