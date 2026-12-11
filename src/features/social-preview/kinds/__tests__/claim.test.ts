/** @jest-environment node */
import { cardFor } from '../../card-for'
import { FIXTURES } from '../../fixtures'
import { knerdWidth } from '../../format'
import { resolveCardLocale } from '../../language'
import { claimKickerSize } from '../../render/templates/claim'
import { openCard } from '../../seal'
import { socialPreview } from '../../social-preview'
import { CARD_LOCALES, type CardSpec, type PreviewSubject, type SubjectOf } from '../../types'

const claim = (overrides: Partial<SubjectOf<'claim'>> = {}): SubjectOf<'claim'> => ({
    kind: 'claim',
    status: 'open',
    sender: { name: 'oscar', address: '0x1111111111111111111111111111111111111111' },
    amount: { amount: '50', currency: 'USD' },
    sentOn: '2026-12-08T14:05:00.000Z',
    ...overrides,
})

const specOf = (subject: PreviewSubject) => {
    const preview = socialPreview(subject)
    const [{ url }] = preview.openGraph!.images as { url: string }[]
    const audience = url.startsWith('/api/og/card') ? 'card' : 'page'
    return { preview, url, spec: openCard(new URL(url, 'https://peanut.me').searchParams.get('t')!, audience) }
}

describe('an open send link (M3)', () => {
    it('is a person card with the amount, in English by default', () => {
        const { preview, url, spec } = specOf(claim())

        expect(url).toMatch(/^\/api\/og\/card\?t=/)
        expect(preview.title).toBe('oscar sent you USD 50')
        expect(preview.description).toBe('Tap to receive it.')
        expect(spec).toEqual({
            v: 1,
            audience: 'card',
            locale: 'en',
            alt: 'oscar sent you USD 50',
            t: 'claim',
            kicker: 'FOR YOU',
            intro: 'oscar sent you',
            amount: 'USD 50',
            cta: 'Tap to receive it',
        })
    })

    it.each([
        ['es-MX', 'es-419', 'PARA TI', 'oscar te envió USD 1.250,50', 'Toca para recibirlo.'],
        ['es-AR', 'es-AR', 'PARA VOS', 'oscar te mandó USD 1.250,50', 'Tocá para recibirla.'],
        ['pt-BR', 'pt-BR', 'PARA VOCÊ', 'oscar te enviou USD 1.250,50', 'Toque para receber.'],
    ])('speaks the sender’s language %s as %s, never the viewer’s', (tag, locale, kicker, title, description) => {
        const { preview, spec } = specOf(claim({ initiatorLocale: tag, amount: { amount: '1250.5', currency: 'USD' } }))

        expect(preview).toMatchObject({ title, description })
        expect(spec).toMatchObject({ locale, kicker, alt: title, amount: 'USD 1.250,50' })
    })

    it('shows an address sender as 0x1234…abcd', () => {
        const { spec } = specOf(claim({ sender: { address: '0x1234567890abcdef1234567890abcdef1234abcd' } }))
        expect(spec).toMatchObject({ intro: '0x1234…abcd sent you' })
    })

    it('gives a link in a token that is no USD stablecoin the site default, in the sender’s language', () => {
        for (const amount of [undefined, { amount: '0.5', currency: 'ETH' }]) {
            expect(specOf(claim({ amount, initiatorLocale: 'pt-BR' })).spec).toMatchObject({
                t: 'default',
                locale: 'pt-BR',
                audience: 'page',
            })
        }
    })

    it('gives a sender without a printable name or address the English site default', () => {
        expect(specOf(claim({ sender: {}, initiatorLocale: 'es-AR' })).spec).toMatchObject({
            t: 'default',
            locale: 'en',
        })
    })
})

describe('a collected or cancelled send link (M4)', () => {
    it('says the link was collected, by whom and when, and shows no amount (bug 6)', () => {
        const { preview, spec } = specOf(claim({ status: 'claimed', initiatorLocale: 'es-AR' }))

        expect(preview).toMatchObject({
            title: 'Este link ya se cobró',
            description: 'oscar lo mandó el 8 dic 2026',
        })
        expect(spec).toEqual({
            v: 1,
            audience: 'card',
            locale: 'es-AR',
            alt: 'Este link ya se cobró',
            t: 'closed',
            title: 'Este link ya se cobró',
            line: 'oscar lo mandó el 8 dic 2026',
            cta: 'Abrir Peanut',
        })
        expect(JSON.stringify(spec)).not.toContain('50')
    })

    it.each([
        ['en', 'This link was already collected', 'oscar sent it on 8 Dec 2026', 'Open Peanut'],
        ['es', 'Este link ya se cobró', 'oscar lo envió el 8 dic 2026', 'Abrir Peanut'],
        ['pt-BR', 'Este link já foi resgatado', 'oscar enviou em 8 dez 2026', 'Abrir o Peanut'],
    ])('reads in %s', (tag, title, line, cta) => {
        expect(specOf(claim({ status: 'claimed', initiatorLocale: tag })).spec).toMatchObject({ title, line, cta })
    })

    it('names only the sender when the API gives no date (before peanut-api-ts#2550)', () => {
        expect(specOf(claim({ status: 'claimed', sentOn: undefined })).spec).toMatchObject({ line: 'Sent by oscar' })
        expect(specOf(claim({ status: 'claimed', sentOn: 'not a date' })).spec).toMatchObject({
            line: 'Sent by oscar',
        })
    })

    it.each([
        ['en', 'This link was cancelled', 'Sent by oscar'],
        ['es-AR', 'Este link fue cancelado', 'Lo mandó oscar'],
        ['pt-BR', 'Este link foi cancelado', 'Enviado por oscar'],
    ])('says a cancelled link was cancelled, in %s', (tag, title, line) => {
        const { preview, spec } = specOf(claim({ status: 'cancelled', initiatorLocale: tag }))
        expect(preview).toMatchObject({ title, description: line })
        expect(spec).toMatchObject({ t: 'closed', title, line })
    })

    it('shows the closed card whatever the token', () => {
        expect(specOf(claim({ status: 'claimed', amount: undefined })).spec).toMatchObject({ t: 'closed' })
    })
})

// ruling 8: chat apps crop the centred square x 285-915; M3's Knerd kicker stays inside it
describe('square rule', () => {
    const claims = FIXTURES.filter(({ subject }) => subject.kind === 'claim').flatMap(({ id, subject }) =>
        CARD_LOCALES.map((locale) => [`${id} ${locale}`, cardFor(subject, locale).spec] as const)
    )
    const kickerOf = (spec: CardSpec) => (spec.t === 'claim' ? spec.kicker : null)

    it.each(claims.filter(([, spec]) => spec.t === 'claim'))('%s keeps the kicker inside the square', (_id, spec) => {
        const kicker = kickerOf(spec)!
        const width = knerdWidth(kicker, claimKickerSize(kicker))
        expect((1200 - width) / 2).toBeGreaterThanOrEqual(285)
        expect((1200 + width) / 2).toBeLessThanOrEqual(915)
    })

    it('covers every language', () => {
        const locales = FIXTURES.filter(({ subject }) => subject.kind === 'claim').map(({ subject }) =>
            resolveCardLocale(subject)
        )
        expect(new Set(locales)).toEqual(new Set(CARD_LOCALES))
    })
})
