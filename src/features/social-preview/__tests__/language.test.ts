/** @jest-environment node */
import { resolveCardLocale, toCardLocale } from '../language'
import type { PreviewSubject } from '../types'

describe('toCardLocale', () => {
    it.each([
        ['es-AR', 'es-AR'],
        ['es-ar', 'es-AR'],
        ['es_AR', 'es-AR'],
        ['es', 'es-419'],
        ['es-419', 'es-419'],
        ['es-MX', 'es-419'],
        ['es-ES', 'es-419'],
        ['pt', 'pt-BR'],
        ['pt-BR', 'pt-BR'],
        ['pt-PT', 'pt-BR'],
        ['en', 'en'],
        ['en-GB', 'en'],
        ['fr-FR', null],
        ['esperanto', null],
        ['', null],
        [null, null],
        [undefined, null],
    ])('%s gives %s', (tag, expected) => {
        expect(toCardLocale(tag)).toBe(expected)
    })
})

describe('resolveCardLocale', () => {
    const anna = { name: 'anna' }
    const cases: [string, PreviewSubject, string][] = [
        // person links: the initiator's language, never the viewer's (ruling 2)
        ['request', { kind: 'request', status: 'open', requester: anna, initiatorLocale: 'es-AR' }, 'es-AR'],
        ['claim', { kind: 'claim', status: 'open', sender: anna, initiatorLocale: 'pt-BR' }, 'pt-BR'],
        ['receipt', { kind: 'receipt', verb: 'send', status: 'done', initiatorLocale: 'es-MX' }, 'es-419'],
        ['invite', { kind: 'invite', inviter: anna, initiatorLocale: 'en-US' }, 'en'],
        ['profile', { kind: 'profile', person: anna, initiatorLocale: 'es' }, 'es-419'],
        ['profile, no initiator language', { kind: 'profile', person: anna, initiatorLocale: null }, 'en'],
        [
            'claim, unknown initiator language',
            { kind: 'claim', status: 'open', sender: anna, initiatorLocale: 'de' },
            'en',
        ],
        // pages: the language of the content that serves them
        ['page', { kind: 'page', locale: 'es-ar', title: 't', description: 'd', headline: 'h' }, 'es-AR'],
        [
            'blog',
            {
                kind: 'blog',
                locale: 'pt-br',
                title: 't',
                description: 'd',
                canonical: '/',
                date: '2026-12-08',
                author: 'k',
            },
            'pt-BR',
        ],
        ['creator', { kind: 'creator', username: 'juanacervio', locale: 'es-AR' }, 'es-AR'],
        ['default', { kind: 'default', locale: 'pt-BR' }, 'pt-BR'],
        ['default, no locale', { kind: 'default' }, 'en'],
        // English-only pages and failed lookups
        ['merchant', { kind: 'merchant', slug: 'stain' }, 'en'],
        ['app', { kind: 'app' }, 'en'],
        ['unreadable', { kind: 'unreadable' }, 'en'],
    ]

    it.each(cases)('%s', (_name, subject, expected) => {
        expect(resolveCardLocale(subject)).toBe(expected)
    })
})
