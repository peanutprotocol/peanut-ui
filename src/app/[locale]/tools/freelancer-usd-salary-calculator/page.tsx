import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { FreelancerSalaryCalculatorView } from '@/components/Marketing/Tools/pages/FreelancerSalaryCalculatorView'
import { isToolLocale, toolPath } from '@/lib/seo/tool-paths'
import { buildToolMetadata } from '@/lib/seo/tools'

export const dynamic = 'force-dynamic'

const SLUG = 'freelancer-usd-salary-calculator' as const

interface PageProps {
    params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params
    if (locale === 'en' || !isToolLocale(locale)) return {}
    return buildToolMetadata(SLUG, locale)
}

export default async function LocalizedFreelancerSalaryCalculatorPage({ params }: PageProps) {
    const { locale } = await params
    if (locale === 'en') permanentRedirect(toolPath(SLUG, 'en'))
    if (!isToolLocale(locale)) notFound()
    return <FreelancerSalaryCalculatorView locale={locale} />
}
