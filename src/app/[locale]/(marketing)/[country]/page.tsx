import { notFound } from 'next/navigation'
import { type Metadata } from 'next'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { COUNTRIES_SEO, getCountryName, localCountryName } from '@/data/seo'
import { SUPPORTED_LOCALES, isValidLocale, getBareAlternatesFor } from '@/i18n/config'
import { getTranslations, t } from '@/i18n'
import { ContentPage } from '@/components/Marketing/ContentPage'
import {
    contentArticleMetadata,
    availableContentLocales,
    contentLocaleFor,
    readPageContentLocalized,
    type ContentFrontmatter,
} from '@/lib/content'
import { renderContent } from '@/lib/mdx'
import { listCountryGuides } from '@/lib/content-topics'
import { ContentGuideList } from '@/components/Marketing/ContentGuideList'

interface PageProps {
    params: Promise<{ locale: string; country: string }>
}

export async function generateStaticParams() {
    const countries = Object.keys(COUNTRIES_SEO)
    return SUPPORTED_LOCALES.flatMap((locale) => countries.map((country) => ({ locale, country })))
}
export const dynamicParams = false

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale, country } = await params
    if (!isValidLocale(locale)) return {}

    const seo = COUNTRIES_SEO[country]
    if (!seo) return {}

    const mdxContent = readPageContentLocalized<ContentFrontmatter>('countries', country, locale)
    if (!mdxContent || mdxContent.frontmatter.published === false) return {}

    // A fallback-served page canonicalizes to the locale that owns the prose.
    const contentLocale = contentLocaleFor('countries', country, locale)

    return {
        ...metadataHelper({
            locale: contentLocale,
            title: mdxContent.frontmatter.title,
            description: mdxContent.frontmatter.description,
            canonical: `/${contentLocale}/${country}`,
            dynamicOg: true,
            card: { kicker: mdxContent.frontmatter.og_kicker, entity: localCountryName(country, contentLocale) },
        }),
        alternates: {
            canonical: `/${contentLocale}/${country}`,
            languages: getBareAlternatesFor(availableContentLocales('countries', country), country),
        },
    }
}

export default async function CountryHubPage({ params }: PageProps) {
    const { locale, country } = await params
    if (!isValidLocale(locale)) notFound()
    if (!COUNTRIES_SEO[country]) notFound()

    const mdxSource = readPageContentLocalized<ContentFrontmatter>('countries', country, locale)
    if (!mdxSource || mdxSource.frontmatter.published === false) notFound()
    const contentLocale = contentLocaleFor('countries', country, locale)

    const { content } = await renderContent(mdxSource.body, locale)
    const i18n = getTranslations(locale)
    const countryName = getCountryName(country, locale)
    const url = `/${locale}/${country}`

    return (
        <ContentPage
            locale={locale}
            contentLocale={contentLocale}
            breadcrumbs={[
                { name: i18n.home, href: `/${locale}` },
                { name: countryName, href: url },
            ]}
            article={contentArticleMetadata(mdxSource, url)}
            collection={
                mdxSource.frontmatter.schema_types?.includes('CollectionPage')
                    ? {
                          title: mdxSource.frontmatter.title,
                          description: mdxSource.frontmatter.description,
                          url: `/${contentLocale}/${country}`,
                      }
                    : undefined
            }
        >
            {content}
            <ContentGuideList
                items={listCountryGuides(country, locale)}
                locale={locale}
                heading={t(i18n.contentCountryGuides, { country: countryName })}
            />
        </ContentPage>
    )
}
