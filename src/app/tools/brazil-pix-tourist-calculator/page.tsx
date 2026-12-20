import { Suspense } from 'react'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { fetchUsdBrlRate } from '@/components/Marketing/StarLp/starLpFx'
import type { StarLpFaqItem } from '@/components/Marketing/StarLp/starLp.types'
import { TouristPaymentCalculator } from '@/components/Marketing/Tools/TouristPaymentCalculator'
import { BASE_URL } from '@/constants/general.consts'

// 5-min ISR matches STAR_LP_FX_REVALIDATE_S so cold visitors and crawlers get
// edge-cached HTML (~150ms) instead of blocking on a cold upstream FX fetch.
export const revalidate = 300

const PAGE_PATH = '/tools/brazil-pix-tourist-calculator'

export const metadata = metadataHelper({
    title: 'Brazil Pix Tourist Calculator (BRL/USD Rate, No CPF) | Peanut',
    description: 'Enter a price in reais to estimate a Pix payment in Brazil with Peanut. No CPF needed.',
    canonical: PAGE_PATH,
    dynamicOg: true,
    ogTitle: 'Brazil Pix Tourist Calculator',
    ogSubtitle: 'See the dollar cost of a Pix payment in reais, without a CPF.',
    locale: 'en',
})

const TAX_DISCLAIMER =
    'Tax information on this page is general information, not tax advice. Tax treatment depends on the transaction, your circumstances, and current rules. Consult a qualified tax professional about your situation.'

const FAQS: StarLpFaqItem[] = [
    {
        id: 'no-cpf',
        question: 'Can I pay without a CPF?',
        answer: 'Yes. Verify with your passport and a selfie, then add dollars to Peanut.',
    },
    {
        id: 'pix',
        question: 'How do I pay with Pix?',
        answer: 'Scan a Pix QR code or enter a Pix key. Check the amount in reais and confirm.',
    },
    {
        id: 'iof',
        question: 'Does Peanut charge IOF?',
        answer: 'Your balance is in digital dollars. Peanut does not charge IOF. The rate and fees shown before you confirm are the full cost.',
    },
]

export default async function BrazilPixTouristCalculatorPage() {
    const quote = await fetchUsdBrlRate()
    const liveRate = quote?.rate ?? null

    const toolSchema = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'WebApplication',
                name: 'Brazil Pix Tourist Calculator (BRL/USD Rate, No CPF)',
                url: `${BASE_URL}${PAGE_PATH}`,
                applicationCategory: 'FinanceApplication',
                operatingSystem: 'Web',
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                description: 'Estimate the dollar cost of a Pix payment in reais in Brazil with Peanut.',
                publisher: { '@id': `${BASE_URL}/#organization` },
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Peanut', item: BASE_URL },
                    {
                        '@type': 'ListItem',
                        position: 2,
                        name: 'Brazil Pix Tourist Calculator',
                        item: `${BASE_URL}${PAGE_PATH}`,
                    },
                ],
            },
        ],
    }

    return (
        <StarLpPage marketingPage="qr-brazil">
            <JsonLd data={toolSchema} />
            <Suspense>
                <TouristPaymentCalculator
                    localCurrencyCode="BRL"
                    subtitle={
                        liveRate !== null
                            ? 'Scan Pix QR codes in Brazil — no CPF needed.'
                            : 'Estimate Pix QR payments in Brazil — no CPF needed.'
                    }
                    liveRate={liveRate}
                    fallbackRate={5.8}
                    hideCardComparison
                    qrPageHref="/qr-payments/brazil?utm_medium=content&utm_source=tools&utm_campaign=brazil-pix-calculator&utm_content=calc"
                    guideHref="/en/help/pix-without-cpf"
                />
            </Suspense>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" footnote={TAX_DISCLAIMER} />
        </StarLpPage>
    )
}
