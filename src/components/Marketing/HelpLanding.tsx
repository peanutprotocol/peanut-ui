'use client'

import { useState, useMemo, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import { Callout } from '@/components/0_Bruddle/Callout'
import { SearchInput } from '@/components/SearchInput'
import { ContentLinkRow } from './ContentLinkRow'
import { HUB_WIDTH } from './constants'
import { isCapacitor } from '@/utils/capacitor'
import { isNativeHelpContext } from '@/utils/native-help-context'
import { showCrispLauncher } from '@/utils/crisp-launcher'
import { isEnglishFallback } from '@/i18n/englishFallback'
import { matchesSearch, matchRank, searchWords, type SearchableArticle } from './helpSearch'

interface HelpArticle extends SearchableArticle {
    slug: string
    href: string
    /** Locale that owns the prose — differs from the hub's when the fallback served it. */
    lang: string
}

interface HelpLandingStrings {
    searchPlaceholder: string
    clearSearch: string
    noResults: string
    cantFind: string
    cantFindDesc: string
    /** Label on an article the fallback serves in English, e.g. "En inglés". */
    inEnglish: string
}

interface HelpLandingProps {
    articles: HelpArticle[]
    categories: string[]
    /** The hub's locale, to spot articles served in another language. */
    locale: string
    /** Every label comes from the page, which already holds the locale catalog.
     *  Reading '@/i18n' here instead would ship all catalogs to the client. */
    strings: HelpLandingStrings
}

function CategoryRows({ articles, locale, inEnglish }: { articles: HelpArticle[]; locale: string; inEnglish: string }) {
    return (
        <div className="flex flex-col">
            {articles.map((article, i) => {
                const english = isEnglishFallback(article.lang, locale)
                return (
                    <ContentLinkRow
                        key={article.slug}
                        href={article.href}
                        title={article.title}
                        description={article.description}
                        index={i}
                        total={articles.length}
                        lang={english ? article.lang : undefined}
                        languageLabel={english ? inEnglish : undefined}
                    />
                )
            })}
        </div>
    )
}

export default function HelpLanding({ articles, categories, locale, strings }: HelpLandingProps) {
    const [searchTerm, setSearchTerm] = useState('')
    // The static page cannot know whether it was opened by the native app.
    // Reveal browser-only support instructions after that context is resolved.
    const [showSupportCallout, setShowSupportCallout] = useState(false)
    const searchParams = useSearchParams()

    // Auto-open Crisp chat when ?chat=open (e.g. redirected from /support)
    useEffect(() => {
        setShowSupportCallout(!(isCapacitor() || isNativeHelpContext()))
        if (searchParams.get('chat') !== 'open') return
        const interval = setInterval(() => {
            if (window.$crisp) {
                showCrispLauncher()
                window.$crisp.push(['do', 'chat:open'])
                clearInterval(interval)
            }
        }, 200)
        return () => clearInterval(interval)
    }, [searchParams])

    // best match first, between categories as well as inside one; equals keep the page order
    const { filteredArticles, filteredCategories } = useMemo(() => {
        const words = searchWords(searchTerm)
        const matches = words.length ? articles.filter((a) => matchesSearch(a, words)) : articles
        const ranked = [...matches].sort((a, b) => matchRank(a, words) - matchRank(b, words))
        const bestRank = (category: string) =>
            Math.min(...ranked.filter((a) => a.category === category).map((a) => matchRank(a, words)))
        return {
            filteredArticles: ranked,
            // a category without a match ranks Infinity and is left out
            filteredCategories: categories
                .filter((c) => bestRank(c) < Infinity)
                .sort((a, b) => bestRank(a) - bestRank(b)),
        }
    }, [articles, categories, searchTerm])

    return (
        <>
            {/* Search */}
            <div className={`mx-auto mt-10 mb-8 ${HUB_WIDTH} px-6 md:mt-12 md:px-4`}>
                <SearchInput
                    value={searchTerm}
                    onChange={setSearchTerm}
                    onClear={() => setSearchTerm('')}
                    placeholder={strings.searchPlaceholder}
                    aria-label={strings.searchPlaceholder}
                    clearLabel={strings.clearSearch}
                />
            </div>

            {/* Articles by category */}
            <div className={`mx-auto ${HUB_WIDTH} px-6 md:px-4`}>
                {filteredCategories.length > 0 ? (
                    <div className="flex flex-col gap-10">
                        {filteredCategories.map((category) => (
                            <section key={category}>
                                <h2 className="mb-4 text-label-m text-foreground-secondary uppercase">{category}</h2>
                                <CategoryRows
                                    articles={filteredArticles.filter((a) => a.category === category)}
                                    locale={locale}
                                    inEnglish={strings.inEnglish}
                                />
                            </section>
                        ))}
                    </div>
                ) : (
                    <EmptyState icon="search" title={strings.noResults} />
                )}

                {/* Contact CTA */}
                {showSupportCallout && (
                    <Callout priority="helper" title={strings.cantFind} className="my-8">
                        {strings.cantFindDesc}
                    </Callout>
                )}
            </div>
        </>
    )
}
