/**
 * LocalRailNudge — country → local-rail nudge on card-spend receipts.
 *
 * The nudge fires only for a Rain card spend whose merchant sits in a
 * country with a first-party rail (AR → QR, BR → Pix). Every other
 * country, and every non-card-spend transaction, must render nothing.
 * Brazil gets the callout without a number (mono product/pricing.md, B-4).
 *
 * Argentina shows a percentage only when `useCardMarkupRate` resolves with a
 * live rate, using the card cost as the savings denominator (`markup / (1 +
 * markup)`). While loading it renders nothing; when unavailable it falls back
 * to the neutral callout without a percentage.
 */
import React from 'react'
import { render as rtlRender, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { NextIntlClientProvider } from 'next-intl'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import { LocalRailNudge } from '../provider-rows/LocalRailNudge'
import { type TransactionDetails } from '../transactionTransformer'

const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: IntlWrapper })

jest.mock('@/hooks/useCardMarkupRate', () => ({
    useCardMarkupRate: jest.fn(() => ({ data: undefined })),
}))

/** Minimal TransactionDetails shaped for the nudge's two inputs only. */
function tx(transactionCardType: string, merchantCountry: string | null): TransactionDetails {
    return {
        extraDataForDrawer: {
            transactionCardType,
            cardPayment: { merchantCountry },
        },
    } as unknown as TransactionDetails
}

describe('LocalRailNudge', () => {
    it('renders nothing for Argentina while the live markup is still loading', () => {
        const { container } = render(<LocalRailNudge transaction={tx('card_pay', 'AR')} />)
        expect(container).toBeEmptyDOMElement()
    })

    it('falls back to a neutral Argentina QR nudge without a percentage when live rates are unavailable', () => {
        const { useCardMarkupRate } = jest.requireMock('@/hooks/useCardMarkupRate')
        useCardMarkupRate.mockReturnValueOnce({ data: null })
        render(<LocalRailNudge transaction={tx('card_pay', 'AR')} />)
        expect(screen.getByText('In Argentina, you can also pay with QR from Peanut.')).toBeInTheDocument()
        expect(screen.queryByText(/%/)).toBeNull()
    })

    it('tells Brazil card spends about Pix without a percentage, whatever the backend publishes', () => {
        const { useCardMarkupRate } = jest.requireMock('@/hooks/useCardMarkupRate')
        useCardMarkupRate.mockReturnValueOnce({ data: { rate: 0.07, source: 'live' } })
        render(<LocalRailNudge transaction={tx('card_pay', 'BR')} />)
        expect(screen.getByText('In Brazil, you can also pay with Pix from Peanut.')).toBeInTheDocument()
        expect(screen.queryByText(/%/)).toBeNull()
        // no currency means the hook sends no request
        expect(useCardMarkupRate).toHaveBeenLastCalledWith(undefined)
    })

    it('shows live savings using the card cost as the denominator (markup / (1 + markup))', () => {
        const { useCardMarkupRate } = jest.requireMock('@/hooks/useCardMarkupRate')
        // 0.1165 markup (Peanut 1725.12 vs Visa tourist 1545.12) = 10.43% saved vs card -> 10%.
        useCardMarkupRate.mockReturnValueOnce({ data: { rate: 0.1165, source: 'live' } })
        render(<LocalRailNudge transaction={tx('card_pay', 'AR')} />)
        expect(screen.getByText(/around 10% less/)).toBeInTheDocument()
    })

    it('recovers the country code from a city-joined value', () => {
        render(<LocalRailNudge transaction={tx('card_pay', 'São Paulo, BR')} />)
        expect(screen.getByText(/In Brazil, you can also pay with Pix/)).toBeInTheDocument()
    })

    it('localizes the country name and its Portuguese preposition', () => {
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">
                {children}
            </NextIntlClientProvider>
        )
        rtlRender(<LocalRailNudge transaction={tx('card_pay', 'BR')} />, { wrapper })
        expect(screen.getByText('No Brasil, você também pode pagar com Pix pelo Peanut.')).toBeInTheDocument()
    })

    it('renders nothing for a country with no local rail', () => {
        const { container } = render(<LocalRailNudge transaction={tx('card_pay', 'US')} />)
        expect(container).toBeEmptyDOMElement()
    })

    it('renders nothing for a non-card-spend transaction', () => {
        const { container } = render(<LocalRailNudge transaction={tx('send', 'AR')} />)
        expect(container).toBeEmptyDOMElement()
    })

    it('renders nothing when the merchant country is absent', () => {
        const { container } = render(<LocalRailNudge transaction={tx('card_pay', null)} />)
        expect(container).toBeEmptyDOMElement()
    })
})
