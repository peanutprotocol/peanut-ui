import { Suspense } from 'react'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { HeroBackNav } from '@/components/Marketing/HeroBackNav'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { Band } from '@/components/Marketing/StarLp/Band'
import { CloseFold } from '@/components/Marketing/StarLp/CloseFold'
import { SectionTitle } from '@/components/Marketing/StarLp/SectionTitle'
import { StarLpCta } from '@/components/Marketing/StarLp/StarLpCta'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpMarquee } from '@/components/Marketing/StarLp/StarLpMarquee'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { TrustBand } from '@/components/Marketing/StarLp/TrustBand'
import { STAR_LP_TRUST_LINE } from '@/components/Marketing/StarLp/starLp.consts'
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

const HERO_SEAM: string[] = ['Mercado Pago QRs', 'Your passport', 'Live ARS rate', '$0 Peanut fee']
const TRUST_SEAM: string[] = [
    'Up to USD 2,000 per payment',
    'No local bank',
    'No Mercado Pago account',
    'Rate shown first',
]
const CLOSE_SEAM: string[] = ['Self-custodial', 'Passkey', 'Dollars', 'Pay by QR']

const FAQS: StarLpFaqItem[] = [
    {
        id: 'how-it-works',
        question: 'How does paying Mercado Pago QR without a DNI work in Argentina?',
        answer: 'Peanut lets foreigners verify once with a valid passport, fund digital dollars, and scan supported Mercado Pago merchant QR codes across Argentina without an Argentine DNI or local bank account. MODO and Cuenta DNI QRs are not supported.',
    },
    {
        id: 'card-vs-qr',
        question: 'Why does a foreign card cost more than Mercado Pago QR in Argentina?',
        answer: 'Many foreign cards add a 1%–3% foreign transaction fee and settle at the foreign-card tourist rate (near MEP), which can deliver fewer pesos per dollar than the live market (cripto dólar) rate depending on the day and your card issuer.',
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
                <Band ground="pink" width="hub" align="center" className="pt-16 pb-6 md:pt-16 md:pb-8">
                    <SectionTitle as="h1">Argentina Tourist Payment Calculator</SectionTitle>
                    <p className="mx-auto mt-3 max-w-xl text-body-m text-foreground-over-color-primary md:text-body-l">
                        Compare Mercado Pago QR with Peanut against your foreign card. Passport only, no DNI.
                    </p>
                </Band>
            </div>

            <StarLpMarquee between={['pink', 'cream']} words={HERO_SEAM} />

            <Band ground="cream" className="pt-6 pb-16 md:pt-8 md:pb-16">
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
                        cardRateGapLabel="Assumed card network vs QR rate gap (optional)"
                        cardRateGapHint="Foreign cards settle at the card tourist rate; adjust 0%–10% to match your bank's daily spread."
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
            </Band>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" />
            <TrustBand text={STAR_LP_TRUST_LINE} />
            <StarLpMarquee between={['black', 'pink']} ground="sky" words={TRUST_SEAM} />
            <CloseFold
                title="Scan it"
                line="Verify with your passport before you land."
                cta={
                    <StarLpCta qrPlacement="close" ground="pink">
                        Create an account
                    </StarLpCta>
                }
            />
            <StarLpMarquee between={['pink', 'black']} words={CLOSE_SEAM} />
        </StarLpPage>
    )
}
