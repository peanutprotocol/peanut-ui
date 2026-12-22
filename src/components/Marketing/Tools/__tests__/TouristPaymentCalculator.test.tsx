import type { ReactNode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { TOOL_LOCALES } from '@/lib/seo/tools.types'
import { TouristPaymentCalculator } from '../TouristPaymentCalculator'
import { ARGENTINA_CALCULATOR_COPY, BRAZIL_CALCULATOR_COPY } from '../toolsCopy'

jest.mock('@/components/Marketing/ProductSplitHero', () => ({
    ProductSplitHero: ({ lead, tool }: { lead: string; tool: ReactNode }) => (
        <div>
            <p>{lead}</p>
            {tool}
        </div>
    ),
}))
jest.mock('@/components/Marketing/StarLp/StarLpCta', () => ({
    StarLpCta: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))

const LINKS = { qrPageHref: '/qr-payments/argentina', guideHref: '/en/help/mercadopago-without-dni' }

function renderArs(
    rates: { liveRate: number | null; liveCardRate: number | null },
    locale: (typeof TOOL_LOCALES)[number],
    searchParams = ''
) {
    return render(
        <NuqsTestingAdapter searchParams={searchParams}>
            <TouristPaymentCalculator localCurrencyCode="ARS" locale={locale} {...rates} {...LINKS} />
        </NuqsTestingAdapter>
    )
}

describe.each(TOOL_LOCALES)('Argentina calculator in %s', (locale) => {
    const copy = ARGENTINA_CALCULATOR_COPY[locale]

    it('compares with the card when both live rates are present', () => {
        renderArs({ liveRate: 1700, liveCardRate: 1500 }, locale)

        expect(screen.getByText(copy.withYourCard)).toBeInTheDocument()
        expect(screen.getByText(copy.arsFooterLive)).toBeInTheDocument()
    })

    it('shows only the Peanut cost when the live card rate is missing', () => {
        const { container } = renderArs({ liveRate: 1700, liveCardRate: null }, locale)

        expect(screen.queryByText(copy.withYourCard)).toBeNull()
        expect(screen.getByText(copy.leadFallback)).toBeInTheDocument()
        // 1,000,000 ARS at 1,700
        expect(container).toHaveTextContent('$588.24')
    })

    it.each(['', '?customRate=1200&cardFee=3'])(
        'shows no rate, cost or comparison without a live Peanut rate (%s)',
        (searchParams) => {
            const { container } = renderArs({ liveRate: null, liveCardRate: 1500 }, locale, searchParams)

            expect(screen.queryByText(copy.withYourCard)).toBeNull()
            expect(screen.getByText(copy.rateUnavailable)).toBeInTheDocument()
            expect(screen.getByText('—')).toBeInTheDocument()
            expect(container).not.toHaveTextContent('1 USD =')
        }
    )
})

describe('TouristPaymentCalculator decimal-comma input', () => {
    it('interprets 3000,50 in ARS (es-ar) and BRL (pt-br) as 3000.50, not 300050', () => {
        const arCopy = ARGENTINA_CALCULATOR_COPY['es-ar']
        const ar = renderArs({ liveRate: 1000, liveCardRate: 900 }, 'es-ar')
        fireEvent.change(screen.getByLabelText(arCopy.amountAriaLabel('ARS')), { target: { value: '3000,50' } })
        expect(ar.container).toHaveTextContent('$3.00')
        expect(ar.container).not.toHaveTextContent('$300.05')
        ar.unmount()

        const brCopy = BRAZIL_CALCULATOR_COPY['pt-br']
        const br = render(
            <NuqsTestingAdapter>
                <TouristPaymentCalculator
                    localCurrencyCode="BRL"
                    locale="pt-br"
                    liveRate={5}
                    fallbackRate={5}
                    qrPageHref="/qr-payments/brazil"
                    guideHref="/pt-br/pay-with/pix"
                />
            </NuqsTestingAdapter>
        )
        fireEvent.change(screen.getByLabelText(brCopy.amountAriaLabel('BRL')), { target: { value: '3000,50' } })
        expect(br.container).toHaveTextContent('$600.10')
        expect(br.container).not.toHaveTextContent('$60,010.00')
    })
})
