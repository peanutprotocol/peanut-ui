import { drawable } from './format'
import type { CardLocale, PreviewSubject } from './types'

/**
 * Maps a stored language tag (users.locale is BCP 47, up to 16 characters) to a
 * card language. Argentine Spanish keeps its own voice; every other Spanish
 * gets Latin American Spanish, every Portuguese gets Brazilian Portuguese.
 */
export function toCardLocale(tag?: string | null): CardLocale | null {
    const t = tag?.trim().toLowerCase().replace(/_/g, '-')
    if (!t) return null
    const is = (lang: string) => t === lang || t.startsWith(`${lang}-`)
    if (is('es-ar')) return 'es-AR'
    if (is('es')) return 'es-419'
    if (is('pt')) return 'pt-BR'
    if (is('en')) return 'en'
    return null
}

/**
 * Whether a page's own card can be drawn. The card fonts hold no Chinese and a
 * render never downloads a font, so a page in Simplified Chinese, or with a
 * Chinese title, shows the site default card under its own title and description.
 */
export const canDrawPage = (locale: string, title: string): boolean => toCardLocale(locale) !== null && drawable(title)

/**
 * The card's language. Person links use the initiator's language, never the
 * viewer's (ruling 2); pages use the language of the content that serves them.
 */
export function resolveCardLocale(subject: PreviewSubject): CardLocale {
    switch (subject.kind) {
        case 'request':
        case 'claim':
        case 'receipt':
        case 'invite':
        case 'profile':
            return toCardLocale(subject.initiatorLocale) ?? 'en'
        case 'page':
        case 'blog':
        case 'creator':
        case 'default':
            return toCardLocale(subject.locale) ?? 'en'
        // English-only pages, and every lookup that failed
        case 'merchant':
        case 'app':
        case 'unreadable':
            return 'en'
    }
}
