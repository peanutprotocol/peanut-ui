import { Suspense } from 'react'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { fetchEurUsdRate, fetchUsdArsRate, fetchUsdBrlRate } from '@/components/Marketing/StarLp/starLpFx'
import { FreelancerSalaryCalculator } from '@/components/Marketing/Tools/FreelancerSalaryCalculator'
import { FREELANCER_CALCULATOR_COPY, TOOL_METADATA_COPY } from '@/components/Marketing/Tools/toolsCopy'
import { BASE_URL } from '@/constants/general.consts'
import { HREFLANG_MAP } from '@/i18n/config'
import { toolPath } from '@/lib/seo/tool-paths'
import type { ToolLocale } from '@/lib/seo/tools.types'

const SLUG = 'freelancer-usd-salary-calculator' as const

export async function FreelancerSalaryCalculatorView({ locale }: { locale: ToolLocale }) {
    const [arsReading, brlQuote, eurUsdQuote] = await Promise.all([
        fetchUsdArsRate(),
        fetchUsdBrlRate(),
        fetchEurUsdRate(),
    ])

    const arsRate = arsReading.tier === 'live' ? (arsReading.quote?.rate ?? null) : null
    const brlRate = brlQuote?.rate ?? null
    // fetchEurUsdRate returns USD per 1 EUR; invert to EUR per 1 USD for USD -> EUR salary display.
    const eurRate = eurUsdQuote?.rate && eurUsdQuote.rate > 0 ? 1 / eurUsdQuote.rate : null

    const copy = FREELANCER_CALCULATOR_COPY[locale]
    const meta = TOOL_METADATA_COPY[SLUG][locale]
    const pageUrl = `${BASE_URL}${toolPath(SLUG, locale)}`
    const homeUrl = locale === 'en' ? BASE_URL : `${BASE_URL}/${locale}`
    const inLanguage = HREFLANG_MAP[locale]

    const toolSchema = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'WebApplication',
                name: meta.schemaName,
                url: pageUrl,
                inLanguage,
                applicationCategory: 'FinanceApplication',
                operatingSystem: 'Web',
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                description: meta.schemaDescription,
                publisher: { '@id': `${BASE_URL}/#organization` },
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Peanut', item: homeUrl },
                    {
                        '@type': 'ListItem',
                        position: 2,
                        name: meta.breadcrumbName,
                        item: pageUrl,
                    },
                ],
            },
        ],
    }

    return (
        <StarLpPage marketingPage="us-europe-accounts" locale={locale}>
            <JsonLd data={toolSchema} />
            <Suspense>
                <FreelancerSalaryCalculator
                    locale={locale}
                    rates={{ ARS: arsRate, BRL: brlRate, EUR: eurRate }}
                    fallbackRates={{ ARS: 1400, BRL: 5.8, EUR: 0.92 }}
                />
            </Suspense>

            <StarLpFaq
                id="faq"
                heading={copy.faqHeading}
                items={copy.faqs}
                inLanguage={inLanguage}
                footnote={copy.footnote}
            />
        </StarLpPage>
    )
}
