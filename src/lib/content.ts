// Unified content loader for peanut-ui's src/content/ submodule
// (a downstream mirror of mono/content/, authored in peanutprotocol/mono —
// see mono/content/_system/ARCHITECTURE.md for the full system).
//
// Public API (all read from the mirror):
//   readPageContent(intent, slug, lang)         → content/{intent}/{slug}/{lang}.md
//   readPageContentLocalized(intent, slug, lang)→ same, with locale fallback chain
//   readSingletonContent(intent, lang)          → content/{intent}/{lang}.md
//   readCorridorContent(dst, src, lang)         → content/send-to/{dst}/from/{src}/{lang}.md
//   listContentSlugs(intent)                    → directory scan of content/{intent}/
//   listCorridorOrigins(dst)                    → directory scan of content/send-to/{dst}/from/
//   listPublishedSlugs(intent)                  → same as listContentSlugs, gated by frontmatter
//   listAllContent(locale)                      → cross-type aggregator for the /content hub
//
// Entity data (mono/content/_system/data/*) and product facts (mono/product/)
// are not in the mirror by design — see mono/CONTRIBUTING.md → Trust tiers.
// Anything peanut-ui needs from those trees must be denormalized into
// generated content frontmatter at generation time.
//
// Implements locale fallback chains per BCP 47 codes.

import fs from 'fs'
import path from 'path'
import matter from 'gray-matter'
import { FULL_SITE_LOCALES, SUPPORTED_LOCALES, type Locale } from '@/i18n/types'
import { isValidLocale } from '@/i18n/config'
import { resolvePermanentRedirectPath } from '@/lib/seo/redirects'
import type { PageCardInput } from '@/features/social-preview/types'
import { LOCALIZED_TOOL_LOCALES, TOOL_SLUGS } from '@/lib/seo/tools.types'

const CONTENT_ROOT = path.join(process.cwd(), 'src/content')

// --- Locale fallback chains ---
// es-419 → en
// es-ar → es-419 → en (only ~34/240 slugs have real AR prose)
// pt-br, zh-hans → en
//
// Retired es-es keeps its chain so content files that still carry that suffix
// resolve during the mirror lag; the route itself 301s to es-419.

const FALLBACK_CHAINS: Record<string, string[]> = {
    en: [],
    'es-419': ['en'],
    'es-ar': ['es-419', 'en'],
    'es-es': ['es-419', 'en'],
    'pt-br': ['en'],
    'zh-hans': ['en'],
}

/** Get ordered list of locales to try (requested locale first, then fallbacks) */
export function getLocaleFallbacks(locale: string): string[] {
    return [locale, ...(FALLBACK_CHAINS[locale] ?? ['en'])]
}

// --- Content availability (drives hreflang, canonicals and the sitemap) ---
// A locale URL is only advertised when that locale's own file is published; a page
// served through the fallback chain canonicalizes to the locale that actually
// provides the prose, so fallback URLs never compete with the real one.

/** Is content/{intent}/{slug}/{locale}.md published for this exact locale? */
export function hasPageContent(intent: string, slug: string, locale: string): boolean {
    return isPublished(readPageContent(intent, slug, locale))
}

/** Is content/send-to/{destination}/from/{origin}/{locale}.md published? */
export function hasCorridorContent(destination: string, origin: string, locale: string): boolean {
    return isPublished(readCorridorContent(destination, origin, locale))
}

/** Is content/{intent}/{locale}.md published for this exact locale? */
export function hasSingletonContent(intent: string, locale: string): boolean {
    return isPublished(readSingletonContent(intent, locale))
}

/**
 * Locale whose file actually serves this page — first published file in the fallback chain.
 * es-es files are not a route locale, so the chain skips them.
 */
export function contentLocaleFor(intent: string, slug: string, lang: string): Locale {
    for (const locale of getLocaleFallbacks(lang)) {
        if (isValidLocale(locale) && hasPageContent(intent, slug, locale)) return locale
    }
    return 'en'
}

export function corridorLocaleFor(destination: string, origin: string, lang: string): Locale {
    for (const locale of getLocaleFallbacks(lang)) {
        if (isValidLocale(locale) && hasCorridorContent(destination, origin, locale)) return locale
    }
    return 'en'
}

