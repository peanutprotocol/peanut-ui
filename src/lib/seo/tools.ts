import type { Metadata } from 'next'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { TOOL_METADATA_COPY } from '@/components/Marketing/Tools/toolsCopy'
import { BASE_URL } from '@/constants/general.consts'
import { splitHeadline } from '@/features/social-preview/kinds/page'
import type { PageCardInput } from '@/features/social-preview/types'
import { HREFLANG_MAP } from '@/i18n/config'
import {
    LOCALIZED_TOOL_LOCALES,
    TOOL_LOCALES,
    TOOL_SLUGS,
    type LocalizedToolLocale,
    type ToolLocale,
    type ToolSlug,
} from './tools.types'

export { LOCALIZED_TOOL_LOCALES, TOOL_LOCALES, TOOL_SLUGS, type LocalizedToolLocale, type ToolLocale, type ToolSlug }

export function isToolLocale(locale: string): locale is ToolLocale {
    return (TOOL_LOCALES as readonly string[]).includes(locale)
}

export function isToolSlug(slug: string): slug is ToolSlug {
    return (TOOL_SLUGS as readonly string[]).includes(slug)
}

export function toolPath(slug: ToolSlug, locale: ToolLocale): string {
    return locale === 'en' ? `/tools/${slug}` : `/${locale}/tools/${slug}`
}

/**
 * Mutual 5-tag hreflang map for a calculator page:
 * x-default & en -> /tools/{slug}, plus es-419, es-AR, pt-BR.
 */
export function getToolAlternates(slug: ToolSlug): Record<string, string> {
    const enUrl = `${BASE_URL}${toolPath(slug, 'en')}`
    const alternates: Record<string, string> = {
        'x-default': enUrl,
        en: enUrl,
    }
    for (const locale of LOCALIZED_TOOL_LOCALES) {
        alternates[HREFLANG_MAP[locale]] = `${BASE_URL}${toolPath(slug, locale)}`
    }
    return alternates
}

type ToolCard = { art: PageCardInput['art']; country: Record<ToolLocale, string> }
const CALCULATOR_CHIP: Record<ToolLocale, string> = {
    en: 'Calculator',
    'es-419': 'Calculadora',
    'es-ar': 'Calculadora',
    'pt-br': 'Calculadora',
}
// The country calculators name their country on the link-preview card. The salary calculator is about
// no single place, so its card draws the page title.
const COUNTRY_CARDS: Partial<Record<ToolSlug, ToolCard>> = {
    'argentina-tourist-payment-calculator': {
        art: 'ar-mate',
        country: { en: 'Argentina', 'es-419': 'Argentina', 'es-ar': 'Argentina', 'pt-br': 'Argentina' },
    },
    'brazil-pix-tourist-calculator': {
        art: 'br-tucano',
        country: { en: 'Brazil', 'es-419': 'Brasil', 'es-ar': 'Brasil', 'pt-br': 'Brasil' },
    },
}
// English word order puts the country first, so its card lines are written out
const ENGLISH_CARD_LINES: Partial<Record<ToolSlug, PageCardInput>> = {
    'argentina-tourist-payment-calculator': {
        pre: 'Tourist payments in',
        line: 'Compare QR with your foreign card',
    },
    'brazil-pix-tourist-calculator': {
        pre: 'Pix for tourists in',
        line: 'See the dollar cost of a Pix payment',
    },
}

function toolCard(slug: ToolSlug, locale: ToolLocale): PageCardInput {
    const chip = CALCULATOR_CHIP[locale]
    const own = COUNTRY_CARDS[slug]
    if (!own) return { chip }
    const { ogTitle, ogSubtitle } = TOOL_METADATA_COPY[slug][locale]
    const country = own.country[locale]
    return {
        chip,
        art: own.art,
        kicker: country.toUpperCase(),
        ...(locale === 'en'
            ? ENGLISH_CARD_LINES[slug]
            : { pre: splitHeadline(ogTitle, country)?.pre, line: ogSubtitle }),
    }
}

export function buildToolMetadata(slug: ToolSlug, locale: ToolLocale): Metadata {
    const copy = TOOL_METADATA_COPY[slug][locale]
    const canonical = toolPath(slug, locale)
    return {
        ...metadataHelper({
            title: copy.title,
            description: copy.description,
            canonical,
            dynamicOg: true,
            ogSubtitle: copy.ogSubtitle,
            card: toolCard(slug, locale),
            locale,
        }),
        alternates: {
            canonical,
            languages: getToolAlternates(slug),
        },
    }
}
