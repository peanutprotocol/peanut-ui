import { resolveCardStrings } from '../strings'
import { cut, TITLE_MAX } from '../format'
import type { CardLocale, CardResult, SubjectOf } from '../types'

const SITE_NAME = 'Peanut'

/**
 * D-A, the site default (ruling 1): two Knerd lockups and the big mascot. Also
 * the card of every page without its own, and of every unreadable link.
 */
export function defaultCard(subject: SubjectOf<'default'>, locale: CardLocale): CardResult {
    const { locale: cardLocale, strings } = resolveCardStrings('default', locale)
    const { pair1, pair2 } = strings.card
    const title = subject.title ?? SITE_NAME
    return {
        spec: {
            v: 1,
            audience: 'page',
            locale: cardLocale,
            alt: cut(title, TITLE_MAX),
            t: 'default',
            lines: [
                { label: pair1.label, word: pair1.word },
                { label: pair2.label, word: pair2.word },
            ],
        },
        title,
        description: subject.description ?? strings.common.footer,
        ogType: 'website',
    }
}

/** Every link whose lookup failed, timed out or returned an unknown state */
export const unreadableCard = (): CardResult => defaultCard({ kind: 'default' }, 'en')
