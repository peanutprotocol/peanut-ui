import { Suspense } from 'react'
import { generateMetadata as metadataHelper } from '@/app/metadata'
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
        'Compare the cost of a Mercado Pago QR payment with a foreign card in Argentina. Enter a peso bill or a dollar budget and adjust your card fee.',
    canonical: PAGE_PATH,
    dynamicOg: true,
    ogTitle: 'Argentina Tourist Payment Calculator',
    ogSubtitle: 'Compare Mercado Pago QR with your foreign card in Argentina.',
    locale: 'en',
})

const FAQS: StarLpFaqItem[] = [
    {
        id: 'how-it-works',
        question: 'Can I pay without a DNI?',
        answer: 'Yes. Verify with your passport and a selfie, add dollars to Peanut, then scan the merchant’s Mercado Pago QR.',
    },
    {
        id: 'card-vs-qr',
        question: 'Which costs less, QR or card?',
        answer: 'It depends on the exchange rates and your bank’s fee. Enter the peso bill and adjust the card fee to compare the same purchase.',
    },
    {
        id: 'supported-codes',
        question: 'Which QR codes work?',
        answer: 'Peanut supports Mercado Pago merchant codes. MODO and Cuenta DNI codes aren’t supported.',
    },
]

export default async function ArgentinaTouristCalculatorPage() {
    const [reading, cardRate] = await Promise.all([fetchUsdArsRate(), fetchUsdArsCardRate()])
    const liveRate = (reading.tier === 'live' ? (reading.quote?.rate ?? null) : null) ?? cardRate?.peanutRate ?? null
    const rateTimestamp = (reading.tier === 'live' ? reading.quote?.fetchedAt : undefined) ?? cardRate?.fetchedAt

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
                description: 'Compare the dollar cost of a peso bill with Peanut and a foreign card.',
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
            <Suspense>
                <TouristPaymentCalculator
                    localCurrencyCode="ARS"
                    subtitle="Compare Mercado Pago QR with a foreign card."
                    liveRate={liveRate}
                    rateTimestamp={rateTimestamp}
                    fallbackRate={1200}
                    liveCardRate={cardRate?.rate ?? null}
                    liveCardSourceLabel={cardRate?.sourceLabel}
                    cardRateTimestamp={cardRate?.effectiveAt ?? cardRate?.fetchedAt}
                    qrPageHref="/qr-payments/argentina?utm_medium=content&utm_source=tools&utm_campaign=argentina-tourist-calculator&utm_content=calc"
                    guideHref="/en/help/mercadopago-without-dni"
                />
            </Suspense>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" />
        </StarLpPage>
    )
}
