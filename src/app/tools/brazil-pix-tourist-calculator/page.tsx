import { Suspense } from 'react'
import Image from 'next/image'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { HeroBackNav } from '@/components/Marketing/HeroBackNav'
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
    title: 'Brazil Pix Tourist Calculator (Live BRL/USD Rate, No CPF) | Peanut',
    description:
        'Estimate paying Pix QR codes in Brazil with Peanut (no CPF, 0% IOF charged by Peanut) using the live BRL/USD rate. Free travel calculator.',
    canonical: PAGE_PATH,
    dynamicOg: true,
    ogTitle: 'Brazil Pix Tourist Calculator',
    ogSubtitle: 'Live BRL/USD Pix QR calculator for travelers — no CPF required.',
    locale: 'en',
})

const TAX_DISCLAIMER =
    'Tax information on this page is general information, not tax advice. Tax treatment depends on the transaction, your circumstances, and current rules. Consult a qualified tax professional about your situation.'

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
                name: 'Brazil Pix Tourist Calculator (Live BRL/USD Rate, No CPF)',
                url: `${BASE_URL}${PAGE_PATH}`,
                applicationCategory: 'FinanceApplication',
                operatingSystem: 'Web',
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                description:
                    "Free calculator showing Peanut's live Pix QR rate for foreigners in Brazil (no CPF required, no IOF charged by Peanut).",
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
            <div className="relative">
                <HeroBackNav fallbackHref="/qr-payments/brazil" />
                <div className="mx-auto max-w-xl px-4 pt-6 pb-0 md:pt-10">
                    <Image
                        src="/images/tools/br-pix-calc-hero.jpg"
                        width={128}
                        height={128}
                        alt="Peanut mascot paying Pix at a kiosk in Brazil"
                        priority
                        className="mx-auto h-28 w-28 object-contain mix-blend-multiply md:h-32 md:w-32"
                    />
                    <h1 className="mt-2 text-center text-heading-m text-foreground-primary md:text-heading-l">
                        Brazil Pix Calculator
                    </h1>
                    <p className="mt-2 text-center text-body-m text-foreground-secondary">
                        See your live Pix rate in Brazil — no CPF needed.
                    </p>
                    <div className="mt-6">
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
                                defaultCardFxFeePct={0}
                                defaultCardRateGapPct={0}
                                cardRateGapLabel=""
                                cardRateGapHint=""
                                hideCardComparison
                                presets={[
                                    { label: '$50', usd: 50 },
                                    { label: '$250', usd: 250 },
                                    { label: '$1,000', usd: 1000 },
                                ]}
                                ctaHref="/qr-payments/brazil?utm_medium=content&utm_source=tools&utm_campaign=brazil-pix-calculator&utm_content=calc"
                                ctaLabel="Pay Pix in Brazil with Peanut"
                                qrPageHref="/qr-payments/brazil"
                                qrPageLabel="Pay Pix without a CPF"
                                guideHref="/en/help/pix-without-cpf"
                                guideLabel="Pix without CPF guide"
                            />
                        </Suspense>
                    </div>
                </div>
            </div>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" footnote={TAX_DISCLAIMER} />
        </StarLpPage>
    )
}
