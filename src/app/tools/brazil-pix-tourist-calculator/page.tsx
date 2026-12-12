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
    card: {
        chip: 'Calculator',
        pre: 'Pix for tourists in',
        kicker: 'BRAZIL',
        line: 'What a card, cash and Peanut cost you',
        art: 'br-tucano',
    },
    canonical: PAGE_PATH,
    dynamicOg: true,
    locale: 'en',
})

const HERO_SEAM: string[] = ['Pix QR', 'No CPF needed', 'Live BRL rate', 'No Peanut fee']
const TRUST_SEAM: string[] = ['Passport and a selfie', 'Verify once', 'No Brazilian bank', 'No CPF']
const CLOSE_SEAM: string[] = ['Self-custodial', 'Passkey', 'Dollars', 'Rate before you confirm']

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
                <Band ground="pink" width="hub" align="center" className="pt-16 pb-6 md:pt-16 md:pb-8">
                    <SectionTitle as="h1">Brazil Pix Tourist Calculator</SectionTitle>
                    <p className="mx-auto mt-3 max-w-xl text-body-m text-foreground-over-color-primary md:text-body-l">
                        Estimate Pix QR payments in reais with no CPF needed.
                    </p>
                </Band>
            </div>

            <StarLpMarquee between={['pink', 'cream']} words={HERO_SEAM} />

            <Band ground="cream" className="pt-6 pb-16 md:pt-8 md:pb-16">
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
            </Band>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" />
            <TrustBand text={STAR_LP_TRUST_LINE} />
            <StarLpMarquee between={['black', 'pink']} ground="sky" words={TRUST_SEAM} />
            <CloseFold
                title="Pix it"
                line="Verify with your passport before you land."
                cta={
                    <StarLpCta qrPlacement="close" ground="pink">
                        Create an account
                    </StarLpCta>
                }
            />
            <StarLpMarquee between={['pink', 'cream']} words={CLOSE_SEAM} />
            <div className="bg-background-page px-6 py-8 md:px-4">
                <p className="mx-auto max-w-4xl text-body-xs text-foreground-secondary">
                    Tax information on this page is general information, not tax advice. Tax treatment depends on the
                    transaction, your circumstances, and current rules. Consult a qualified tax professional about your
                    situation.
                </p>
            </div>
        </StarLpPage>
    )
}
