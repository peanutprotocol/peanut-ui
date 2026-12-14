import { BASE_URL } from '@/constants/general.consts'
import { socialPreview } from '@/features/social-preview/social-preview'
import type { PageCardInput, SocialPreview } from '@/features/social-preview/types'
import { IOS_APP_STORE_ID } from '@/constants/migration.consts'
import { isNoindexRoute } from '@/constants/seo-route-policy'
import { OG_LOCALE_MAP } from '@/i18n/config'
import { type Locale } from '@/i18n/types'
import { type Metadata } from 'next'

/**
 * Safari's Smart App Banner. The app gets the page's canonical URL, never the
 * request URL: reading the query string would make static pages dynamic.
 */
export function smartAppBanner(canonical: string): NonNullable<Metadata['itunes']> {
    return { appId: IOS_APP_STORE_ID, appArgument: new URL(canonical, BASE_URL).href }
}

export function generateMetadata({
    title,
    description,
    dynamicOg = false,
    ogSubtitle,
    keywords,
    canonical,
    locale,
    card,
    preview: ownPreview,
}: {
    title: string
    description: string
    /** Draw the page's own headline card (H1-H10). Without it the page gets the site default card. */
    dynamicOg?: boolean
    /** Line under the headline card's kicker when the headline gives none */
    ogSubtitle?: string
    /** What the page says about its own card: kicker, the name to lift into Knerd, art (plan 2.3) */
    card?: PageCardInput
    keywords?: string
    /** Canonical URL path (e.g. '/careers') or full URL. Resolved against metadataBase. */
    canonical?: string
    /**
     * Language of the page's prose — emits og:locale + og:locale:alternate.
     * Content routes pass the locale whose file serves the page, not the URL
     * locale: a pt-br URL served from the English file is English.
     */
    locale?: Locale
    /** The page's own card (blog posts). Without it the page gets the site default card. */
    preview?: SocialPreview
}): Metadata {
    // the page's own card (blog), else its headline card, else D-A, in the language of the page's prose
    const preview =
        ownPreview ??
        (dynamicOg
            ? socialPreview({
                  kind: 'page',
                  locale: locale ?? 'en',
                  title,
                  description,
                  canonical,
                  headline: title,
                  subline: ogSubtitle,
                  card,
              })
            : socialPreview({ kind: 'default', locale, title, description }))

    return {
        title,
        description,
        metadataBase: new URL(BASE_URL),
        icons: { icon: '/favicon.ico' },
        keywords,
        openGraph: {
            ...preview.openGraph,
            url: canonical ? `${BASE_URL}${canonical}` : BASE_URL,
            ...(locale
                ? {
                      locale: OG_LOCALE_MAP[locale],
                      alternateLocale: Object.entries(OG_LOCALE_MAP)
                          .filter(([key]) => key !== locale)
                          .map(([, value]) => value),
                  }
                : {}),
        },
        twitter: preview.twitter,
        applicationName: process.env.NODE_ENV === 'development' ? 'Peanut Dev' : 'Peanut',
        ...(canonical ? { alternates: { canonical } } : {}),
        // Public pages only: app routes have no canonical or sit under an app prefix.
        ...(canonical && !isNoindexRoute(new URL(canonical, BASE_URL).pathname)
            ? { itunes: smartAppBanner(canonical) }
            : {}),
    }
}
