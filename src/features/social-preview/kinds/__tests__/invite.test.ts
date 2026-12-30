/** @jest-environment node */
import { cardFor } from '../../card-for'
import { FIXTURES } from '../../fixtures'
import { knerdWidth } from '../../format'
import { resolveCardLocale } from '../../language'
import { badgeKickerSize } from '../../render/templates/badge'
import { inviteWordSize } from '../../render/templates/invite'
import { CARD_LOCALES, type CardLocale, type CardSpec, type SubjectOf } from '../../types'
import { inviteCard, taglineOf } from '../invite'

const KONRAD = { name: 'konrad' }
const FOODIE = {
    code: 'MOST_RESTAURANTS_DEVCON',
    name: 'Foodie',
    art: 'badge:foodie.d2e84fe9da3a.svg',
} as const
const invite = (extra: Partial<SubjectOf<'invite'>> = {}): SubjectOf<'invite'> => ({
    kind: 'invite',
    inviter: KONRAD,
    ...extra,
})
const specOf = <T extends CardSpec['t']>(spec: CardSpec, t: T) => {
    expect(spec.t).toBe(t)
    return spec as Extract<CardSpec, { t: T }>
}

describe('I1 invite card', () => {
    it.each<[CardLocale, string, [string, string], string, string]>([
        [
            'en',
            'konrad invites you to',
            ['Get paid globally.', 'Spend locally.'],
            'Tap to join',
            'konrad invites you to Peanut',
        ],
        [
            'es-419',
            'konrad te invita a',
            ['Cobra del exterior.', 'Paga donde vives.'],
            'Toca para unirte',
            'konrad te invita a Peanut',
        ],
        [
            'es-AR',
            'konrad te invita a',
            ['Cobrá del exterior.', 'Pagá donde vivís.'],
            'Tocá para sumarte',
            'konrad te invita a Peanut',
        ],
        [
            'pt-BR',
            'konrad te convida para o',
            ['Receba do exterior.', 'Pague onde vive.'],
            'Toque para entrar',
            'konrad te convida para o Peanut',
        ],
    ])('speaks %s', (locale, intro, tagline, cta, title) => {
        const result = inviteCard(invite(), locale)
        const spec = specOf(result.spec, 'invite')

        expect(spec).toMatchObject({ audience: 'card', locale, intro, word: 'PEANUT', tagline, cta, alt: title })
        expect(result.title).toBe(title)
        expect(result.description).toBe(tagline.join(' '))
    })

    it('sets each language’s site line as two sentences', () => {
        expect(taglineOf('Get paid globally. Spend locally.')).toEqual(['Get paid globally.', 'Spend locally.'])
        for (const locale of CARD_LOCALES) {
            const { tagline } = specOf(inviteCard(invite(), locale).spec, 'invite')
            expect(tagline.every((line) => /\S\.$/.test(line))).toBe(true)
        }
    })

    it('prints a short address for an inviter without a name', () => {
        const spec = specOf(
            inviteCard(invite({ inviter: { address: '0x1234567890abcdef1234567890abcdef1234abcd' } }), 'en').spec,
            'invite'
        )
        expect(spec.intro).toBe('0x1234…abcd invites you to')
    })

    it('draws the site default when there is no one to name', () => {
        expect(inviteCard(invite({ inviter: { name: '🥜' } }), 'en').spec.t).toBe('default')
        expect(inviteCard(invite({ inviter: {} }), 'en').spec.t).toBe('default')
    })
})

