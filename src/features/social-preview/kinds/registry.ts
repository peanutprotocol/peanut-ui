import { creatorCard } from './creator'
import { defaultCard, unreadableCard } from './default'
import { inviteCard } from './invite'
import { merchantCard } from './merchant'
import type { CardLocale, CardResult, SubjectKind, SubjectOf } from '../types'

export type CardBuilder<K extends SubjectKind> = (subject: SubjectOf<K>, locale: CardLocale) => CardResult

/**
 * One line per subject kind. Each card PR adds its kind; a kind without a line
 * gets the English site default, like an unreadable link.
 */
export const KIND_BUILDERS: { [K in SubjectKind]?: CardBuilder<K> } = {
    default: defaultCard,
    unreadable: unreadableCard,
    invite: inviteCard,
    creator: creatorCard,
    merchant: merchantCard,
}
