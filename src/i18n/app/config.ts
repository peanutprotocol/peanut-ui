import { type Locale as MarketingLocale } from '../types'

// App (product UI) locales — separate from the marketing site's i18n
// (src/i18n/*.json), which keeps its own locale set for SEO routing.
export const APP_LOCALES = ['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const

export type AppLocale = (typeof APP_LOCALES)[number]

export const DEFAULT_APP_LOCALE: AppLocale = 'en'

/** Marketing routes are keyed by lowercase tags, so the app's `pt-BR` is `pt-br` there. */
export const MARKETING_SEGMENT: Record<AppLocale, MarketingLocale> = {
    en: 'en',
    'es-419': 'es-419',
    // es-ar is a real marketing route (src/i18n/es-ar.json, /es-ar landing,
    // hreflang es-AR); its content falls back through es-419 to en.
    'es-AR': 'es-ar',
    'pt-BR': 'pt-br',
    // Simplified Chinese is app-only. Public help and landing links stay in English.
    'zh-Hans': 'en',
}

/**
 * Retargets a hardcoded `/en/…` marketing path at the reader's app locale. Safe for
 * any marketing slug: every locale × slug pair is statically generated and falls back
 * to English content, so a path built this way resolves even when untranslated.
 */
export function localizeMarketingPath(path: string, locale: AppLocale): string {
    if (!path.startsWith('/en/')) return path
    return `/${MARKETING_SEGMENT[locale]}${path.slice('/en'.length)}`
}

/** Native-language display names for the language picker. */
export const LOCALE_LABELS: Record<AppLocale, string> = {
    en: 'English',
    'es-419': 'Español',
    'es-AR': 'Español (Argentina)',
    'pt-BR': 'Português (Brasil)',
    'zh-Hans': '简体中文',
}

/**
 * Normalizes any BCP 47-ish tag (device language, cookie, navigator.language)
 * to a supported app locale, or null when the language is unsupported — for
 * callers where garbage must not override the device language (deferred links).
 */
export function resolveLocaleOrNull(raw: string | null | undefined): AppLocale | null {
    const tag = raw?.trim().toLowerCase().replaceAll('_', '-')
    if (!tag) return null
    const exact = APP_LOCALES.find((locale) => locale.toLowerCase() === tag)
    if (exact) return exact
    // A script tag wins over region. CLDR infers Hant for zh-HK, zh-MO and zh-TW.
    if (tag === 'zh' || tag.startsWith('zh-')) {
        try {
            return new Intl.Locale(tag).maximize().script === 'Hans' ? 'zh-Hans' : null
        } catch {
            return null
        }
    }
    const language = tag.split('-')[0]
    if (language === 'en') return 'en'
    if (language === 'es') return 'es-419'
    if (language === 'pt') return 'pt-BR'
    return null
}

/**
 * Same normalization with the English fallback. Every locale source must pass
 * through here so an unsupported tag can never reach the intl provider.
 */
export function resolveLocale(raw: string | null | undefined): AppLocale {
    return resolveLocaleOrNull(raw) ?? DEFAULT_APP_LOCALE
}
