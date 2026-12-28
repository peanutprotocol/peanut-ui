import { KIND_BUILDERS, type CardBuilder } from './kinds/registry'
import { unreadableCard } from './kinds/default'
import type { CardLocale, CardResult, PreviewSubject } from './types'

/** The card, title and description for a subject in the resolved language. */
export function cardFor(subject: PreviewSubject, locale: CardLocale): CardResult {
    const build = KIND_BUILDERS[subject.kind] as CardBuilder<PreviewSubject['kind']> | undefined
    return build ? build(subject, locale) : unreadableCard()
}
