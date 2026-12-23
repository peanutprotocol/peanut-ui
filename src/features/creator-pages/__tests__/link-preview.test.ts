/** @jest-environment node */
import { lineCount, textWidth } from '@/features/social-preview/format'
import { FIXTURES } from '@/features/social-preview/fixtures'
import { FULL_SITE_LOCALES, type FullSiteLocale } from '@/i18n/types'
import { CREATOR_PAGE_EXPERIMENTS } from '../experiments'
import { loadCreatorSubject } from '../link-preview'

describe('creator link-preview subject', () => {
    it('carries Nita’s card in the page language', () => {
        expect(loadCreatorSubject('juanacervio', 'es-ar')).toEqual({
            kind: 'creator',
            username: 'juanacervio',
            locale: 'es-ar',
            card: {
                title: 'Invitación de Nita',
                art: { paper: 'e1-paper', wordmark: 'e1-nita-wordmark', cutout: 'e1-nita-cutout' },
                line: 'Yo cobro del exterior con Peanut.',
                cta: 'Sumate con Nita',
            },
        })
    })

    it('carries no card for a creator page without one', () => {
        expect(loadCreatorSubject('squirrel', 'en')).toEqual({ kind: 'creator', username: 'squirrel', locale: 'en' })
    })

    it.each(['nobody', 'constructor'])('is unreadable for %s, who has no creator page', (username) => {
        expect(loadCreatorSubject(username, 'en')).toEqual({ kind: 'unreadable' })
    })

    it('matches the gallery fixtures, which cannot read the registry', () => {
        const creatorFixtures = FIXTURES.filter(({ subject }) => subject.kind === 'creator')
        expect(creatorFixtures.length).toBeGreaterThan(0)
        for (const { subject } of creatorFixtures) {
            if (subject.kind !== 'creator') continue
            expect(subject).toEqual(loadCreatorSubject(subject.username, subject.locale as FullSiteLocale))
        }
    })

    // the I2 template wraps the line at 480 px into three lines (down to 44 px) and grows the pill to its text
    it('fits every creator card line in three lines and every call to action in the panel', () => {
        for (const { card } of Object.values(CREATOR_PAGE_EXPERIMENTS)) {
            if (!card) continue
            for (const locale of FULL_SITE_LOCALES) {
                expect(lineCount('montserrat-800', card.line[locale], 480, 44)).toBeLessThanOrEqual(3)
                expect(textWidth('montserrat-800', card.cta[locale], 32) + 48).toBeLessThanOrEqual(500)
            }
        }
    })
})
