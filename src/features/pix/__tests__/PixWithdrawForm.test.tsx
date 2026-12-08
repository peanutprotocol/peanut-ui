/** @jest-environment jsdom */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { PROVIDERS } from '@/constants/providers.consts'

// general.utils reaches the viem clients, whose RPC-ranking timers keep the worker alive
jest.mock('@/app/actions/clients', () => ({}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Provider/ProviderHelp', () => ({
    ProviderHelp: ({ providerId }: { providerId: string }) => <span>help {providerId}</span>,
}))

import { PixWithdrawForm } from '../components/PixWithdrawForm'

const display = {
    amountBrl: '503.00',
    pixKey: '11144477735',
    ownAccount: true as const,
    holderTaxIdMasked: null,
    holderName: 'Ana Souza',
    bankName: 'Banco Inter',
    withdrawUsd: '92.504310',
    rate: '5.445692',
    fixedFeeBrl: '0.75',
    // the provider's split (92.504310 × 5.445692 − 0.75 = R$503.00); the form shows R$503.00 ÷ $92.504310 = 5.44
    exchangeRate: '5.445692',
    providerFeeBrl: '0.75',
    arrivalEstimateSeconds: 60,
    provider: 'Avenia' as const,
}
const noop = () => {}
const save = { savedName: null, isOffered: false, checked: false, nickname: '', setChecked: noop, setNickname: noop }
const amount = {
    seed: { amount: '503', denomination: 'BRL' as const },
    price: 5.4,
    pending: false,
    isLoading: false,
    isError: false,
    onRetry: noop,
    disabled: false,
    onBrlChange: noop,
    onUsdChange: noop,
    onBalanceFilled: noop,
    onAmountTyped: noop,
}
const renderForm = (props: Partial<Parameters<typeof PixWithdrawForm>[0]> = {}) =>
    renderWithIntl(
        <PixWithdrawForm
            title="Withdraw"
            onBack={noop}
            recipient={{
                pixKey: display.pixKey,
                holderName: 'Ana Souza',
                bankName: 'Banco Inter',
                taxIdMasked: null,
                ownAccount: true,
            }}
            save={save}
            amount={amount}
            display={display}
            total="$92.50"
            providerId="avenia-br"
            error={null}
            isSubmitting={false}
            canConfirm
            onConfirm={noop}
            {...props}
        />
    )

