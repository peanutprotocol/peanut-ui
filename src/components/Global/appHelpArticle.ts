import { BASE_URL } from '@/constants/general.consts'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { isCapacitor, openExternalUrl } from '@/utils/capacitor'
import {
    appHelpArticlePath,
    appHelpPagePath,
    isHelpLocale,
    type AppHelpArticle,
    type AppHelpNode,
    type AppHelpSlug,
    type HelpLocale,
} from './appHelpTypes'

const MAX_HELP_NODE_DEPTH = 64

function isAppHelpNodeProps(value: unknown): boolean {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    return Object.values(value as Record<string, unknown>).every(
        (prop) => typeof prop === 'string' || typeof prop === 'number' || typeof prop === 'boolean'
    )
}

function isAppHelpNode(value: unknown, depth = 0): value is AppHelpNode {
    if (depth > MAX_HELP_NODE_DEPTH) return false
    if (typeof value === 'string') return true
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const node = value as Record<string, unknown>
    if (typeof node.t !== 'string' || node.t.length === 0 || node.t in Object.prototype) return false
    if (node.p !== undefined && !isAppHelpNodeProps(node.p)) return false
    if (node.c !== undefined && (!Array.isArray(node.c) || !node.c.every((child) => isAppHelpNode(child, depth + 1)))) {
        return false
    }
    return true
}

const appHelpArticleDecoder = customDecoder<AppHelpArticle>('GET /app-help/:locale/:slug.json', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    if (typeof record.title !== 'string' || !Array.isArray(record.body)) return null
    if (!record.body.every((node) => isAppHelpNode(node))) return null
    if (record.lang !== undefined && (typeof record.lang !== 'string' || !isHelpLocale(record.lang))) return null
    return body as AppHelpArticle
})

const articles = new Map<string, Promise<AppHelpArticle>>()
const loadedArticles = new Map<string, AppHelpArticle>()

export const getCachedAppHelpArticle = (slug: AppHelpSlug, locale: HelpLocale) =>
    loadedArticles.get(`${locale}/${slug}`) ?? null

async function fetchArticle(
    slug: AppHelpSlug,
    locale: HelpLocale,
    priority: RequestPriority
): Promise<AppHelpArticle | null> {
    const response = await fetch(appHelpArticlePath(slug, locale), { priority })
    if (!response.ok) return null
    const decoded = await decodeApiResponse(response, appHelpArticleDecoder, {
        route: '/app-help/:locale/:slug.json',
        method: 'GET',
        fallbackMessage: 'Invalid app help article',
    })
    return decoded.ok ? decoded.data : null
}

/**
 * Load one article in the reader's locale, or in English when that locale has
 * none. Rejects when neither exists. A loaded article is kept for the session;
 * a failed load is retried on the next open.
 */
export function loadAppHelpArticle(
    slug: AppHelpSlug,
    locale: HelpLocale,
    priority: RequestPriority = 'auto'
): Promise<AppHelpArticle> {
    const key = `${locale}/${slug}`
    const cached = articles.get(key)
    if (cached) return cached

    const pending = (async () => {
        const article =
            (await fetchArticle(slug, locale, priority)) ??
            (locale === 'en' ? null : await fetchArticle(slug, 'en', priority))
        if (!article) throw new Error(`App help article unavailable: ${slug}/${locale}`)
        loadedArticles.set(key, article)
        return article
    })()
    articles.set(key, pending)
    pending.catch(() => articles.delete(key))
    return pending
}

/**
 * Open the public help page instead of the drawer. Native opens the production
 * URL in the in-app browser, because the static export has no help pages. Web
 * opens a new tab, or navigates this tab when the browser blocks the tab.
 */
export function openAppHelpPage(slug: AppHelpSlug, locale: HelpLocale): void {
    const path = appHelpPagePath(slug, locale)
    if (isCapacitor()) {
        void openExternalUrl(`${BASE_URL}${path}`)
        return
    }
    const tab = window.open(path, '_blank')
    if (!tab) {
        window.location.assign(path)
        return
    }
    try {
        tab.opener = null
    } catch {
        // WebKit can return an already cross-origin proxy; the tab shows our own help page, so keep it
    }
}
