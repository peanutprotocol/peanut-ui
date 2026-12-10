import { deepMerge, type DeepPartial } from '@/i18n/app/deep-merge'
import en from '@/i18n/app/messages/en.marketing.json'
import es419 from '@/i18n/app/messages/es-419.marketing.json'
import esAR from '@/i18n/app/messages/es-AR.marketing.json'
import ptBR from '@/i18n/app/messages/pt-BR.marketing.json'
import { isRecord } from '@/utils/is-record'
import type { CardLocale } from './types'

/*
 * Card strings, with a whole-card fallback: a card is drawn in one language or
 * in English, never in a mix (bug 16). Strings live in the `socialPreview`
 * namespace of the small marketing catalogs, so the 330 KB app catalogs stay
 * out of the server bundles (plan section 3.1).
 *
 * Leaf keys whose name starts with `word` or `kicker` are Knerd lettering; a
 * unit test keeps them inside the Knerd font's character set.
 */

export type SocialPreviewCatalog = typeof en.socialPreview
/** Every kind with its own strings. `common` is shared by all of them. */
export type StringKind = Exclude<keyof SocialPreviewCatalog, 'common'>
export type CardStrings<K extends StringKind> = {
    common: SocialPreviewCatalog['common']
    card: SocialPreviewCatalog[K]
}

export type Catalogs = { en: SocialPreviewCatalog } & Record<
    Exclude<CardLocale, 'en'>,
    DeepPartial<SocialPreviewCatalog>
>

const CATALOGS: Catalogs = {
    en: en.socialPreview,
    'es-419': es419.socialPreview,
    // es-AR stores only what differs from es-419
    'es-AR': esAR.socialPreview,
    'pt-BR': ptBR.socialPreview,
}

// the next language to try when a set is incomplete
const FALLBACK: Record<CardLocale, CardLocale | null> = {
    'es-AR': 'es-419',
    'es-419': 'en',
    'pt-BR': 'en',
    en: null,
}

/** The set for one kind in exactly this language, or null when any line is missing or empty. */
export function cardStrings<K extends StringKind>(
    kind: K,
    locale: CardLocale,
    catalogs: Catalogs = CATALOGS
): CardStrings<K> | null {
    const raw = locale === 'es-AR' ? deepMerge(catalogs['es-419'], catalogs['es-AR']) : (catalogs[locale] as unknown)
    if (!isRecord(raw)) return null
    const set = { common: raw.common, card: raw[kind] }
    const reference = { common: catalogs.en.common, card: catalogs.en[kind] }
    return isComplete(reference, set) ? (set as CardStrings<K>) : null
}

/** The first language in the fallback chain with a complete set. English is always complete. */
export function resolveCardStrings<K extends StringKind>(
    kind: K,
    locale: CardLocale,
    catalogs: Catalogs = CATALOGS
): { locale: CardLocale; strings: CardStrings<K> } {
    for (let at: CardLocale | null = locale; at; at = FALLBACK[at]) {
        const strings = cardStrings(kind, at, catalogs)
        if (strings) return { locale: at, strings }
    }
    throw new Error(`social preview: English strings for "${kind}" are incomplete`)
}

function isComplete(reference: unknown, candidate: unknown): boolean {
    if (typeof reference === 'string') return typeof candidate === 'string' && candidate.trim() !== ''
    if (!isRecord(reference) || !isRecord(candidate)) return false
    return Object.keys(reference).every((key) => isComplete(reference[key], candidate[key]))
}

/** Puts values into a catalog line, as next-intl would: "{name} invites you to" */
export const fillIn = (line: string, values: Record<string, string>): string =>
    line.replace(/\{(\w+)\}/g, (placeholder, key: string) => values[key] ?? placeholder)
