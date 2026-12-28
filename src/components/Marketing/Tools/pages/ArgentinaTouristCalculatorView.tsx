import { Suspense } from 'react'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { fetchUsdArsCardRate, fetchUsdArsRate } from '@/components/Marketing/StarLp/starLpFx'
import { STAR_LP_FX_LIVE_MAX_AGE_MS } from '@/components/Marketing/StarLp/starLpFx.utils'
import { TouristPaymentCalculator } from '@/components/Marketing/Tools/TouristPaymentCalculator'
import { ARGENTINA_CALCULATOR_COPY, TOOL_METADATA_COPY } from '@/components/Marketing/Tools/toolsCopy'
import { BASE_URL } from '@/constants/general.consts'
import { HREFLANG_MAP } from '@/i18n/config'
import { toolPath } from '@/lib/seo/tool-paths'
import type { ToolLocale } from '@/lib/seo/tools.types'

const SLUG = 'argentina-tourist-payment-calculator' as const

export async function ArgentinaTouristCalculatorView({ locale }: { locale: ToolLocale }) {
    const [reading, cardReading] = await Promise.all([fetchUsdArsRate(), fetchUsdArsCardRate()])
    // In an outage fetchUsdArsCardRate returns a snapshot that can be hours old. Only a live one may be compared.
    const cardRate =
        cardReading && Date.now() - Date.parse(cardReading.fetchedAt) <= STAR_LP_FX_LIVE_MAX_AGE_MS ? cardReading : null
    const liveRate = (reading.tier === 'live' ? (reading.quote?.rate ?? null) : null) ?? cardRate?.peanutRate ?? null

    const copy = ARGENTINA_CALCULATOR_COPY[locale]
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
        <StarLpPage marketingPage="qr-argentina" locale={locale}>
            <JsonLd data={toolSchema} />
            <Suspense>
                <TouristPaymentCalculator
                    locale={locale}
                    localCurrencyCode="ARS"
                    liveRate={liveRate}
                    liveCardRate={cardRate?.rate ?? null}
                    qrPageHref="/qr-payments/argentina?utm_medium=content&utm_source=tools&utm_campaign=argentina-tourist-calculator&utm_content=calc"
                    guideHref={`/${locale}/help/mercadopago-without-dni`}
                />
            </Suspense>

            <StarLpFaq id="faq" heading={copy.faqHeading} items={copy.faqs} inLanguage={inLanguage} />
        </StarLpPage>
    )
}
