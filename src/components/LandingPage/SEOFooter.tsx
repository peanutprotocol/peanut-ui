import Link from 'next/link'
import { twMerge } from '@/utils/tw'
import manifest from '@/content/generated/footer-manifest.json'
import { isGoneMarketingPath } from '@/constants/gone-routes.consts'
import { getTranslations, t } from '@/i18n'
import { DEFAULT_LOCALE, type Locale, type Translations } from '@/i18n/types'
import { resolveContentHref } from '@/lib/content'
import { isToolLocale, toolPath } from '@/lib/seo/tool-paths'
import { countryIso2 } from '@/data/seo/country-display'
import { localizedCountryName, ptBrFromPreposition } from '@/utils/country-name.utils'

// Server-only SEO footer driven by the content manifest
// (peanut-content/generated/footer-manifest.json). The manifest is bundled at
// build time, while locale ownership is resolved against the content mirror.

interface ManifestEntry {
    slug: string
    name: string
    href: string
    external?: boolean
}

function FooterSection({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div>
            <h3 className="mb-3 text-label-m text-white">{title}</h3>
            <ul className="space-y-1">{children}</ul>
        </div>
    )
}

/**
 * Manifest "resources" entries that now live elsewhere in the footer, so the
 * remainder can be folded into "Learn More" without duplicating a link:
 *  - terms → a stale Notion export, superseded by the /terms page in Legal below
 *  - jobs  → already a top-level link in the footer nav above
 */
const RESOURCES_MOVED_ELSEWHERE = new Set(['terms', 'jobs'])

/**
 * The manifest ships two pricing links into "Learn More" — the `pricing`
 * resource (/pricing) and the `fees-pricing` article (/help/fees-pricing) —
 * which read as a duplicate pair. The resource keeps the slot under the
 * clearer name; the article is dropped from the footer, not deleted.
 */
const ARTICLES_DROPPED_AS_DUPLICATES = new Set(['fees-pricing'])

/**
 * Manifest names are authored in English only, so Learn More labels come from
 * the catalog by manifest slug. A slug missing here (a new manifest entry)
 * shows its English manifest name until it gets a catalog key.
 */
const LEARN_MORE_LABELS: Record<string, keyof Translations> = {
    help: 'helpCenter',
    pricing: 'footerLinkPricing',
    'supported-networks': 'footerLinkSupportedNetworks',
    'digital-nomads': 'footerLinkDigitalNomads',
    families: 'footerLinkFamilies',
    'remote-workers': 'footerLinkRemoteWorkers',
    verification: 'footerLinkVerification',
}

/**
 * Every published legal document, in the order a reader needs them: the two
 * that bind all users first, then the card-programme docs. Card applicants see
 * these inline at signing time (CardTermsScreen), but app-store review and the
 * issuer both expect them permanently reachable, which is what this column is.
 * Hrefs are authored `/en/…`. The content resolver localizes translated prose
 * and keeps missing translations on the locale that owns them.
 */
const LEGAL_LINKS: Array<{ slug: string; href: string; label: (i18n: Translations) => string }> = [
    { slug: 'terms', href: '/en/terms', label: (i18n) => i18n.footerTerms },
    { slug: 'privacy', href: '/en/privacy', label: (i18n) => i18n.footerPrivacy },
    { slug: 'card-terms-us', href: '/en/card-terms-us', label: (i18n) => i18n.footerCardTermsUs },
    {
        slug: 'card-terms-international',
        href: '/en/card-terms-international',
        label: (i18n) => i18n.footerCardTermsInternational,
    },
    { slug: 'card-esign', href: '/en/card-esign', label: (i18n) => i18n.footerCardEsign },
    { slug: 'card-privacy', href: '/en/card-privacy', label: (i18n) => i18n.footerCardPrivacy },
    {
        slug: 'card-prohibited-activities',
        href: '/en/card-prohibited-activities',
        label: (i18n) => i18n.footerCardProhibitedActivities,
    },
]

function FooterLink({ href, external, children }: { href: string; external?: boolean; children: React.ReactNode }) {
    if (external) {
        return (
            <li>
                <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-body-xs text-white underline underline-offset-2 [text-decoration-skip-ink:none] hover:text-foreground-inverse-secondary"
                >
                    {children}
                </a>
            </li>
        )
    }
    return (
        <li>
            {/* prefetch={false}: Next prefetches every Link in the viewport, and this
            footer maps over dozens of country/route pages. Prefetching an app
            route also pulls its client chunks, which is how the wallet bundle and
            the Sentry SDK were arriving on the landing page after being removed
            from its own graph. Navigation fetches on click instead. */}
            {/* skip-ink off + an offset: the browser default breaks the rule
                around descenders, so the "g" in a link looked un-underlined. */}
            <Link
                prefetch={false}
                href={href}
                className="text-body-xs text-white underline underline-offset-2 [text-decoration-skip-ink:none] hover:text-foreground-inverse-secondary"
            >
                {children}
            </Link>
        </li>
    )
}

