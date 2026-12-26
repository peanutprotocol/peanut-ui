/** @jest-environment node */
import { openCard } from '../../seal'
import { socialPreview } from '../../social-preview'
import type { PreviewSubject } from '../../types'

const profile = (name: string, initiatorLocale?: string | null): PreviewSubject => ({
    kind: 'profile',
    person: { name },
    initiatorLocale,
})

const specOf = (subject: PreviewSubject) => {
    const preview = socialPreview(subject)
    const [{ url }] = preview.openGraph!.images as { url: string }[]
    const audience = url.startsWith('/api/og/card') ? 'card' : 'page'
    return { preview, url, spec: openCard(new URL(url, 'https://peanut.me').searchParams.get('t')!, audience) }
}

describe('the profile card (P)', () => {
    it('is a person card in English by default', () => {
        const { preview, url, spec } = specOf(profile('kkonrad'))

        expect(url).toMatch(/^\/api\/og\/card\?t=/)
        expect(preview.title).toBe('kkonrad on Peanut')
        expect(preview.description).toBe('Send or request money from kkonrad in one tap.')
        expect(spec).toEqual({
            v: 1,
            audience: 'card',
            locale: 'en',
            alt: 'kkonrad on Peanut',
            t: 'profile',
            lead: 'Send or Request money',
            name: 'kkonrad',
            with: 'with',
        })
    })

    it.each([
        [
            'es-MX',
            'es-419',
            'kkonrad en Peanut',
            'Envíale o pídele dinero a kkonrad con un toque.',
            'Envía o pide dinero',
        ],
        [
            'es-AR',
            'es-AR',
            'kkonrad en Peanut',
            'Enviale o pedile dinero a kkonrad con un toque.',
            'Enviá o pedí dinero',
        ],
        [
            'pt-BR',
            'pt-BR',
            'kkonrad no Peanut',
            'Envie ou peça dinheiro para kkonrad com um toque.',
            'Envie ou peça dinheiro',
        ],
    ])('speaks the owner’s language %s as %s, never the viewer’s', (tag, locale, title, description, lead) => {
        const { preview, spec } = specOf(profile('kkonrad', tag))

        expect(preview).toMatchObject({ title, description })
        expect(spec).toMatchObject({ locale, lead, alt: title })
    })

    it.each([[null], ['fr-FR'], ['']])('falls back to English for the owner language %p', (tag) => {
        expect(specOf(profile('kkonrad', tag)).spec).toMatchObject({ locale: 'en', with: 'with' })
    })

    it('drops .peanut.me and cuts a long name to 16 characters', () => {
        expect(specOf(profile('konrad.peanut.me')).spec).toMatchObject({ name: 'konrad' })
        expect(specOf(profile('maximilianoalejandro')).spec).toMatchObject({ name: 'maximilianoalej…' })
    })

    it('gives a profile without a printable name the English site default', () => {
        expect(specOf(profile('   ', 'es-AR')).spec).toMatchObject({ t: 'default', locale: 'en', audience: 'page' })
    })
})
