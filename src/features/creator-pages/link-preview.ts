import type { PreviewSubject } from '@/features/social-preview/types'
import type { FullSiteLocale } from '@/i18n/types'
import { creatorPageExperiment } from './experiments'

/**
 * The link-preview subject of a creator page (/c/<username>), for the social
 * preview generator. No API read: creators live in the static registry, and
 * only web-only code may read it, so this loader lives here, not in
 * src/features/social-preview/subjects. The language is the page's
 * (creatorPageLocale, the landing-page rule; ruling 5), so a crawler gets
 * English. A username without a creator page is unreadable: its route
 * redirects to the invite.
 */
export function loadCreatorSubject(username: string, locale: FullSiteLocale): PreviewSubject {
    const experiment = creatorPageExperiment(username)
    if (!experiment) return { kind: 'unreadable' }
    const { card } = experiment
    return {
        kind: 'creator',
        username,
        locale,
        ...(card
            ? {
                  card: {
                      title: experiment.title[locale],
                      art: card.art,
                      line: card.line[locale],
                      cta: card.cta[locale],
                  },
              }
            : {}),
    }
}
