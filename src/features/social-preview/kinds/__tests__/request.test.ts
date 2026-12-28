/** @jest-environment node */
import { cardFor } from '../../card-for'
import { FIXTURES } from '../../fixtures'
import { knerdWidth } from '../../format'
import { resolveCardLocale } from '../../language'
import { potAmountSize } from '../../render/templates/pot'
import { requestAmountSize } from '../../render/templates/request'
import { openCard } from '../../seal'
import { socialPreview } from '../../social-preview'
import { CARD_LOCALES, type CardSpec, type PreviewSubject, type SubjectOf } from '../../types'

const request = (overrides: Partial<SubjectOf<'request'>> = {}): SubjectOf<'request'> => ({
    kind: 'request',
    status: 'open',
    requester: { name: 'konrad', address: '0x1111111111111111111111111111111111111111' },
    asked: { amount: '25', currency: 'USD' },
    note: 'Asado del sábado',
    ...overrides,
})
const paidInto = (overrides: Partial<SubjectOf<'request'>> = {}) =>
    request({
        asked: { amount: '120', currency: 'USD' },
        received: { amount: '84', currency: 'USD' },
        payers: 7,
        ...overrides,
    })

const specOf = (subject: PreviewSubject) => {
    const preview = socialPreview(subject)
    const [{ url }] = preview.openGraph!.images as { url: string }[]
    const audience = url.startsWith('/api/og/card') ? 'card' : 'page'
    return { preview, url, spec: openCard(new URL(url, 'https://peanut.me').searchParams.get('t')!, audience) }
}

describe('a request with nothing paid yet (M1)', () => {
    it('is a person card with the amount and the quoted note, in English by default', () => {
        const { preview, url, spec } = specOf(request())

        expect(url).toMatch(/^\/api\/og\/card\?t=/)
        expect(preview.title).toBe('konrad is asking you for USD 25')
        expect(preview.description).toBe('Tap to pay. No Peanut fee.')
        expect(spec).toEqual({
            v: 1,
            audience: 'card',
            locale: 'en',
            alt: 'konrad is asking you for USD 25',
            t: 'request',
            intro: 'konrad is asking you for',
            amount: 'USD 25',
            note: '“Asado del sábado”',
            cta: 'Tap to pay',
            ctaSub: 'No Peanut fee',
        })
    })

    it.each([
        [
            'es-MX',
            'es-419',
            'konrad te pide USD 1.250,50',
            'Toca para pagar. Sin comisión de Peanut.',
            'Toca para pagar',
        ],
        [
            'es-AR',
            'es-AR',
            'konrad te pide USD 1.250,50',
            'Tocá para pagar. Sin comisión de Peanut.',
            'Tocá para pagar',
        ],
        ['pt-BR', 'pt-BR', 'konrad te pede USD 1.250,50', 'Toque para pagar. Sem taxa do Peanut.', 'Toque para pagar'],
    ])('speaks the requester’s language %s as %s, never the viewer’s', (tag, locale, title, description, cta) => {
        const { preview, spec } = specOf(
            request({ initiatorLocale: tag, asked: { amount: '1250.5', currency: 'USD' } })
        )

        expect(preview).toMatchObject({ title, description })
        expect(spec).toMatchObject({ locale, alt: title, amount: 'USD 1.250,50', cta })
    })

    it('shows a request asked in another currency in that currency', () => {
        const { spec } = specOf(request({ initiatorLocale: 'es-AR', asked: { amount: '25000', currency: 'ARS' } }))
        expect(spec).toMatchObject({ amount: 'ARS 25.000' })
    })

    it('leaves out an empty note and cleans an emoji note to what Montserrat draws', () => {
        expect(specOf(request({ note: ' 🥩 ' })).spec).not.toHaveProperty('note')
        expect(specOf(request({ note: undefined })).spec).not.toHaveProperty('note')
        expect(specOf(request({ note: 'Asado 🥩 del sábado' })).spec).toMatchObject({ note: '“Asado del sábado”' })
    })

    it('names an address requester 0x1234…abcd', () => {
        const { spec } = specOf(request({ requester: { address: '0x1234567890abcdef1234567890abcdef1234abcd' } }))
        expect(spec).toMatchObject({ intro: '0x1234…abcd is asking you for' })
    })
})

