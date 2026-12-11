import { cut, TITLE_MAX } from '../format'
import type { CardLocale, CardResult, SubjectOf } from '../types'
import { inviteCard } from './invite'

/**
 * Creator links (/c/<username>). I2 when the creator has a card of their own;
 * otherwise I1 with the creator as the inviter. The card speaks the page's
 * language (landing-page rule, ruling 5). The creator's lines come in the
 * subject, from link-preview.ts in the creator pages feature. Plan section 2.5.
 */
export function creatorCard(subject: SubjectOf<'creator'>, locale: CardLocale): CardResult {
    if (!subject.card) return inviteCard({ kind: 'invite', inviter: { name: subject.username } }, locale)
    const { title: pageTitle, art, line, cta } = subject.card
    const title = cut(pageTitle, TITLE_MAX)
    return {
        spec: { v: 1, audience: 'page', locale, alt: title, t: 'creator', art, line, cta },
        title,
        description: line,
        ogType: 'website',
    }
}
