import { Suspense } from 'react'
import { generateMetadata as metadataHelper } from '@/app/metadata'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { StarLpFaq } from '@/components/Marketing/StarLp/StarLpFaq'
import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { fetchEurUsdRate, fetchUsdArsRate, fetchUsdBrlRate } from '@/components/Marketing/StarLp/starLpFx'
import type { StarLpFaqItem } from '@/components/Marketing/StarLp/starLp.types'
import { FreelancerSalaryCalculator } from '@/components/Marketing/Tools/FreelancerSalaryCalculator'
import { BASE_URL } from '@/constants/general.consts'

// Keep request-rendered so nuqs query-state renders full calculator HTML on SSR
// and preserves the 30-min FX freshness window; /fx/rate keeps its own 300s Data Cache.
export const dynamic = 'force-dynamic'

const PAGE_PATH = '/tools/freelancer-usd-salary-calculator'

export const metadata = metadataHelper({
    title: 'Freelancer USD Salary Calculator (ARS, BRL, EUR) | Peanut',
    description:
        'Estimate what you keep from a USD salary or contractor invoice with a US account in your name. Compare $0 Peanut ACH receive fees and live ARS, BRL, and EUR quotes.',
    canonical: PAGE_PATH,
    dynamicOg: true,
    ogTitle: 'Freelancer USD Salary Calculator',
    ogSubtitle: 'Estimate your USD salary in ARS, BRL, or EUR with $0 Peanut ACH receive fees.',
    locale: 'en',
})

const DISCLAIMER_FOOTNOTE =
    'Peanut is not a bank. Accounts may not be available where you live. Tax information on this page is general information, not tax advice. Tax treatment depends on the transaction, your circumstances, and current rules. Consult a qualified tax professional about your situation.'

const FAQS: StarLpFaqItem[] = [
    {
        id: 'us-account-name',
        question: 'Can I receive USD from US clients or platforms like Deel, Upwork, or Gusto?',
        answer: 'Yes. Eligible verified users can open US bank details in their own name and receive USD via ACH or domestic wire from employers, businesses, and payroll platforms with no cap ($0 Peanut receive fee). Payments from another individual are limited to under $4,000 per payment (same-surname family has no cap). Texas residents can only deposit from their own bank account.',
    },
    {
        id: 'fees',
        question: 'What fees does Peanut charge on incoming USD salaries?',
        answer: 'Peanut charges no account opening fee, no monthly fee, and $0 to receive USD via ACH or incoming wire. Your sender or intermediary bank may still charge their own fee. Cross-currency withdrawals include a small spread in the displayed quote, locked before you confirm.',
    },
    {
        id: 'withdrawal-options',
        question: 'How can I spend or withdraw my USD balance?',
        answer: 'You can hold digital dollars in your self-custodial Peanut balance, pay local QR codes in Argentina (Mercado Pago) or Brazil (Pix), or withdraw to a bank account in USD, EUR, GBP, MXN, ARS, or BRL where eligible.',
    },
]

export default async function FreelancerUsdSalaryCalculatorPage() {
    const [arsReading, brlQuote, eurUsdQuote] = await Promise.all([
        fetchUsdArsRate(),
        fetchUsdBrlRate(),
        fetchEurUsdRate(),
    ])

    const arsRate = arsReading.tier === 'live' ? (arsReading.quote?.rate ?? null) : null
    const brlRate = brlQuote?.rate ?? null
    // fetchEurUsdRate returns USD per 1 EUR; invert to EUR per 1 USD for USD -> EUR salary display.
    const eurRate = eurUsdQuote?.rate && eurUsdQuote.rate > 0 ? 1 / eurUsdQuote.rate : null

    const toolSchema = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'WebApplication',
                name: 'Freelancer USD Salary Calculator (ARS, BRL, EUR)',
                url: `${BASE_URL}${PAGE_PATH}`,
                applicationCategory: 'FinanceApplication',
                operatingSystem: 'Web',
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                description:
                    'Estimate how much of your USD freelance salary or invoice you keep in ARS, BRL, or EUR with Peanut.',
                publisher: { '@id': `${BASE_URL}/#organization` },
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Peanut', item: BASE_URL },
                    {
                        '@type': 'ListItem',
                        position: 2,
                        name: 'Freelancer USD Salary Calculator',
                        item: `${BASE_URL}${PAGE_PATH}`,
                    },
                ],
            },
        ],
    }

    return (
        <StarLpPage marketingPage="us-europe-accounts">
            <JsonLd data={toolSchema} />
            <Suspense>
                <FreelancerSalaryCalculator
                    rates={{ ARS: arsRate, BRL: brlRate, EUR: eurRate }}
                    fallbackRates={{ ARS: 1400, BRL: 5.8, EUR: 0.92 }}
                />
            </Suspense>

            <StarLpFaq id="faq" items={FAQS} inLanguage="en" footnote={DISCLAIMER_FOOTNOTE} />
        </StarLpPage>
    )
}