export function singletonLocaleFor(intent: string, lang: string): Locale {
    for (const locale of getLocaleFallbacks(lang)) {
        if (isValidLocale(locale) && hasSingletonContent(intent, locale)) return locale
    }
    return 'en'
}

const CONTENT_ROUTE_LOCALES = new Set([...SUPPORTED_LOCALES, 'es-es'])
const PEANUT_PRODUCTION_ORIGIN = 'https://peanut.me'
const SINGLETON_CONTENT_SLUGS = new Set(['pricing', 'supported-networks', 'press'])

let legalContentSlugs: Set<string> | null = null
function isLegalContentSlug(slug: string): boolean {
    legalContentSlugs ??= new Set(listContentSlugs('legal'))
    return legalContentSlugs.has(slug)
}

// Links must only target pages their routes will actually serve, so ownership
// requires a published file, not just an existing one — routes notFound() on
// `published: false`.

function existingPageLocale(intent: string, slug: string, locale: Locale): string | null {
    for (const lang of getLocaleFallbacks(locale)) {
        if (hasPageContent(intent, slug, lang)) return lang
    }
    return null
}

function existingCorridorLocale(destination: string, origin: string, locale: Locale): string | null {
    for (const lang of getLocaleFallbacks(locale)) {
        if (hasCorridorContent(destination, origin, lang)) return lang
    }
    return null
}

function existingSingletonLocale(intent: string, locale: Locale): string | null {
    for (const lang of getLocaleFallbacks(locale)) {
        if (hasSingletonContent(intent, lang)) return lang
    }
    return null
}

function decodedSegment(segment: string): string {
    try {
        return decodeURIComponent(segment)
    } catch {
        return segment
    }
}

/** Return the locale that owns the content behind a localized marketing path. */
function contentOwnerForPath(encodedSegments: string[], locale: Locale): string | null {
    // Content directories are named in decoded form; hrefs arrive encoded.
    const segments = encodedSegments.map(decodedSegment)
    if (segments.length === 1) {
        const slug = segments[0]
        if (isLegalContentSlug(slug)) return existingPageLocale('legal', slug, locale)
        if (SINGLETON_CONTENT_SLUGS.has(slug)) return existingSingletonLocale(slug, locale)
        return existingPageLocale('countries', slug, locale)
    }

    if (segments.length === 4 && segments[0] === 'send-money-from' && segments[2] === 'to') {
        return existingCorridorLocale(segments[3], segments[1], locale)
    }

    if (segments.length !== 2) return null

    const [route, rawSlug] = segments
    switch (route) {
        case 'send-money-to':
            return existingPageLocale('send-to', rawSlug, locale)
        case 'receive-money-from':
            return existingPageLocale('receive-from', rawSlug, locale)
        case 'compare': {
            const slug = rawSlug.startsWith('peanut-vs-') ? rawSlug.slice('peanut-vs-'.length) : ''
            return slug ? existingPageLocale('compare', slug, locale) : null
        }
        case 'deposit': {
            const slug = rawSlug.replace(/^(?:from-|via-)/, '')
            return slug !== rawSlug ? existingPageLocale('deposit', slug, locale) : null
        }
        case 'pay-with':
        case 'help':
        case 'use-cases':
        case 'stories':
        case 'withdraw':
        case 'blog':
            return existingPageLocale(route, rawSlug, locale)
        default:
            return null
    }
}

// App-level routes the valid-links list offers to content authors. They have
// no locale variants — a forced /{locale}/ prefix lands in the [country]
// catch-all and 404s (`/es-ar/card`), so they must pass through bare.
// Exported so scripts/generate-valid-links.ts (what content may link) and
// scripts/verify-content.ts (what links pass validation) stay in sync with
// this resolver — /card drifted out of the verifier once already.
// 'shhhhh' stays while older content still links it; it resolves to /peanut-card below.
export const LOCALE_NEUTRAL_APP_ROUTES = new Set([
    'card',
    'peanut-card',
    'shhhhh',
    'careers',
    'us-europe-accounts',
    'request-links',
    'self-custody',
])

const LOCALE_NEUTRAL_PREFIXES = new Set(['tools', 'qr-payments'])

