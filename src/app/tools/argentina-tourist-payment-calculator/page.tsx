import { Suspense } from 'react'
import Image from 'next/image'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { HeroBackNav } from '@/components/Marketing/HeroBackNav'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { fetchUsdArsCardRate, fetchUsdArsRate } from '@/components/Marketing/StarLp/starLpFx'
import type { StarLpFaqItem } from '@/components/Marketing/StarLp/starLp.types'
import { TouristPaymentCalculator } from '@/components/Marketing/Tools/TouristPaymentCalculator'
import { BASE_URL } from '@/constants/general.consts'

export const dynamic = 'force-dynamic'

const PAGE_PATH = '/tools/argentina-tourist-payment-calculator'

export const metadata = metadataHelper({
    title: 'Argentina Tourist Payment Calculator (QR vs Card) | Peanut',
    description:
        'Compare paying Mercado Pago QR with Peanut (no DNI, live Peanut ARS/USD rate) against your foreign card in Argentina. Free travel calculator.',
    canonical: PAGE_PATH,
    dynamicOg: true,
    ogTitle: 'Argentina Tourist Payment Calculator',
    ogSubtitle: 'Live Peanut Mercado Pago QR rate vs your foreign card in Argentina.',
    locale: 'en',
})

const FAQS: StarLpFaqItem[] = [
    {
        id: 'how-it-works',
        question: 'How does paying Mercado Pago QR without a DNI work?',
        answer: 'Verify once with your passport, add digital dollars, and scan supported Mercado Pago merchant QR codes. MODO and Cuenta DNI QRs are not supported.',
    },
    {
        id: 'card-vs-qr',
        question: 'Why can a foreign card cost more than Mercado Pago QR?',
        answer: 'Many foreign cards add 1%–3% FX fees and settle at the foreign-card tourist rate, which can return fewer pesos per dollar than Peanut.',
    },
    {
        id: 'peanut-fee',
        question: 'Does Peanut charge a fee on QR payments?',
        answer: 'No separate Peanut fee. You review the exact peso amount, dollar amount, and locked exchange rate in the app before confirming.',
    },
]

export default async function ArgentinaTouristCalculatorPage() {
    const [reading, cardRate] = await Promise.all([fetchUsdArsRate(), fetchUsdArsCardRate()])
    const liveRate = reading.tier === 'live' ? (reading.quote?.rate ?? null) : null
    const rateTimestamp = reading.tier === 'live' ? reading.quote?.fetchedAt : undefined
    const liveCardRate = cardRate?.rate ?? null
    const liveCardSourceLabel = cardRate?.sourceLabel ?? ''
    const cardRateTimestamp = cardRate?.effectiveAt ?? cardRate?.fetchedAt

    const toolSchema = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'WebApplication',
                name: 'Argentina Tourist Payment Calculator (Mercado Pago QR vs Foreign Card)',
                url: `${BASE_URL}${PAGE_PATH}`,
                applicationCategory: 'FinanceApplication',
                operatingSystem: 'Web',
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                description:
                    "Free calculator comparing Peanut's live Mercado Pago QR rate (no DNI required) against a foreign card in Argentina.",
                publisher: { '@id': `${BASE_URL}/#organization` },
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Peanut', item: BASE_URL },
                    {
                        '@type': 'ListItem',
                        position: 2,
                        name: 'Argentina Tourist Payment Calculator',
                        item: `${BASE_URL}${PAGE_PATH}`,
                    },
                ],
            },
        ],
    }

    return (
        <StarLpPage marketingPage="qr-argentina">
            <JsonLd data={toolSchema} />
            <div className="relative">
                <HeroBackNav fallbackHref="/qr-payments/argentina" />
                <div className="mx-auto max-w-xl px-4 pt-6 pb-0 md:pt-10">
                    <Image
                        src="/images/tools/ar-qr-calc-hero.jpg"
                        width={128}
                        height={128}
                        alt="Peanut mascot paying a Mercado Pago QR code"
                        priority
                        className="mx-auto h-28 w-28 object-contain mix-blend-multiply md:h-32 md:w-32"
                    />
                    <h1 className="mt-2 text-center text-heading-m text-foreground-primary md:text-heading-l">
                        Argentina QR Calculator
                    </h1>
                    <p className="mt-2 text-center text-body-m text-foreground-secondary">
                        See how much more you get paying Mercado Pago QRs with Peanut.
                    </p>
                    <div className="mt-6">
                        <Suspense>
                            <TouristPaymentCalculator
                                countryName="Argentina"
                                qrNetworkName="Mercado Pago"
                                localCurrencyCode="ARS"
                                localCurrencySymbol="AR$"
                                liveRate={liveRate}
                                fallbackRate={1200}
                                rateTimestamp={rateTimestamp}
                                liveCardRate={liveCardRate}
                                liveCardSourceLabel={liveCardSourceLabel}
                                cardRateTimestamp={cardRateTimestamp}
                                defaultAmountUsd={1000}
                                defaultCardFxFeePct={3}
                                defaultCardRateGapPct={0}
                                cardRateGapLabel="Card network spread"
                                cardRateGapHint="Adjust 0%–10% to match your bank's daily spread."
                                presets={[
                                    { label: '$50', usd: 50 },
                                    { label: '$250', usd: 250 },
                                    { label: '$1,000', usd: 1000 },
                                ]}
                                ctaHref="/qr-payments/argentina?utm_medium=content&utm_source=tools&utm_campaign=argentina-tourist-calculator&utm_content=calc"
                                ctaLabel="Pay Mercado Pago QRs with Peanut"
                                qrPageHref="/qr-payments/argentina"
                                qrPageLabel="Pay Mercado Pago QRs without DNI"
                                guideHref="/en/help/mercadopago-without-dni"
                                guideLabel="Mercado Pago without DNI guide"
                            />
                        </Suspense>
                    </div>
                </div>
            </div>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" />
        </StarLpPage>
    )
}