export function SEOFooter({
    locale = DEFAULT_LOCALE,
    padForStickyCta = false,
}: { locale?: Locale; padForStickyCta?: boolean } = {}) {
    const i18n = getTranslations(locale)
    const sendTo = (manifest.sendMoney?.to ?? []) as ManifestEntry[]
    // The manifest may still list a retired corridor; it answers 410.
    const sendFrom = ((manifest.sendMoney?.from ?? []) as ManifestEntry[]).filter(
        (entry) => !isGoneMarketingPath(entry.href)
    )
    const compare = (manifest.compare ?? []) as ManifestEntry[]
    const articles = (((manifest as Record<string, unknown>).articles ?? []) as ManifestEntry[]).filter(
        (entry) => !ARTICLES_DROPPED_AS_DUPLICATES.has(entry.slug)
    )
    const resources = (manifest.resources ?? []) as ManifestEntry[]
    const hasSendMoney = sendTo.length > 0 || sendFrom.length > 0
    // What's left of "Resources" rides on top of "Learn More" — the column
    // itself is gone, its slot in the 4-up grid taken by Legal.
    const learnMoreResources = resources.filter((entry) => !RESOURCES_MOVED_ELSEWHERE.has(entry.slug))

    const link = (entry: ManifestEntry) => (entry.external ? entry.href : resolveContentHref(entry.href, locale))
    // Manifest country names are English short forms ("UK", "US"). en keeps them;
    // other locales name the country from the ISO-2 code on its country page.
    const countryName = (entry: ManifestEntry) =>
        locale === DEFAULT_LOCALE
            ? entry.name
            : localizedCountryName(locale, countryIso2(entry.slug)?.toUpperCase(), entry.name)
    // pt-BR footerSendFrom is "Enviar {name}": the preposition carries the article.
    const fromName = (entry: ManifestEntry) =>
        locale === 'pt-br'
            ? `${ptBrFromPreposition(countryIso2(entry.slug))} ${countryName(entry)}`
            : countryName(entry)
    const learnMoreLabel = (entry: ManifestEntry) => {
        const key = LEARN_MORE_LABELS[entry.slug]
        return key ? i18n[key] : entry.name
    }
    const toolLocale = isToolLocale(locale) ? locale : 'en'

    // pb-24 clears the fixed StickyMobileCTA, which only the landing
    // (home, /lp) renders — every other route keeps the plain py-8.
    return (
        <nav
            aria-label={i18n.footerSiteDirectory}
            className={twMerge('bg-black px-6 py-8 md:px-16', padForStickyCta && 'pb-24 md:pb-8')}
        >
            <div className="grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-4">
                {hasSendMoney && (
                    <FooterSection title={i18n.sendMoney}>
                        {sendTo.map((entry) => (
                            <FooterLink key={`to-${entry.slug}`} href={link(entry)}>
                                {t(i18n.footerSendTo, { name: countryName(entry) })}
                            </FooterLink>
                        ))}
                        {sendFrom.map((entry) => (
                            <FooterLink key={`from-${entry.slug}`} href={link(entry)}>
                                {t(i18n.footerSendFrom, { name: fromName(entry) })}
                            </FooterLink>
                        ))}
                    </FooterSection>
                )}

                {compare.length > 0 && (
                    <FooterSection title={i18n.footerCompare}>
                        {compare.map((entry) => (
                            <FooterLink key={entry.slug} href={link(entry)}>
                                {t(i18n.footerPeanutVs, { name: entry.name })}
                            </FooterLink>
                        ))}
                    </FooterSection>
                )}

                {(articles.length > 0 || learnMoreResources.length > 0) && (
                    <FooterSection title={i18n.footerLearnMoreSection}>
                        {learnMoreResources.map((entry) => (
                            <FooterLink key={`resource-${entry.slug}`} href={link(entry)} external={entry.external}>
                                {learnMoreLabel(entry)}
                            </FooterLink>
                        ))}
                        {/* Sits directly under Supported Networks, at the end of
                            the resource links and before the articles. */}
                        <FooterLink href={`/${locale}/status`}>{i18n.footerStatus}</FooterLink>
                        <FooterLink href={toolPath('argentina-tourist-payment-calculator', toolLocale)}>
                            {i18n.footerArgentinaQrCalculator}
                        </FooterLink>
                        <FooterLink href={toolPath('brazil-pix-tourist-calculator', toolLocale)}>
                            {i18n.footerBrazilPixCalculator}
                        </FooterLink>
                        <FooterLink href={toolPath('freelancer-usd-salary-calculator', toolLocale)}>
                            {i18n.footerFreelancerSalaryCalculator}
                        </FooterLink>
                        <FooterLink href="https://www.google.com/preferences/favorites?q=peanut.me" external>
                            {i18n.footerGoogleFavorites}
                        </FooterLink>
                        {articles.map((entry) => (
                            <FooterLink key={entry.slug} href={link(entry)}>
                                {learnMoreLabel(entry)}
                            </FooterLink>
                        ))}
                    </FooterSection>
                )}

                <FooterSection title={i18n.footerLegalSection}>
                    {LEGAL_LINKS.map((entry) => (
                        <FooterLink key={entry.slug} href={resolveContentHref(entry.href, locale)}>
                            {entry.label(i18n)}
                        </FooterLink>
                    ))}
                </FooterSection>
            </div>
        </nav>
    )
}
