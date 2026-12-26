import type { MetadataRoute } from 'next'
import { BASE_URL } from '@/constants/general.consts'
import { SUPPORTED_LOCALES } from '@/i18n/types'
import {
    CARD_IMAGE_CRAWL_ALLOW_PATHS,
    GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS,
    MARKETING_CRAWL_ALLOW_PATHS,
    ROBOTS_DISALLOWED_PATHS,
    isProductionDomain,
} from '@/constants/seo-route-policy'

// Paths kept out of the index: the API surface, the SDK bundle, and the
// auth-gated app routes. Used by the `*`, Googlebot, and AI-crawler groups;
// Twitterbot is the one deliberate exemption (see its comment). Mind the
// footgun when editing: a crawler only ever obeys the single most specific
// group that matches it, so a named group that omits a path silently opts
// that crawler out of it.
export default function robots(): MetadataRoute.Robots {
    // Block indexing on staging, preview deploys, and non-production domains.
    // Fail-closed on the RAW env (see isProductionDomain) — BASE_URL falls
    // back to production and would open indexing on an unset environment.
    if (!isProductionDomain(process.env.NEXT_PUBLIC_BASE_URL)) {
        return {
            rules: [{ userAgent: '*', disallow: ['/'] }],
        }
    }

    const disallowedPaths = [...ROBOTS_DISALLOWED_PATHS]
    // Every group that repeats the disallows also repeats these allows, or the
    // bare '/request' and '/qr' prefixes would hide the marketing pages.
    const marketingAllows = [...MARKETING_CRAWL_ALLOW_PATHS]
    // A named group does not inherit `*`, so every group lists the card images.
    const cardImageAllows = [...CARD_IMAGE_CRAWL_ALLOW_PATHS]

    return {
        rules: [
            // Twitterbot is DELIBERATELY unrestricted (empty disallow): it
            // fetches user-shared app URLs (claim links, payment requests,
            // receipts) to render link-preview cards on X, and it does not
            // index. Restricting it would break card unfurls on exactly the
            // links users share most.
            {
                userAgent: 'Twitterbot',
                allow: cardImageAllows,
                disallow: [],
            },

            // The shared disallows are repeated here on purpose: Googlebot
            // obeys this group INSTEAD of the `*` group, so without them it
            // would treat every auth-gated route as crawlable.
            {
                userAgent: 'Googlebot',
                allow: [...cardImageAllows, ...GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS, ...marketingAllows],
                disallow: disallowedPaths,
            },

            // AI search engine crawlers — explicitly welcome on all marketing
            // and content pages, blocked from the same app/transactional
            // surface as everyone else (they have no business in claim links,
            // receipts, or KYC — and their answers should cite content pages).
            {
                userAgent: [
                    'GPTBot',
                    'ChatGPT-User',
                    'OAI-SearchBot',
                    'PerplexityBot',
                    'Perplexity-User',
                    'ClaudeBot',
                    'Claude-SearchBot',
                    'Claude-User',
                    'Google-Extended',
                    'Applebot-Extended',
                    'DuckAssistBot',
                    'MistralAI-User',
                    'Meta-ExternalAgent',
                    'Meta-ExternalFetcher',
                    'Amazonbot',
                ],
                allow: ['/', ...marketingAllows, ...cardImageAllows],
                disallow: disallowedPaths,
            },

            // Default rules for all crawlers
            {
                userAgent: '*',
                allow: [
                    '/',
                    '/careers',
                    '/privacy',
                    '/terms',
                    // Exact app shells currently present in search indexes.
                    // Narrow crawling lets engines process and refresh noindex.
                    ...GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS,
                    ...marketingAllows,
                    ...cardImageAllows,
                    // SEO routes (all locale-prefixed)
                    ...SUPPORTED_LOCALES.map((l) => `/${l}/`),
                ],
                disallow: disallowedPaths,
            },

            // A named group does not inherit `*`, so repeat the shared blocks.
            {
                userAgent: 'AhrefsBot',
                allow: [...marketingAllows, ...cardImageAllows],
                disallow: disallowedPaths,
                crawlDelay: 10,
            },
            {
                userAgent: 'SemrushBot',
                allow: [...marketingAllows, ...cardImageAllows],
                disallow: disallowedPaths,
                crawlDelay: 10,
            },
            {
                userAgent: 'MJ12bot',
                allow: [...marketingAllows, ...cardImageAllows],
                disallow: disallowedPaths,
                crawlDelay: 10,
            },
        ],
        sitemap: `${BASE_URL}/sitemap.xml`,
    }
}
