const HELP_ARTICLE_SLUGS = [
    'verification',
    'account-recovery',
    'transaction-limits',
    'request-money',
    'card-collateral',
    'passkeys',
    'security-disclosure',
] as const
export const APP_LEGAL_SLUGS = [
    'terms',
    'privacy',
    'card-terms-us',
    'card-terms-international',
    'card-esign',
    'card-privacy',
    'card-prohibited-activities',
] as const

export const APP_HELP_SLUGS = [...HELP_ARTICLE_SLUGS, ...APP_LEGAL_SLUGS] as const
export type AppHelpSlug = (typeof APP_HELP_SLUGS)[number]

export const HELP_LOCALES = ['en', 'es-419', 'es-ar', 'pt-br', 'zh-hans'] as const
export type HelpLocale = (typeof HELP_LOCALES)[number]

/** Literal props only: the article is data, so nothing in it can hold a function or an object. */
export type AppHelpNodeProps = Record<string, string | number | boolean>

/**
 * One node of a help article compiled at build time: a text run, or an HTML tag
 * or MDX component name with its props and children. The drawer maps names to
 * its own components, so the article carries no code.
 */
export type AppHelpNode = string | { t: string; p?: AppHelpNodeProps; c?: AppHelpNode[] }

/** `lang` is the locale that owns the prose — English when the fallback served it. */
export type AppHelpArticle = { title: string; body: AppHelpNode[]; lang?: HelpLocale }

export const isAppHelpSlug = (slug: string): slug is AppHelpSlug =>
    APP_HELP_SLUGS.some((supported) => supported === slug)

export const isHelpLocale = (locale: string): locale is HelpLocale =>
    HELP_LOCALES.some((supported) => supported === locale)

/** App locales are cased (pt-BR); help content uses the lowercase marketing codes. */
export const toHelpLocale = (appLocale: string): HelpLocale => {
    const locale = appLocale.toLowerCase()
    return isHelpLocale(locale) ? locale : 'en'
}

/**
 * The static JSON file the build writes for one article. Web and the native
 * export both serve it from their own origin, so the drawer has one code path.
 */
export const appHelpArticlePath = (slug: AppHelpSlug, locale: HelpLocale) => `/app-help/${locale}/${slug}.json`

export const appHelpContentType = (slug: AppHelpSlug): 'help' | 'legal' =>
    APP_LEGAL_SLUGS.some((legal) => legal === slug) ? 'legal' : 'help'

/** The public source page, opened when the drawer cannot load the document. */
export const appHelpPagePath = (slug: AppHelpSlug, locale: HelpLocale) =>
    appHelpContentType(slug) === 'legal' ? `/${locale}/${slug}` : `/${locale}/help/${slug}`

/** Legal documents opt in so consent modals retain their existing navigation. */
export function appHelpSlugForHref(href: string, includeLegal = false): AppHelpSlug | null {
    const help = href.match(/^\/(?:en|es-419|es-ar|pt-br|zh-hans)\/help\/([^/?#]+)$/)?.[1]
    if (help && isAppHelpSlug(help) && appHelpContentType(help) === 'help') return help
    const legal = href.match(/^\/(?:(?:en|es-419|es-ar|pt-br|zh-hans)\/)?([^/?#]+)$/)?.[1]
    return includeLegal && legal && isAppHelpSlug(legal) && appHelpContentType(legal) === 'legal' ? legal : null
}
