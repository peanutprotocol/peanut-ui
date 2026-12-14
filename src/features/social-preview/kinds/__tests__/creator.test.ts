/** @jest-environment node */
import { FIXTURES } from '../../fixtures'
import { resolveCardLocale } from '../../language'
import { socialPreview } from '../../social-preview'
import type { CardLocale, CardSpec, SubjectOf } from '../../types'
import { creatorCard } from '../creator'

const fixture = (id: string) => FIXTURES.find((f) => f.id === id)!.subject as SubjectOf<'creator'>
const specOf = <T extends CardSpec['t']>(spec: CardSpec, t: T) => {
    expect(spec.t).toBe(t)
    return spec as Extract<CardSpec, { t: T }>
}

describe('I2 creator card', () => {
    it.each<[string, CardLocale]>([
        ['I2.en', 'en'],
        ['I2.es-419', 'es-419'],
        ['I2', 'es-AR'],
        ['I2.pt-BR', 'pt-BR'],
    ])('%s speaks the page language %s', (id, locale) => {
        const subject = fixture(id)
        const result = creatorCard(subject, resolveCardLocale(subject))
        const spec = specOf(result.spec, 'creator')
        const { title, art, line, cta } = subject.card!

        expect(spec).toEqual({ v: 1, audience: 'page', locale, alt: title, t: 'creator', art, line, cta })
        expect(result).toMatchObject({ title, description: line, ogType: 'website' })
    })

    it('shows I1 with the creator as the inviter when the creator has no card', () => {
        const subject: SubjectOf<'creator'> = { kind: 'creator', username: 'squirrel', locale: 'es-ar' }
        const result = creatorCard(subject, resolveCardLocale(subject))

        expect(result.spec).toMatchObject({
            t: 'invite',
            audience: 'card',
            locale: 'es-AR',
            intro: 'squirrel te invita a',
        })
        expect(result.title).toBe('squirrel te invita a Peanut')
    })

    it('gives a public page card, its title and description the creator’s', () => {
        const preview = socialPreview(fixture('I2'))
        const [image] = preview.openGraph?.images as Array<{ url: string; alt: string }>

        expect(preview.title).toBe('Invitación de Nita')
        expect(preview.description).toBe('Yo cobro del exterior con Peanut.')
        expect(image.url).toMatch(/^\/api\/og\/page\?t=/)
        expect(image.alt).toBe('Invitación de Nita')
    })
})
