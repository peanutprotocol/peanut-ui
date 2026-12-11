import { blogCard } from './blog'
import { appCard } from './app'
import { creatorCard } from './creator'
import { defaultCard, unreadableCard } from './default'
import { pageCard } from './page'
import { profileCard } from './profile'
import { inviteCard } from './invite'
import { merchantCard } from './merchant'
import { claimCard } from './claim'
import { receiptCard } from './receipt'
import { requestCard } from './request'
import type { CardLocale, CardResult, SubjectKind, SubjectOf } from '../types'

export type CardBuilder<K extends SubjectKind> = (subject: SubjectOf<K>, locale: CardLocale) => CardResult

/**
 * One line per subject kind. Each card PR adds its kind; a kind without a line
 * gets the English site default, like an unreadable link.
 */
export const KIND_BUILDERS: { [K in SubjectKind]?: CardBuilder<K> } = {
    default: defaultCard,
    blog: blogCard,
    unreadable: unreadableCard,
    page: pageCard,
    app: appCard,
    profile: profileCard,
    invite: inviteCard,
    creator: creatorCard,
    merchant: merchantCard,
    claim: claimCard,
    receipt: receiptCard,
    request: requestCard,
}
