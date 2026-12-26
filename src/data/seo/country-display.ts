import { readPageContentLocalized } from '@/lib/content'
import type { Locale } from '@/i18n/types'
import { countryData } from '@/components/AddMoney/consts'
import { localizedCountryName } from '@/utils/country-name.utils'
import { COUNTRIES_SEO } from './corridors'
import { displayNameFromContent, titleCaseSlug } from './utils'

/** Content slugs whose country has another path in the app's country catalog */
const CATALOG_PATH_BY_SLUG: Record<string, string> = { 'united-states': 'usa' }

/**
 * Lowercase ISO-2 code for a country slug: the hub's frontmatter when there is
 * a hub, else the app's country catalog, matched on its path.
 */
export function countryIso2(slug: string): string | undefined {
    const path = CATALOG_PATH_BY_SLUG[slug] ?? slug
    const iso2 =
        COUNTRIES_SEO[slug]?.iso2 ??
        countryData.find((country) => country.type === 'country' && country.path === path)?.iso2
    return iso2?.toLowerCase()
}

/**
 * Get the country display name for a slug at the given locale. Reads
 * `frontmatter.name` from content/countries/{slug}/{locale}.md via the
 * standard locale fallback chain. A country without a hub is named from its
 * ISO-2 code in the page language; title-casing the slug is the last resort.
 */
export function getCountryName(slug: string, locale: Locale): string {
    const content = readPageContentLocalized<{ name?: unknown }>('countries', slug, locale)
    if (content) return displayNameFromContent(slug, content.frontmatter)
    return localizedCountryName(locale, countryIso2(slug)?.toUpperCase(), titleCaseSlug(slug))
}

/**
 * The country's name as the page language writes it ("Brasil" on a pt-br
 * page), for finding it in a page title. Hub frontmatter names are often
 * English on every locale, so the ISO-2 display name comes first.
 */
export function localCountryName(slug: string, locale: Locale): string {
    return localizedCountryName(locale, countryIso2(slug)?.toUpperCase(), getCountryName(slug, locale))
}
