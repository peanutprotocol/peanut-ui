import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { BrazilPixTouristCalculatorView } from '@/components/Marketing/Tools/pages/BrazilPixTouristCalculatorView'
import { isToolLocale, toolPath } from '@/lib/seo/tool-paths'
import { buildToolMetadata } from '@/lib/seo/tools'

export const dynamic = 'force-dynamic'

const SLUG = 'brazil-pix-tourist-calculator' as const

interface PageProps {
    params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params
    if (locale === 'en' || !isToolLocale(locale)) return {}
    return buildToolMetadata(SLUG, locale)
}

export default async function LocalizedBrazilPixTouristCalculatorPage({ params }: PageProps) {
    const { locale } = await params
    if (locale === 'en') permanentRedirect(toolPath(SLUG, 'en'))
    if (!isToolLocale(locale)) notFound()
    return <BrazilPixTouristCalculatorView locale={locale} />
}
