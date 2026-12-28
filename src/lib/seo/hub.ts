import { generateMetadata } from '@/app/metadata'
import type { PageCardInput } from '@/features/social-preview/types'
import { getAlternatesFor, localizedPath, type RouteSlug } from '@/i18n/config'
import { DEFAULT_LOCALE, FULL_SITE_LOCALES, type Locale } from '@/i18n/types'

// Navigation can expose a translated shell even when its underlying directory is still English.
export function hubMetadata({
    locale,
    route,
    segments = [],
    locales = FULL_SITE_LOCALES,
    ...copy
}: {
    locale: Locale
    route: RouteSlug
    segments?: string[]
    locales?: readonly Locale[]
    title: string
    description: string
    dynamicOg?: boolean
    ogSubtitle?: string
    card?: PageCardInput
}) {
    const owner = locales.includes(locale) ? locale : DEFAULT_LOCALE
    const canonical = localizedPath(route, owner, ...segments)
    return {
        // the copy is in the URL's language even where the directory falls back to English
        ...generateMetadata({ ...copy, locale, canonical }),
        ...(locale !== owner ? { robots: { index: false } } : {}),
        alternates: { canonical, languages: getAlternatesFor(locales, route, ...segments) },
    }
}
