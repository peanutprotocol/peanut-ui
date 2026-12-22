import type { Metadata } from 'next'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { TOOL_METADATA_COPY } from '@/components/Marketing/Tools/toolsCopy'
import { BASE_URL } from '@/constants/general.consts'
import { HREFLANG_MAP } from '@/i18n/config'
import {
    LOCALIZED_TOOL_LOCALES,
    TOOL_LOCALES,
    TOOL_SLUGS,
    type LocalizedToolLocale,
    type ToolLocale,
    type ToolSlug,
} from './tools.types'

export { LOCALIZED_TOOL_LOCALES, TOOL_LOCALES, TOOL_SLUGS, type LocalizedToolLocale, type ToolLocale, type ToolSlug }

export function isToolLocale(locale: string): locale is ToolLocale {
    return (TOOL_LOCALES as readonly string[]).includes(locale)
}

export function isToolSlug(slug: string): slug is ToolSlug {
    return (TOOL_SLUGS as readonly string[]).includes(slug)
}

export function toolPath(slug: ToolSlug, locale: ToolLocale): string {
    return locale === 'en' ? `/tools/${slug}` : `/${locale}/tools/${slug}`
}

/**
 * Mutual 5-tag hreflang map for a calculator page:
 * x-default & en -> /tools/{slug}, plus es-419, es-AR, pt-BR.
 */
export function getToolAlternates(slug: ToolSlug): Record<string, string> {
    const enUrl = `${BASE_URL}${toolPath(slug, 'en')}`
    const alternates: Record<string, string> = {
        'x-default': enUrl,
        en: enUrl,
    }
    for (const locale of LOCALIZED_TOOL_LOCALES) {
        alternates[HREFLANG_MAP[locale]] = `${BASE_URL}${toolPath(slug, locale)}`
    }
    return alternates
}

export function buildToolMetadata(slug: ToolSlug, locale: ToolLocale): Metadata {
    const copy = TOOL_METADATA_COPY[slug][locale]
    const canonical = toolPath(slug, locale)
    return {
        ...metadataHelper({
            title: copy.title,
            description: copy.description,
            canonical,
            dynamicOg: true,
            ogTitle: copy.ogTitle,
            ogSubtitle: copy.ogSubtitle,
            locale,
        }),
        alternates: {
            canonical,
            languages: getToolAlternates(slug),
        },
    }
}
