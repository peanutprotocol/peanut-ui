import { Suspense } from 'react'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { fetchUsdArsRate } from '@/components/Marketing/StarLp/starLpFx'
import type { StarLpFaqItem } from '@/components/Marketing/StarLp/starLp.types'
import { TouristPaymentCalculator } from '@/components/Marketing/Tools/TouristPaymentCalculator'
import { BASE_URL } from '@/constants/general.consts'

export const dynamic = 'force-dynamic'

const PAGE_PATH = '/tools/argentina-tourist-payment-calculator'

export const metadata = metadataHelper({
    title: 'Argentina Tourist Payment Calculator (QR vs Card) | Peanut',
    description:
        'Estimate paying Mercado Pago QR with Peanut (no DNI, live Peanut ARS/USD rate) vs a hypothetical foreign card FX fee scenario in Argentina. Free travel calculator.',
    card: {
        chip: 'Calculator',
        pre: 'Tourist payments in',
        kicker: 'ARGENTINA',
        line: 'What a card, cash and Peanut cost you',
        art: 'ar-mate',
    },
    canonical: PAGE_PATH,
    dynamicOg: true,
    locale: 'en',
})

const FAQS: StarLpFaqItem[] = [
    {
        id: 'how-it-works',
        question: 'How does paying Mercado Pago QR without a DNI work in Argentina?',
        answer: 'Peanut lets foreigners verify once with a valid passport, fund digital dollars, and scan supported Mercado Pago merchant QR codes across Argentina without an Argentine DNI or local bank account. MODO and Cuenta DNI QRs are not supported.',
    },
    {
        id: 'card-vs-qr',
        question: 'Why does a foreign card cost more than Mercado Pago QR in Argentina?',
        answer: 'Many foreign cards add a 1%–3% foreign transaction fee and settle at the regulated card MEP rate, which can deliver fewer pesos per dollar than the live market (cripto dólar) rate depending on the day and your card issuer.',
    },
    {
        id: 'peanut-fee',
        question: 'Does Peanut charge a fee on Mercado Pago QR payments?',
        answer: 'Peanut adds no separate fee on Mercado Pago QR payments. You review the exact peso amount, digital dollar amount, and locked exchange rate in the app before confirming.',
    },
    {
        id: 'cash',
        question: 'Can I skip carrying cash in Buenos Aires and Bariloche?',
        answer: 'Mercado Pago QR is accepted at over 1,000,000 shops, cafes, restaurants, and taxis across Argentina. With Peanut you can pay those QRs directly from your phone without hunting for exchange houses.',
    },
]

export default async function ArgentinaTouristCalculatorPage() {
    const reading = await fetchUsdArsRate()
    const liveRate = reading.tier === 'live' ? (reading.quote?.rate ?? null) : null
    const rateTimestamp = reading.tier === 'live' ? reading.quote?.fetchedAt : undefined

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
                    "Free calculator pairing Peanut's live Mercado Pago QR rate (no DNI required) with a hypothetical foreign card fee scenario in Argentina.",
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
        <StarLpPage>
            <JsonLd data={toolSchema} />
            <section className="bg-background-page px-4 pt-24 pb-16 md:px-8 md:pt-32">
                <div className="mx-auto mb-10 max-w-3xl text-center">
                    <p className="mb-3 text-label-m tracking-wide text-foreground-secondary uppercase">
                        Free Travel Tool · Live ARS/USD Rate
                    </p>
                    <h1 className="text-heading-l text-foreground-primary md:text-heading-xl">
                        Argentina Tourist Payment Calculator
                    </h1>
                    <p className="mt-4 text-body-l text-foreground-secondary">
                        Compare paying Mercado Pago merchant QR codes with Peanut (no DNI, passport only) against your
                        foreign credit or debit card. Adjust your bank&apos;s FX fee to estimate your trip cost.
                    </p>
                </div>

                <Suspense>
                    <TouristPaymentCalculator
                        countryName="Argentina"
                        qrNetworkName="Mercado Pago"
                        localCurrencyCode="ARS"
                        localCurrencySymbol="AR$"
                        liveRate={liveRate}
                        fallbackRate={1200}
                        rateTimestamp={rateTimestamp}
                        defaultAmountUsd={1000}
                        defaultCardFxFeePct={3}
                        defaultCardRateGapPct={0}
                        cardRateGapLabel="Assumed card network vs QR rate gap (optional)"
                        cardRateGapHint="Foreign cards settle at the card MEP rate; adjust 0%–10% to match your bank's daily spread."
                        presets={[
                            { label: '$40 Dinner', usd: 40 },
                            { label: '$250 Weekend', usd: 250 },
                            { label: '$1,000 2-Week Trip', usd: 1000 },
                            { label: '$2,500 Month', usd: 2500 },
                        ]}
                        ctaHref="/qr-payments/argentina?utm_medium=content&utm_source=tools&utm_campaign=argentina-tourist-calculator&utm_content=calc"
                        ctaLabel="Pay Mercado Pago QRs with Peanut"
                        qrPageHref="/qr-payments/argentina"
                        qrPageLabel="Pay Mercado Pago QRs without DNI"
                        guideHref="/en/help/mercadopago-without-dni"
                        guideLabel="Read the full Mercado Pago without DNI guide"
                    />
                </Suspense>
            </section>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" />
        </StarLpPage>
    )
}