function isLocaleNeutralPath(segments: string[]): boolean {
    if (segments.length === 0) return false
    const first = decodedSegment(segments[0])
    if (segments.length === 1 && LOCALE_NEUTRAL_APP_ROUTES.has(first)) return true
    return segments.length >= 2 && LOCALE_NEUTRAL_PREFIXES.has(first)
}

function resolveLocalizedToolPath(segments: string[], locale: Locale): string | null {
    if (segments.length !== 2 || decodedSegment(segments[0]) !== 'tools') return null
    const slug = decodedSegment(segments[1])
    if (!(TOOL_SLUGS as readonly string[]).includes(slug)) return null
    if ((LOCALIZED_TOOL_LOCALES as readonly string[]).includes(locale)) {
        return `/${locale}/tools/${slug}`
    }
    return `/tools/${slug}`
}

function contentPathSegments(pathname: string): { segments: string[]; strippedLocale: string | null } {
    const segments = pathname.split('/').filter(Boolean)
    let strippedLocale: string | null = null
    if (segments[0] && CONTENT_ROUTE_LOCALES.has(segments[0].toLowerCase())) {
        strippedLocale = segments[0].toLowerCase()
        segments.shift()
    }
    return { segments, strippedLocale }
}

/**
 * Localize an internal content href, then point it at the locale that owns its
 * prose. Locale-native hubs and paths without content files keep the requested
 * locale. Exact https://peanut.me content URLs retain their absolute form and
 * follow the same rules when authored under /en/; non-en absolute URLs are
 * deliberate locale pins and only move to a content owner. True external
 * links, same-origin non-content URLs and anchors pass through.
 */