describe('a request someone paid into (M2)', () => {
    it('shows what came in, the goal, the bar and how many chipped in, and names no payer (bug 8)', () => {
        const { preview, spec } = specOf(paidInto({ initiatorLocale: 'es-AR' }))

        expect(preview).toMatchObject({
            title: 'El pozo de konrad: USD 84 de USD 120',
            description: '7 personas ya pusieron. Tocá para poner tu parte.',
        })
        expect(spec).toEqual({
            v: 1,
            audience: 'card',
            locale: 'es-AR',
            alt: 'El pozo de konrad: USD 84 de USD 120',
            t: 'pot',
            intro: 'El pozo de konrad',
            amount: 'USD 84',
            goal: 'de USD 120',
            progress: 0.7,
            payers: '7 personas ya pusieron',
            cta: 'Tocá para poner tu parte',
        })
        // M2 has no "you" for anyone: it no longer asks each payer for the whole amount
        expect(JSON.stringify(spec)).not.toMatch(/te pide|asking you/)
    })

    it.each([
        ['en', 1, '1 person has chipped in'],
        ['en', 3, '3 people have chipped in'],
        ['es', 1, '1 persona ya puso'],
        ['pt-BR', 1, '1 pessoa já contribuiu'],
        ['pt-BR', 2, '2 pessoas já contribuíram'],
    ])('counts payers in %s: %i', (tag, payers, line) => {
        expect(specOf(paidInto({ initiatorLocale: tag, payers })).spec).toMatchObject({ payers: line })
    })

    it('counts one payer when money came in that the API lists no payer for', () => {
        expect(specOf(paidInto({ payers: 0 })).spec).toMatchObject({ payers: '1 person has chipped in' })
    })

    it('shows a request paid in full as a full bar, never a receipt', () => {
        const { spec } = specOf(paidInto({ received: { amount: '130', currency: 'USD' } }))
        expect(spec).toMatchObject({ t: 'pot', progress: 1, amount: 'USD 130' })
    })

    it('shows a request the API closed once it was paid off as a full bar, not the closed card', () => {
        const { spec } = specOf(paidInto({ status: 'closed', received: { amount: '120', currency: 'USD' } }))
        expect(spec).toMatchObject({ t: 'pot', progress: 1, amount: 'USD 120', goal: 'of USD 120' })
    })

    it.each([
        ['en', 'Open Peanut', '7 people have chipped in.'],
        ['es-AR', 'Abrir Peanut', '7 personas ya pusieron.'],
        ['pt-BR', 'Abrir o Peanut', '7 pessoas já contribuíram.'],
    ])('never asks for a share once a paid-off request closed, in %s', (tag, cta, description) => {
        const { preview, spec } = specOf(
            paidInto({ status: 'closed', received: { amount: '120', currency: 'USD' }, initiatorLocale: tag })
        )
        expect(spec).toMatchObject({ t: 'pot', cta })
        expect(preview.description).toBe(description)
    })

    it('has no goal and no bar when no amount was asked', () => {
        const { preview, spec } = specOf(paidInto({ asked: undefined }))

        expect(preview.title).toBe('konrad’s pot: USD 84')
        expect(spec).toMatchObject({ t: 'pot', amount: 'USD 84' })
        expect(spec).not.toHaveProperty('goal')
        expect(spec).not.toHaveProperty('progress')
    })
})

describe('the other request states', () => {
    it.each([
        ['en', 'This request is closed', 'Requested by konrad', 'Open Peanut'],
        ['es-AR', 'Esta solicitud está cerrada', 'Solicitada por konrad', 'Abrir Peanut'],
        ['pt-BR', 'Esta cobrança está encerrada', 'Pedido por konrad', 'Abrir o Peanut'],
    ])('a closed request names the requester and no amount, in %s', (tag, title, line, cta) => {
        const { preview, spec } = specOf(paidInto({ status: 'closed', initiatorLocale: tag }))

        expect(preview).toMatchObject({ title, description: line })
        expect(spec).toMatchObject({ t: 'closed', audience: 'card', title, line, cta })
        expect(JSON.stringify(spec)).not.toMatch(/84|120/)
    })

    it('gives an open request with no amount and nothing paid the requester’s profile card', () => {
        const { preview, spec } = specOf(request({ asked: undefined, initiatorLocale: 'pt-BR' }))
        expect(preview.title).toBe('konrad no Peanut')
        expect(spec).toMatchObject({ t: 'profile', locale: 'pt-BR', name: 'konrad' })
    })

    it('gives a requester without a printable name or address the English site default', () => {
        expect(specOf(request({ requester: {}, initiatorLocale: 'es-AR' })).spec).toMatchObject({
            t: 'default',
            locale: 'en',
        })
    })
})

// ruling 8: chat apps crop the centred square x 285-915; the M1 and M2 amounts stay inside it
describe('square rule', () => {
    const requests = FIXTURES.filter(({ subject }) => subject.kind === 'request').flatMap(({ id, subject }) =>
        CARD_LOCALES.map((locale) => [`${id} ${locale}`, cardFor(subject, locale).spec] as const)
    )
    const amountBox = (spec: CardSpec): number | null =>
        spec.t === 'request'
            ? knerdWidth(spec.amount, requestAmountSize(spec.amount))
            : spec.t === 'pot'
              ? knerdWidth(spec.amount, potAmountSize(spec.amount))
              : null

    it.each(requests.filter(([, spec]) => amountBox(spec) !== null))(
        '%s keeps the amount inside the square',
        (_id, spec) => {
            const width = amountBox(spec)!
            expect((1200 - width) / 2).toBeGreaterThanOrEqual(285)
            expect((1200 + width) / 2).toBeLessThanOrEqual(915)
        }
    )

    it('covers M1 and M2 in every language', () => {
        const drawn = FIXTURES.filter(({ subject }) => subject.kind === 'request').map(({ subject }) => {
            const { spec } = cardFor(subject, resolveCardLocale(subject))
            return `${spec.t} ${spec.locale}`
        })
        for (const t of ['request', 'pot']) {
            for (const locale of CARD_LOCALES) expect(drawn).toContain(`${t} ${locale}`)
        }
    })
})

it('treats an amount that rounds to zero cents as no amount', () => {
    const dust = { amount: '0.004', currency: 'USD' }
    expect(specOf(request({ asked: dust })).spec).toMatchObject({ t: 'profile' })
    expect(specOf(request({ received: dust })).spec).toMatchObject({ t: 'request', amount: 'USD 25' })
    expect(specOf(request({ asked: { amount: '0.005', currency: 'USD' } })).spec).toMatchObject({ amount: 'USD 0.01' })
})
