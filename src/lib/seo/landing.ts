import { type Metadata } from 'next'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { getLandingAlternates } from '@/i18n/config'
import { DEFAULT_LOCALE, type Locale } from '@/i18n/types'
import { getTranslations } from '@/i18n'
import { readSingletonContent, isPublished, type ContentFrontmatter } from '@/lib/content'

// English canonical is `/`; other locales are `/{locale}`.
function canonicalFor(locale: Locale): string {
    return locale === DEFAULT_LOCALE ? '/' : `/${locale}`
}

/** Metadata for a landing route, sourced from content/landing/{locale}.md frontmatter. */
export function landingMetadata(locale: Locale): Metadata {
    const page = readSingletonContent<ContentFrontmatter>('landing', locale)
    const content = isPublished(page) ? page?.frontmatter : undefined
    const i18n = getTranslations(locale)
    const canonical = canonicalFor(locale)

    return {
        ...metadataHelper({
            locale,
            title: content?.title ?? `${i18n.landingHeroHeadline} | Peanut`,
            description: content?.description ?? i18n.landingHeroSubline,
            canonical,
        }),
        alternates: {
            canonical,
            languages: getLandingAlternates(),
        },
    }
}