describe('PixWithdrawForm', () => {
    // the Pix-key payment form, with the withdrawal's lead word and button (ruling 2026-11-12)
    it('leads with Withdrawing, the holder, their CPF and bank; then one rate with every fee inside, the exact total and the provider', () => {
        renderForm()
        expect(screen.getByText(en.pix.withdraw.withdrawing)).toBeInTheDocument()
        expect(screen.getByText('Ana Souza')).toBeInTheDocument()
        // a CPF key is the holder's own tax ID: shown once, punctuated
        expect(screen.getByText('CPF 111.444.777-35')).toBeInTheDocument()
        expect(screen.getByText('Banco Inter')).toBeInTheDocument()
        // the reais paid out over the USD debited, the flat fee inside: no fee row beside it
        expect(screen.getByText('1 USD = 5.44 BRL')).toBeInTheDocument()
        expect(screen.queryByText(en.common.peanutFee)).toBeNull()
        expect(screen.queryByText(en.common.sponsoredByPeanut)).toBeNull()
        expect(screen.queryByText(en.pix.withdraw.fee)).toBeNull()
        expect(screen.queryByText('R$0.75')).toBeNull()
        // the exact wallet debit the quote names, as the removed review showed it
        expect(screen.getByText(en.withdraw.confirm.youPay)).toBeInTheDocument()
        expect(screen.getByText('$92.50')).toBeInTheDocument()
        expect(screen.getByText(PROVIDERS['avenia-br'].brand)).toBeInTheDocument()
        expect(screen.getByText('help avenia-br')).toBeInTheDocument()
        // a withdrawal saves nothing against a card, has no Arrives row, and typed reais need no payout row
        expect(screen.queryByText(en.qrPay.info.saveVsCard)).toBeNull()
        expect(screen.queryByText(en.withdraw.bank.arrives)).toBeNull()
        expect(screen.queryByText(en.withdraw.bank.bankReceives)).toBeNull()
        expect(screen.getByRole('button', { name: en.common.confirm })).toBeEnabled()
    })

    // TASK-24947: the phone key reads as people write it (Aleks, 2026-11-14)
    it('shows a phone key, punctuated, with the masked CPF the directory names under the holder', () => {
        renderForm({
            recipient: {
                pixKey: '+5511912345678',
                holderName: 'Ana Souza',
                bankName: null,
                taxIdMasked: '111.***.***-35',
                ownAccount: true,
            },
        })
        expect(screen.getByText(/^11 91234-5678 ·$/)).toBeInTheDocument()
        expect(screen.getByText('CPF 111.***.***-35')).toBeInTheDocument()
    })

    // TASK-24947: another person's key is a send to them
    it("leads with Sending for another person's key, and with Withdrawing where the provider cannot tell", () => {
        const other = {
            pixKey: '+5511987654321',
            holderName: 'Bruno Lima',
            bankName: 'Nubank',
            taxIdMasked: '***.456.789-**',
        }
        const view = renderForm({ recipient: { ...other, ownAccount: false } })
        expect(screen.getByText(en.payment.confirm.sending)).toBeInTheDocument()
        expect(screen.queryByText(en.pix.withdraw.withdrawing)).toBeNull()
        expect(screen.getByText('Bruno Lima')).toBeInTheDocument()
        view.unmount()

        renderForm({ recipient: { ...other, ownAccount: null } })
        expect(screen.getByText(en.pix.withdraw.withdrawing)).toBeInTheDocument()
    })

    // a provider with no flat fee: the same rate rule
    it('shows the same one rate for a provider with no flat fee', () => {
        renderForm({
            display: { ...display, fixedFeeBrl: '0', bankName: null, provider: 'Manteca' },
            providerId: 'manteca-br',
        })
        expect(screen.queryByText(en.pix.withdraw.fee)).toBeNull()
        expect(screen.getByText('1 USD = 5.44 BRL')).toBeInTheDocument()
        expect(screen.getByText(PROVIDERS['manteca-br'].brand)).toBeInTheDocument()
    })

    // the user typed USD or tapped the balance: the reais are the quote's, so they get their own row
    it('shows the exact reais the quote pays out where the amount was not typed in reais', () => {
        renderForm({
            amount: { ...amount, seed: { amount: '92.50', denomination: 'USD' } },
            payout: 'R$503',
        })
        expect(screen.getByText(en.withdraw.bank.bankReceives)).toBeInTheDocument()
        expect(screen.getByText('R$503')).toBeInTheDocument()
        expect(screen.getByText('$92.50')).toBeInTheDocument()
    })

    // a refused quote has no numbers: the message and its action stand under the amount, and no rate claims one
    it('shows a refused quote as its message and action, with Confirm off and no rate, fee or total row', () => {
        renderForm({
            display: null,
            total: undefined,
            canConfirm: false,
            error: {
                message: en.pix.withdraw.errors.limitExceeded,
                action: { label: en.common.retry, onClick: noop },
            },
        })
        expect(screen.getByText(en.pix.withdraw.errors.limitExceeded)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.common.retry })).toBeInTheDocument()
        expect(screen.queryByText(en.qrPay.info.exchangeRate)).toBeNull()
        expect(screen.queryByText(en.pix.withdraw.fee)).toBeNull()
        expect(screen.queryByText(en.withdraw.confirm.youPay)).toBeNull()
        expect(screen.getByRole('button', { name: en.common.confirm })).toBeDisabled()
    })

    // before an amount there is no rate of the user's to show: the minimum's quote is never one
    it('shows no rate row before an amount', () => {
        renderForm({ display: null, total: undefined, canConfirm: false })
        expect(screen.queryByText(en.qrPay.info.exchangeRate)).toBeNull()
        expect(screen.queryByText(/^1 USD =/)).toBeNull()
    })

    // Aleks, 2026-12-08: the field showed the last amount's USD and rate, then jumped once the new quote
    // landed. While the amount on screen is quoted, the conversion and the rate load and show no figure.
    it('loads the conversion and the rate while the amount on screen is quoted, and shows no older figure', () => {
        const { container } = renderForm({
            display: null,
            total: null,
            canConfirm: false,
            amount: { ...amount, pending: true },
        })
        expect(screen.getByText(en.qrPay.info.exchangeRate)).toBeInTheDocument()
        expect(screen.queryByText(/^1 USD =/)).toBeNull()
        expect(screen.queryByText(/≈/)).toBeNull()
        // the conversion line, the rate row and the Total row
        expect(container.querySelectorAll('.animate-spin')).toHaveLength(3)
    })

    // the quote of the amount on screen is in flight: the Total row waits for it rather than showing an estimate
    it('waits for the quote on the Total row while it is in flight', () => {
        const { container } = renderForm({ display: null, total: null, canConfirm: false })
        expect(screen.getByText(en.withdraw.confirm.youPay)).toBeInTheDocument()
        expect(screen.queryByText('$92.50')).toBeNull()
        expect(container.querySelector('.animate-spin')).not.toBeNull()
    })

    // Aleks, 16 Nov 2026: one message, as the box directly under the amount, and no error line of the field's own;
    // above the details card and Confirm, so it is read before Confirm (Chip, ui#4082)
    it.each([
        ['the minimum', { message: en.pix.deposit.minimum.replace('{amount}', 'R$5') }],
        ['the moved quote', { message: en.pix.withdraw.quoteMoved, priority: 'attention' as const }],
    ])('shows %s once, under the amount box and above the details card and Confirm', (_, error) => {
        renderForm({ save: { ...save, isOffered: true, checked: true, nickname: 'Ana Souza' }, error })
        expect(screen.getAllByText(error.message)).toHaveLength(1)
        const notice = screen.getByRole('alert')
        expect(notice).toHaveTextContent(error.message)
        const follows = (node: Element) => !!(notice.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
        for (const above of [
            screen.getByText('Ana Souza'),
            screen.getByText(en.global.savedAddresses.savePrompt),
            screen.getByPlaceholderText('0,00'),
        ])
            expect(follows(above)).toBe(false)
        for (const below of [
            screen.getByText(en.qrPay.info.exchangeRate),
            screen.getByText(en.withdraw.confirm.youPay),
            screen.getByRole('button', { name: en.common.confirm }),
        ])
            expect(follows(below)).toBe(true)
    })

    it('offers to save the key under its holder, as the payment form does', () => {
        renderForm({ save: { ...save, isOffered: true, checked: true, nickname: 'Ana Souza' } })
        expect(screen.getByText(en.global.savedAddresses.savePrompt)).toBeInTheDocument()
        expect(screen.getByDisplayValue('Ana Souza')).toBeInTheDocument()
    })

    it('names the key the user already saved', () => {
        renderForm({ save: { ...save, savedName: 'Inter' } })
        expect(screen.getByTestId('pix-key-saved-as')).toHaveTextContent('Saved as Inter')
        expect(screen.queryByText(en.global.savedAddresses.savePrompt)).toBeNull()
    })
})