export function resolveContentHref(href: string, locale: Locale): string {
    if (!href.startsWith('/')) {
        let absoluteHref: URL
        try {
            absoluteHref = new URL(href)
        } catch {
            return href
        }
        if (absoluteHref.origin !== PEANUT_PRODUCTION_ORIGIN) return href

        const { segments, strippedLocale } = contentPathSegments(absoluteHref.pathname)
        const toolTargetLocale =
            strippedLocale &&
            strippedLocale !== 'en' &&
            (LOCALIZED_TOOL_LOCALES as readonly string[]).includes(strippedLocale)
                ? (strippedLocale as Locale)
                : locale
        const localizedTool = resolveLocalizedToolPath(segments, toolTargetLocale)
        if (localizedTool) {
            return `${PEANUT_PRODUCTION_ORIGIN}${resolvePermanentRedirectPath(localizedTool)}${absoluteHref.search}${absoluteHref.hash}`
        }
        if (isLocaleNeutralPath(segments)) {
            const barePath = `/${segments.join('/')}`
            return `${PEANUT_PRODUCTION_ORIGIN}${resolvePermanentRedirectPath(barePath)}${absoluteHref.search}${absoluteHref.hash}`
        }
        const owner = contentOwnerForPath(segments, locale)
        const targetLocale = owner ?? (strippedLocale === 'en' ? locale : null)
        if (!targetLocale) return href

        const ownedPath = `/${[targetLocale, ...segments].join('/')}`
        return `${PEANUT_PRODUCTION_ORIGIN}${resolvePermanentRedirectPath(ownedPath)}${absoluteHref.search}${absoluteHref.hash}`
    }
    if (href.startsWith('//')) return href

    const suffixIndex = href.search(/[?#]/)
    const pathname = suffixIndex === -1 ? href : href.slice(0, suffixIndex)
    const suffix = suffixIndex === -1 ? '' : href.slice(suffixIndex)
    const { segments } = contentPathSegments(pathname)
    const localizedTool = resolveLocalizedToolPath(segments, locale)
    if (localizedTool) {
        return `${resolvePermanentRedirectPath(localizedTool)}${suffix}`
    }
    if (isLocaleNeutralPath(segments)) {
        const barePath = `/${segments.join('/')}`
        return `${resolvePermanentRedirectPath(barePath)}${suffix}`
    }

    const owner = contentOwnerForPath(segments, locale)
    const targetLocale = owner ?? locale
    const localizedPath = `/${[targetLocale, ...segments].join('/')}`
    return `${resolvePermanentRedirectPath(localizedPath)}${suffix}`
}

/** Only published translations qualify for hreflang, even when draft files exist. */
export function availableContentLocales(intent: string, slug: string): Locale[] {
    return SUPPORTED_LOCALES.filter((locale) => hasPageContent(intent, slug, locale))
}

export function availableCorridorLocales(destination: string, origin: string): Locale[] {
    return SUPPORTED_LOCALES.filter((locale) => hasCorridorContent(destination, origin, locale))
}

export function availableSingletonLocales(intent: string): Locale[] {
    return SUPPORTED_LOCALES.filter((locale) => hasSingletonContent(intent, locale))
}

// The help hub has built-in copy for full-site languages. Other locales opt in via help/{locale}.md.
export function helpHubLocales(): Locale[] {
    return SUPPORTED_LOCALES.filter(
        (locale) => FULL_SITE_LOCALES.some((lang) => lang === locale) || hasSingletonContent('help', locale)
    )
}

// --- Caches ---
// In development, skip caching so content changes are picked up without restart.

const isDev = process.env.NODE_ENV === 'development'

const pageCache = new Map<string, unknown>()

// --- Core types ---

export interface MarkdownContent<T = Record<string, unknown>> {
    frontmatter: T
    body: string
}

/** Common frontmatter fields shared by all generated marketing content pages. */
export interface ContentFrontmatter {
    title: string
    description: string
    /** The page's subject in the page language (country, competitor, method): the social card's Knerd word */
    name?: string
    /** Overrides the Knerd word of the page's social card */
    og_kicker?: string
    published?: boolean
    generated_at?: string | Date
    schema_types?: string[]
    date?: string | Date
    published_at?: string | Date
    last_updated?: string | Date
}

/** What a content page tells its social preview card (plan section 2.3) */
export const contentCard = (frontmatter: Pick<ContentFrontmatter, 'name' | 'og_kicker'>): PageCardInput => ({
    kicker: frontmatter.og_kicker,
    entity: frontmatter.name,
})

/** content/team/en.md frontmatter shape — /press is the sole consumer since /team was removed. */
export interface TeamMember {
    slug: string
    name: string
    role: string
    bio: string
    image?: string
    social?: {
        linkedin?: string
        twitter?: string
        github?: string
    }
}

export interface TeamFrontmatter {
    members?: TeamMember[]
}

// --- Low-level readers ---

function parseMarkdownFile<T = Record<string, unknown>>(filePath: string): MarkdownContent<T> | null {
    try {
        const raw = fs.readFileSync(filePath, 'utf8')
        const { data, content } = matter(raw)
        return { frontmatter: data as T, body: content.trim() }
    } catch {
        return null
    }
}

// --- Page content readers (content/{intent}/{slug}/{lang}.md) ---

/** Read generated page content from content/{intent}/{slug}/{lang}.md */
export function readPageContent<T = Record<string, unknown>>(
    intent: string,
    slug: string,
    lang: string
): MarkdownContent<T> | null {
    const key = `page:${intent}/${slug}/${lang}`
    if (!isDev && pageCache.has(key)) return pageCache.get(key) as MarkdownContent<T> | null

    const filePath = path.join(CONTENT_ROOT, 'content', intent, slug, `${lang}.md`)
    const result = parseMarkdownFile<T>(filePath)
    pageCache.set(key, result)
    return result
}

/** Read page content with locale fallback, returning which locale served it. */
export function readPageContentLocalizedResolved<T = Record<string, unknown>>(
    intent: string,
    slug: string,
    lang: string
): { content: MarkdownContent<T>; lang: string } | null {
    for (const locale of getLocaleFallbacks(lang)) {
        const content = readPageContent<T>(intent, slug, locale)
        // Published, not merely present — `existingPageLocale` picks the first
        // PUBLISHED locale, so returning an unpublished file here made the hubs
        // and the renderer disagree: links pointed at a page that rendered empty.
        if (isPublished(content as MarkdownContent<PublishableContent> | null)) {
            return { content: content as MarkdownContent<T>, lang: locale }
        }
    }
    return null
}

/**
 * A help article's title without its site suffix. The frontmatter title is the
 * browser-tab title, and every locale ends it with its own " | …" suffix
 * ("Peanut Help", "Ayuda Peanut", "Ajuda Peanut", "Peanut").
 */
export function helpArticleTitle(frontmatterTitle: string): string {
    return frontmatterTitle.replace(/\s*\|[^|]*$/, '')
}

/** Read page content with locale fallback */
export function readPageContentLocalized<T = Record<string, unknown>>(
    intent: string,
    slug: string,
    lang: string
): MarkdownContent<T> | null {
    return readPageContentLocalizedResolved<T>(intent, slug, lang)?.content ?? null
}

/** Read corridor content: content/send-to/{destination}/from/{origin}/{lang}.md */
export function readCorridorContent<T = Record<string, unknown>>(
    destination: string,
    origin: string,
    lang: string
): MarkdownContent<T> | null {
    const key = `corridor:${destination}/from/${origin}/${lang}`
    if (!isDev && pageCache.has(key)) return pageCache.get(key) as MarkdownContent<T> | null

    const filePath = path.join(CONTENT_ROOT, 'content/send-to', destination, 'from', origin, `${lang}.md`)
    const result = parseMarkdownFile<T>(filePath)
    pageCache.set(key, result)
    return result
}

/** Read corridor content with locale fallback */
export function readCorridorContentLocalized<T = Record<string, unknown>>(
    destination: string,
    origin: string,
    lang: string
): MarkdownContent<T> | null {
    for (const locale of getLocaleFallbacks(lang)) {
        const content = readCorridorContent<T>(destination, origin, locale)
        if (content) return content
    }
    return null
}

// --- Directory scanners (replaces _index.yaml) ---

/** List all content slugs for an intent by scanning content/{intent}/ */
export function listContentSlugs(intent: string): string[] {
    const dir = path.join(CONTENT_ROOT, 'content', intent)
    try {
        return fs.readdirSync(dir).filter((f) => {
            const stat = fs.statSync(path.join(dir, f))
            return stat.isDirectory()
        })
    } catch {
        return []
    }
}

/** List corridor origins for a destination: content/send-to/{destination}/from/ */
export function listCorridorOrigins(destination: string): string[] {
    const dir = path.join(CONTENT_ROOT, 'content/send-to', destination, 'from')
    try {
        return fs.readdirSync(dir).filter((f) => {
            const stat = fs.statSync(path.join(dir, f))
            return stat.isDirectory()
        })
    } catch {
        return []
    }
}

// --- Publication status ---

interface PublishableContent {
    published?: boolean
}

/** Check if content is published (defaults to true if field missing) */
export function isPublished(content: MarkdownContent<PublishableContent> | null): boolean {
    if (!content) return false
    return content.frontmatter.published !== false
}

/** List published content slugs for an intent */
export function listPublishedSlugs(intent: string): string[] {
    return listContentSlugs(intent).filter((slug) => {
        const content = readPageContent<PublishableContent>(intent, slug, 'en')
        return isPublished(content)
    })
}

// --- Singleton content readers (content/{intent}/{lang}.md — no slug subdir) ---

/** Read singleton content directly: content/{intent}/{lang}.md */
export function readSingletonContent<T = Record<string, unknown>>(
    intent: string,
    lang: string
): MarkdownContent<T> | null {
    const key = `singleton:${intent}/${lang}`
    if (!isDev && pageCache.has(key)) return pageCache.get(key) as MarkdownContent<T> | null

    const filePath = path.join(CONTENT_ROOT, 'content', intent, `${lang}.md`)
    const result = parseMarkdownFile<T>(filePath)
    pageCache.set(key, result)
    return result
}

/** Read singleton content with locale fallback */
export function readSingletonContentLocalized<T = Record<string, unknown>>(
    intent: string,
    lang: string
): MarkdownContent<T> | null {
    for (const locale of getLocaleFallbacks(lang)) {
        const content = readSingletonContent<T>(intent, locale)
        if (content) return content
    }
    return null
}

// --- Content freshness ---

/** gray-matter parses unquoted YAML timestamps as Date objects. */
function parseContentDate(value: unknown): Date | undefined {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = new Date(value)
        return Number.isNaN(parsed.getTime()) ? undefined : parsed
    }
    return undefined
}

/** Authored publication date, independent of content regeneration. */
export function contentPublishedAt(
    content: Pick<MarkdownContent<ContentFrontmatter>, 'frontmatter'> | null
): Date | undefined {
    return parseContentDate(content?.frontmatter.published_at) ?? parseContentDate(content?.frontmatter.date)
}

/** Last known source change for sitemap entries; omit it when no source date exists. */
export function contentModifiedAt(content: MarkdownContent<ContentFrontmatter> | null): Date | undefined {
    return parseContentDate(content?.frontmatter.last_updated) ?? contentPublishedAt(content)
}

/** Emit article metadata only when the source declares an article schema. */
export function contentArticleMetadata(content: Pick<MarkdownContent<ContentFrontmatter>, 'frontmatter'>, url: string) {
    const { frontmatter } = content
    const schemaType = frontmatter.schema_types?.includes('BlogPosting')
        ? ('BlogPosting' as const)
        : frontmatter.schema_types?.includes('Article')
          ? ('Article' as const)
          : undefined
    if (!schemaType) return undefined

    return {
        title: frontmatter.title,
        description: frontmatter.description,
        url,
        schemaType,
        datePublished: contentPublishedAt(content)?.toISOString(),
        dateModified: parseContentDate(frontmatter.last_updated)?.toISOString(),
    }
}

// --- Content hub: cross-intent listing ---

export type ContentItemType = 'blog' | 'stories' | 'use-cases' | 'compare'

export interface ContentItem {
    type: ContentItemType
    slug: string
    title: string
    description: string
    href: string
    /** Locale the file was actually resolved to (via fallback chain). v2 lang chip filters on this. */
    lang: Locale
    /** Blog-only — ISO date string for sorting. */
    date?: string
    tags?: string[]
}

interface HubFrontmatter {
    title?: string
    description?: string
    published?: boolean
    date?: string | Date
    tags?: string[]
}

function coerceDate(date: unknown): string | undefined {
    if (date instanceof Date) return date.toISOString().split('T')[0]
    if (typeof date === 'string' && date) return date
    return undefined
}

function hrefFor(type: ContentItemType, slug: string, locale: Locale): string {
    if (type === 'compare') return `/${locale}/compare/peanut-vs-${encodeURIComponent(slug)}`
    return `/${locale}/${type}/${encodeURIComponent(slug)}`
}

const HUB_TYPES: ContentItemType[] = ['blog', 'stories', 'use-cases', 'compare']

/**
 * Collect a single ContentItem per (type, slug) for the given locale, resolved via the fallback
 * chain. Drops items where the frontmatter sets `published: false`. v1 ignores `item.lang`; v2
 * language chip filters on it.
 */
export function listAllContent(locale: Locale): ContentItem[] {
    const items: ContentItem[] = []

    for (const type of HUB_TYPES) {
        for (const slug of listContentSlugs(type)) {
            if (slug === 'index') continue // legacy stories/index/ directory
            const resolved = readPageContentLocalizedResolved<HubFrontmatter>(type, slug, locale)
            if (!resolved) continue
            const { content } = resolved
            const lang = resolved.lang as Locale
            if (content.frontmatter.published === false) continue

            items.push({
                type,
                slug,
                title: content.frontmatter.title ?? slug,
                description: content.frontmatter.description ?? '',
                href: hrefFor(type, slug, lang),
                lang,
                date: type === 'blog' ? coerceDate(content.frontmatter.date) : undefined,
                tags: Array.isArray(content.frontmatter.tags) ? content.frontmatter.tags : undefined,
            })
        }
    }

    // Blog first (sorted by date desc), then stories/use-cases/compare alphabetical.
    const typeOrder: Record<ContentItemType, number> = { blog: 0, stories: 1, 'use-cases': 2, compare: 3 }
    return items.sort((a, b) => {
        if (a.type !== b.type) return typeOrder[a.type] - typeOrder[b.type]
        if (a.type === 'blog') {
            return new Date(b.date ?? 0).getTime() - new Date(a.date ?? 0).getTime()
        }
        return a.title.localeCompare(b.title)
    })
}
