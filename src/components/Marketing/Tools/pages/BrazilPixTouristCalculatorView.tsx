import { Suspense } from 'react'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { fetchUsdBrlRate } from '@/components/Marketing/StarLp/starLpFx'
import { TouristPaymentCalculator } from '@/components/Marketing/Tools/TouristPaymentCalculator'
import { BRAZIL_CALCULATOR_COPY, TOOL_METADATA_COPY } from '@/components/Marketing/Tools/toolsCopy'
import { BASE_URL } from '@/constants/general.consts'
import { HREFLANG_MAP } from '@/i18n/config'
import { toolPath } from '@/lib/seo/tool-paths'
import type { ToolLocale } from '@/lib/seo/tools.types'

const SLUG = 'brazil-pix-tourist-calculator' as const

export async function BrazilPixTouristCalculatorView({ locale }: { locale: ToolLocale }) {
    const quote = await fetchUsdBrlRate()
    const liveRate = quote?.rate ?? null

    const copy = BRAZIL_CALCULATOR_COPY[locale]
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
        <StarLpPage marketingPage="qr-brazil" locale={locale}>
            <JsonLd data={toolSchema} />
            <Suspense>
                <TouristPaymentCalculator
                    locale={locale}
                    localCurrencyCode="BRL"
                    subtitle={liveRate !== null ? copy.leadLive : copy.leadFallback}
                    liveRate={liveRate}
                    fallbackRate={5.8}
                    qrPageHref="/qr-payments/brazil?utm_medium=content&utm_source=tools&utm_campaign=brazil-pix-calculator&utm_content=calc"
                    guideHref={`/${locale}/help/pix-without-cpf`}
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
