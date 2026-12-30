import { notFound } from 'next/navigation'
import { type Metadata } from 'next'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { RECEIVE_SOURCES, getCountryName, localCountryName } from '@/data/seo'
import { SUPPORTED_LOCALES, getAlternatesFor, isValidLocale } from '@/i18n/config'
import type { Locale } from '@/i18n/types'
import { getTranslations, t } from '@/i18n'
import { ContentPage } from '@/components/Marketing/ContentPage'
import { readPageContentLocalized, contentLocaleFor, availableContentLocales } from '@/lib/content'
import { renderContent } from '@/lib/mdx'

interface PageProps {
    params: Promise<{ locale: string; country: string }>
}

export async function generateStaticParams() {
    return SUPPORTED_LOCALES.flatMap((locale) => RECEIVE_SOURCES.map((country) => ({ locale, country })))
}
export const dynamicParams = false

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale, country } = await params
    if (!isValidLocale(locale)) return {}
    if (!RECEIVE_SOURCES.includes(country)) return {}

    const mdxContent = readPageContentLocalized('receive-from', country, locale)
    if (!mdxContent || mdxContent.frontmatter.published === false) return {}

    // A fallback-served page canonicalizes to the locale that owns the prose.
    const contentLocale = contentLocaleFor('receive-from', country, locale)

    const i18n = getTranslations(locale as Locale)
    const countryName = getCountryName(country, locale as Locale)
    // use_content_metadata only holds back 6 legacy content files with bad title/description;
    // fix those, then read the frontmatter unconditionally like the sibling marketing routes.
    const { title, description, use_content_metadata: useContentMetadata } = mdxContent.frontmatter

    return {
        ...metadataHelper({
            // og:locale follows the title: authored metadata is in the content
            // locale, the i18n fallback is in the route locale
            locale: useContentMetadata === true ? contentLocale : (locale as Locale),
            title:
                useContentMetadata === true && typeof title === 'string' && title.trim()
                    ? title
                    : `${t(i18n.receiveMoneyFrom, { country: countryName })} | Peanut`,
            description:
                useContentMetadata === true && typeof description === 'string' && description.trim()
                    ? description
                    : t(i18n.receiveMoneyFromDesc, { country: countryName }),
            canonical: `/${contentLocale}/receive-money-from/${country}`,
            // the text card, as on every sibling route (bug 9)
            dynamicOg: true,
            card: { entity: localCountryName(country, locale as Locale) },
        }),
        alternates: {
            canonical: `/${contentLocale}/receive-money-from/${country}`,
            languages: getAlternatesFor(
                availableContentLocales('receive-from', country),
                'receive-money-from',
                country
            ),
        },
    }
}

export default async function ReceiveMoneyPage({ params }: PageProps) {
    const { locale, country } = await params
    if (!isValidLocale(locale)) notFound()
    if (!RECEIVE_SOURCES.includes(country)) notFound()

    const mdxSource = readPageContentLocalized('receive-from', country, locale)
    if (!mdxSource || mdxSource.frontmatter.published === false) notFound()
    const contentLocale = contentLocaleFor('receive-from', country, locale)

    const { content } = await renderContent(mdxSource.body, locale)
    const i18n = getTranslations(locale)
    const countryName = getCountryName(country, locale)

    return (
        <ContentPage
            locale={locale}
            contentLocale={contentLocale}
            breadcrumbs={[
                { name: i18n.home, href: `/${locale}` },
                { name: countryName, href: `/${locale}/receive-money-from/${country}` },
            ]}
        >
            {content}
        </ContentPage>
    )
}
