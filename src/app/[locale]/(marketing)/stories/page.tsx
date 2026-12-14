import { type Metadata } from 'next'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { SUPPORTED_LOCALES, getAlternates, isValidLocale } from '@/i18n/config'
import { getTranslations } from '@/i18n'
import { notFound } from 'next/navigation'
import { ContentPage } from '@/components/Marketing/ContentPage'
import { Hero } from '@/components/Marketing/mdx/Hero'
import { HUB_WIDTH } from '@/components/Marketing/constants'
import { ContentLinkRow } from '@/components/Marketing/ContentLinkRow'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import { isEnglishFallback } from '@/i18n/englishFallback'
import { readPageContentLocalizedResolved, listPublishedSlugs, type ContentFrontmatter } from '@/lib/content'

interface PageProps {
    params: Promise<{ locale: string }>
}

export async function generateStaticParams() {
    return SUPPORTED_LOCALES.map((locale) => ({ locale }))
}
export const dynamicParams = false

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params
    if (!isValidLocale(locale)) return {}

    return {
        ...metadataHelper({
            locale,
            title: `${getTranslations(locale).storiesTitle} | Peanut`,
            description: getTranslations(locale).storiesSubtitle,
            canonical: `/${locale}/stories`,
            dynamicOg: true,
        }),
        alternates: {
            canonical: `/${locale}/stories`,
            languages: getAlternates('stories'),
        },
    }
}

export default async function StoriesIndexPage({ params }: PageProps) {
    const { locale } = await params
    if (!isValidLocale(locale)) notFound()

    const i18n = getTranslations(locale)
    const slugs = listPublishedSlugs('stories')

    const stories = slugs
        .map((slug) => {
            if (slug === 'index') return null // legacy stories/index/ directory
            const resolved = readPageContentLocalizedResolved<ContentFrontmatter>('stories', slug, locale)
            if (!resolved || resolved.content.frontmatter.published === false) return null
            return {
                slug,
                // The serving locale owns the prose, so link it directly.
                href: `/${resolved.lang}/stories/${encodeURIComponent(slug)}`,
                title: resolved.content.frontmatter.title,
                description: resolved.content.frontmatter.description,
                lang: resolved.lang,
            }
        })
        .filter(Boolean) as Array<{ slug: string; href: string; title: string; description: string; lang: string }>

    return (
        <ContentPage
            locale={locale}
            breadcrumbs={[
                { name: i18n.home, href: `/${locale}` },
                { name: i18n.stories, href: `/${locale}/stories` },
            ]}
        >
            <Hero title={i18n.storiesTitle} subtitle={i18n.storiesSubtitle} locale={locale} />
            <div className={`mx-auto mt-10 mb-8 ${HUB_WIDTH} px-6 md:mt-12 md:px-4`}>
                {stories.length === 0 ? (
                    <EmptyState icon="docs" title={i18n.noStoriesPublished} />
                ) : (
                    <div className="flex flex-col">
                        {stories.map((story, index) => {
                            const english = isEnglishFallback(story.lang, locale)
                            return (
                                <ContentLinkRow
                                    key={story.slug}
                                    href={story.href}
                                    title={story.title}
                                    description={story.description}
                                    index={index}
                                    total={stories.length}
                                    lang={english ? story.lang : undefined}
                                    languageLabel={english ? i18n.inEnglish : undefined}
                                />
                            )
                        })}
                    </div>
                )}
            </div>
        </ContentPage>
    )
}