describe('I4 badge card', () => {
    it.each<[CardLocale, [string, string], string, string, string, string]>([
        [
            'en',
            ['BADGE', 'UNLOCKED'],
            'konrad earned it on Peanut',
            'Get yours',
            'konrad unlocked Foodie on Peanut',
            'Join Peanut and get yours.',
        ],
        [
            'es-419',
            ['INSIGNIA', 'DESBLOQUEADA'],
            'konrad la ganó en Peanut',
            'Consigue la tuya',
            'konrad desbloqueó Foodie en Peanut',
            'Únete a Peanut y consigue la tuya.',
        ],
        [
            'es-AR',
            ['INSIGNIA', 'DESBLOQUEADA'],
            'konrad la ganó en Peanut',
            'Conseguí la tuya',
            'konrad desbloqueó Foodie en Peanut',
            'Sumate a Peanut y conseguí la tuya.',
        ],
        [
            'pt-BR',
            ['CONQUISTA', 'DESBLOQUEADA'],
            'konrad ganhou no Peanut',
            'Ganhe a sua',
            'konrad desbloqueou Foodie no Peanut',
            'Entre no Peanut e ganhe a sua.',
        ],
    ])('speaks %s', (locale, kicker, line, cta, title, description) => {
        const result = inviteCard(invite({ badge: FOODIE }), locale)
        const spec = specOf(result.spec, 'badge')

        expect(spec).toMatchObject({
            audience: 'card',
            locale,
            badgeArt: 'badge:foodie.d2e84fe9da3a.svg',
            kicker,
            badgeName: 'Foodie',
            line,
            cta,
        })
        expect(result.title).toBe(title)
        expect(result.description).toBe(description)
    })

    it('keeps the plain invite card for a name with nothing printable', () => {
        const badge = { ...FOODIE, name: '\u{1F37D}\u{FE0F}' }
        expect(inviteCard(invite({ badge }), 'en').spec.t).toBe('invite')
    })

    it('carries the plain invite card, for when the art cannot be fetched', () => {
        const spec = specOf(inviteCard(invite({ badge: FOODIE }), 'es-AR').spec, 'badge')
        expect(spec.fallback).toEqual(inviteCard(invite(), 'es-AR').spec)
    })

    it('cleans and cuts a long badge name', () => {
        const spec = specOf(
            inviteCard(
                invite({
                    badge: { ...FOODIE, name: 'Most Restaurants \u{1F37D}\u{FE0F} at Devconnect Buenos Aires 2025' },
                }),
                'en'
            ).spec,
            'badge'
        )
        expect(spec.badgeName).toBe('Most Restaurants at Devconnect…')
    })

    it('cuts a long title to 60 characters, as the alt text', () => {
        const result = inviteCard(
            invite({
                inviter: { name: 'maximilianoalejandro' },
                badge: { ...FOODIE, name: 'Most Restaurants at Devconnect Buenos Aires' },
            }),
            'es-AR'
        )
        expect(result.title).toHaveLength(60)
        expect(result.title).toMatch(/^maximilianoalej… desbloqueó Most Restaurants .*…$/)
        expect(result.spec.alt).toBe(result.title)
    })

    it('keeps English at the mock’s 118 px and fits the longest kicker inside the card', () => {
        expect(badgeKickerSize(['BADGE', 'UNLOCKED'])).toBe(118)
        for (const locale of CARD_LOCALES) {
            const { kicker } = specOf(inviteCard(invite({ badge: FOODIE }), locale).spec, 'badge')
            const size = badgeKickerSize(kicker)
            for (const word of kicker) expect(560 + knerdWidth(word, size)).toBeLessThanOrEqual(1160)
        }
    })
})

// ruling 8: chat apps crop the centred square x 285-915; I1's Knerd word stays inside it
describe('square rule', () => {
    const invites = FIXTURES.filter(({ subject }) => subject.kind === 'invite').flatMap(({ id, subject }) =>
        CARD_LOCALES.map((locale) => [`${id} ${locale}`, cardFor(subject, locale).spec] as const)
    )

    it.each(invites.filter(([, spec]) => spec.t === 'invite'))('%s keeps PEANUT inside the square', (_id, spec) => {
        const { word } = specOf(spec, 'invite')
        const width = knerdWidth(word, inviteWordSize(word))
        expect((1200 - width) / 2).toBeGreaterThanOrEqual(285)
        expect((1200 + width) / 2).toBeLessThanOrEqual(915)
    })

    it('covers every language', () => {
        const locales = FIXTURES.filter(({ subject }) => subject.kind === 'invite').map(({ subject }) =>
            resolveCardLocale(subject)
        )
        expect(new Set(locales)).toEqual(new Set(CARD_LOCALES))
    })
})
