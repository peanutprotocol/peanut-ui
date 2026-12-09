import { Suspense } from 'react'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { fetchUsdBrlRate } from '@/components/Marketing/StarLp/starLpFx'
import type { StarLpFaqItem } from '@/components/Marketing/StarLp/starLp.types'
import { TouristPaymentCalculator } from '@/components/Marketing/Tools/TouristPaymentCalculator'
import { BASE_URL } from '@/constants/general.consts'

export const dynamic = 'force-dynamic'

const PAGE_PATH = '/tools/brazil-pix-tourist-calculator'

export const metadata = metadataHelper({
    title: 'Brazil Pix Tourist Calculator (No CPF vs Card) | Peanut',
    description:
        'Compare paying Pix QR codes in Brazil with Peanut (no CPF, 0% IOF charged by Peanut) vs a foreign credit or debit card. Free live BRL/USD travel calculator.',
    canonical: PAGE_PATH,
    dynamicOg: true,
    ogTitle: 'Brazil Pix Tourist Calculator',
    ogSubtitle: 'Compare Pix without a CPF (0% IOF) vs foreign credit cards live.',
    locale: 'en',
})

const FAQS: StarLpFaqItem[] = [
    {
        id: 'no-cpf',
        question: 'Can foreigners pay Pix without a CPF?',
        answer: 'Yes. Verify once with your passport, add digital dollars, and scan supported Pix QRs or pay Pix keys with no CPF or Brazilian bank.',
    },
    {
        id: 'iof',
        question: 'Does Peanut charge IOF or a fee on Pix?',
        answer: 'No. For non-residents, Peanut adds no fee and charges no IOF. You see the locked exchange rate before confirming.',
    },
    {
        id: 'speed',
        question: 'How fast do Pix payments settle?',
        answer: 'Pix settles in reais in seconds, 24/7, and the merchant sees a normal Pix payment.',
    },
]

export default async function BrazilPixTouristCalculatorPage() {
    const quote = await fetchUsdBrlRate()
    const liveRate = quote?.rate ?? null
    const rateTimestamp = quote?.fetchedAt

    const toolSchema = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'WebApplication',
                name: 'Brazil Pix Tourist Calculator (No CPF vs Foreign Card)',
                url: `${BASE_URL}${PAGE_PATH}`,
                applicationCategory: 'FinanceApplication',
                operatingSystem: 'Web',
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                description:
                    'Free calculator comparing live Peanut Pix QR rates for foreigners (no CPF, no IOF charged by Peanut) against foreign credit and debit cards in Brazil.',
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
        <StarLpPage>
            <JsonLd data={toolSchema} />
            <section className="bg-background-page px-4 pt-24 pb-16 md:px-8 md:pt-32">
                <div className="mx-auto mb-10 max-w-3xl text-center">
                    <p className="mb-3 text-label-m tracking-wide text-foreground-secondary uppercase">
                        Free Travel Tool · Live BRL/USD Rate
                    </p>
                    <h1 className="text-heading-l text-foreground-primary md:text-heading-xl">
                        Brazil Pix Tourist Calculator
                    </h1>
                    <p className="mt-4 text-body-l text-foreground-secondary">
                        Compare paying Pix QR codes and Pix keys in Brazil with Peanut (no CPF needed, no IOF charged by
                        Peanut) against your foreign credit or debit card.
                    </p>
                </div>

                <Suspense>
                    <TouristPaymentCalculator
                        countryName="Brazil"
                        qrNetworkName="Pix"
                        localCurrencyCode="BRL"
                        localCurrencySymbol="R$"
                        liveRate={liveRate}
                        fallbackRate={5.8}
                        rateTimestamp={rateTimestamp}
                        defaultAmountUsd={1000}
                        defaultCardFxFeePct={3}
                        defaultCardRateGapPct={0}
                        cardRateGapLabel="Assumed card network spread vs Pix rate (optional)"
                        cardRateGapHint="Adjust 0%–5% for your card network's BRL markup or cash/Pix discount at local shops."
                        presets={[
                            { label: '$30 Beach & Lunch', usd: 30 },
                            { label: '$250 Weekend', usd: 250 },
                            { label: '$1,000 2-Week Trip', usd: 1000 },
                            { label: '$2,500 Month', usd: 2500 },
                        ]}
                        ctaHref="/qr-payments/brazil?utm_medium=content&utm_source=tools&utm_campaign=brazil-pix-calculator&utm_content=calc"
                        ctaLabel="Pay Pix in Brazil with Peanut"
                        qrPageHref="/qr-payments/brazil"
                        qrPageLabel="Pay Pix without a CPF"
                        guideHref="/en/help/pix-without-cpf"
                        guideLabel="Read the full Pix without CPF guide"
                    />
                </Suspense>
            </section>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" />
            <div className="bg-background-page px-4 pb-12 md:px-8">
                <p className="mx-auto max-w-4xl text-body-xs text-foreground-secondary">
                    Tax information on this page is general information, not tax advice. Tax treatment depends on the
                    transaction, your circumstances, and current rules. Consult a qualified tax professional about your
                    situation.
                </p>
            </div>
        </StarLpPage>
    )
}
