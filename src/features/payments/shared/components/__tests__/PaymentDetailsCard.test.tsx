/** @jest-environment jsdom */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { PROVIDERS } from '@/constants/providers.consts'

jest.mock('@/components/Provider/ProviderHelp', () => ({
    ProviderHelp: ({ providerId }: { providerId: string }) => <span>help {providerId}</span>,
}))

import { PaymentDetailsCard } from '../PaymentDetailsCard'

describe('PaymentDetailsCard', () => {
    it('shows the rate (locale-formatted with help drawer trigger), savings against a card, provider fee, payout, total, and provider — omitting zero Peanut fee', () => {
        renderWithIntl(
            <PaymentDetailsCard
                rate={{ price: 1480, code: 'ARS' }}
                savings={{ usd: '0.93' }}
                providerFee="ARS 750"
                payout="ARS 136,900"
                total="$92.50"
                providerId="manteca-ar"
            />
        )
        expect(screen.getByText(en.qrPay.info.exchangeRate)).toBeInTheDocument()
        expect(screen.getByTestId('rate-help')).toBeInTheDocument()
        expect(screen.getByText('1 USD = 1,480.00 ARS')).toBeInTheDocument()
        expect(screen.getByText(en.qrPay.info.saveVsCard)).toBeInTheDocument()
        expect(screen.getByText('~$0.93')).toBeInTheDocument()
        expect(screen.queryByText(en.common.peanutFee)).toBeNull()
        expect(screen.queryByText(en.common.sponsoredByPeanut)).toBeNull()
        expect(screen.getByText(en.pix.withdraw.fee)).toBeInTheDocument()
        expect(screen.getByText('ARS 750')).toBeInTheDocument()
        expect(screen.getByText(en.withdraw.bank.bankReceives)).toBeInTheDocument()
        expect(screen.getByText('ARS 136,900')).toBeInTheDocument()
        expect(screen.getByText(en.withdraw.confirm.youPay)).toBeInTheDocument()
        expect(screen.getByText('$92.50')).toBeInTheDocument()
        expect(screen.getByText(en.provider.label.provider)).toBeInTheDocument()
        expect(screen.getByText(PROVIDERS['manteca-ar'].brand)).toBeInTheDocument()
    })

    // the savings row is the payment's; the provider fee row only when the quote carries one; no provider, no row
    it('shows only the rows it is given', () => {
        renderWithIntl(<PaymentDetailsCard rate={{ price: 5.4, code: 'BRL' }} providerId={null} />)
        expect(screen.getByText('1 USD = 5.40 BRL')).toBeInTheDocument()
        expect(screen.queryByText(en.common.sponsoredByPeanut)).toBeNull()
        expect(screen.queryByText(en.qrPay.info.saveVsCard)).toBeNull()
        expect(screen.queryByText(en.pix.withdraw.fee)).toBeNull()
        expect(screen.queryByText(en.withdraw.bank.bankReceives)).toBeNull()
        expect(screen.queryByText(en.withdraw.confirm.youPay)).toBeNull()
        expect(screen.queryByText(en.provider.label.provider)).toBeNull()
    })

    // blind QA, release 171 (lucia 52): the QR form had no fee row, so the fee read as hidden until after Pay
    it('says "No fee" where the flow knows there is none, and the fee itself where there is one', () => {
        const { rerender } = renderWithIntl(
            <PaymentDetailsCard rate={{ price: 5.5, code: 'BRL' }} noFee providerId={null} />
        )
        expect(screen.getByText(en.withdraw.bank.fee)).toBeInTheDocument()
        expect(screen.getByText(en.qrPay.info.noFee)).toBeInTheDocument()

        rerender(<PaymentDetailsCard rate={{ price: 5.5, code: 'BRL' }} providerFee="R$0.75" noFee providerId={null} />)
        expect(screen.getByText('R$0.75')).toBeInTheDocument()
        expect(screen.queryByText(en.qrPay.info.noFee)).toBeNull()
    })
    it('loads the rate and the fee rows while their quote is in flight, with no figure', () => {
        const { container } = renderWithIntl(<PaymentDetailsCard rate={null} providerFee={null} providerId={null} />)
        expect(screen.getByText(en.qrPay.info.exchangeRate)).toBeInTheDocument()
        expect(screen.getByText(en.pix.withdraw.fee)).toBeInTheDocument()
        expect(screen.queryByText(/^1 USD =/)).toBeNull()
        expect(container.querySelectorAll('.animate-spin')).toHaveLength(2)
    })
})
