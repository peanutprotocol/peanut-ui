// client-safe: tools.ts builds metadata, which needs node:crypto, so client components import from here
import { TOOL_LOCALES, TOOL_SLUGS, type ToolLocale, type ToolSlug } from './tools.types'

export function isToolLocale(locale: string): locale is ToolLocale {
    return (TOOL_LOCALES as readonly string[]).includes(locale)
}

export function isToolSlug(slug: string): slug is ToolSlug {
    return (TOOL_SLUGS as readonly string[]).includes(slug)
}

export function toolPath(slug: ToolSlug, locale: ToolLocale): string {
    return locale === 'en' ? `/tools/${slug}` : `/${locale}/tools/${slug}`
}
