/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import type { PixReusableDepositCode } from '@/services/pix'
import { PixReusableDeposit } from '../components/PixReusableDeposit'

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({ capture: (...args: unknown[]) => mockCapture(...args) }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { fullName: 'Maria Silva', userId: 'u1' } } }),
}))
jest.mock('@/components/Global/QRCodeWrapper', () => ({
    __esModule: true,
    default: ({ url }: { url: string }) => <div data-testid="qr-code" data-url={url} />,
}))
jest.mock('@/components/Global/CopyToClipboard', () => ({
    __esModule: true,
    default: ({ textToCopy, onCopy }: { textToCopy: string; onCopy?: () => void }) => (
        <button type="button" data-testid="copy-brcode" data-copy={textToCopy} onClick={onCopy}>
            Copy code
        </button>
    ),
}))
jest.mock('@/components/Provider/ProviderFinePrint', () => ({
    ProviderFinePrint: ({ providerId }: { providerId: string }) => <div data-testid="fine-print">{providerId}</div>,
}))

const BR_CODE =
    '00020126580014br.gov.bcb.pix013600000000-0000-0000-0000-0000000000005204000053039865802BR5917Brla Digital Ltda6009Sao Paulo62290525003bGdPNT1A2B3C4D5E6F7A8B6304ABCD'

const SAMPLE_CODE: Extract<PixReusableDepositCode, { available: true }> = {
    available: true,
    provider: 'avenia',
    brCode: BR_CODE,
    recipientName: 'Brla Digital Ltda',
    payerCpfMasked: '123.***.***-09',
    minAmountBrl: '20',
    blockedBanks: [{ ispb: '00360305', name: 'Caixa Economica Federal' }],
}

describe('PixReusableDeposit (TASK-26157)', () => {
    it('renders the full reusable EMVCo BR Code, own-CPF line, collapsible details, and fixed-amount switch', () => {
        const onBack = jest.fn()
        const onUseFixedAmount = jest.fn()

        renderWithIntl(<PixReusableDeposit code={SAMPLE_CODE} onBack={onBack} onUseFixedAmount={onUseFixedAmount} />)

        expect(screen.getByTestId('qr-code')).toHaveAttribute('data-url', BR_CODE)
        expect(screen.getByTestId('copy-brcode')).toHaveAttribute('data-copy', BR_CODE)
        expect(screen.getByText(en.pix.deposit.reusablePrompt)).toBeInTheDocument()
        expect(screen.getByText(/123\.\*\*\*\.\*\*\*-09/)).toBeInTheDocument()
        expect(screen.getByTestId('fine-print')).toHaveTextContent('avenia')

        // Details start collapsed inside the accordion so the code screen stays calm and scannable.
        const trigger = screen.getByRole('button', { name: en.pix.deposit.reusableDetailsTrigger })
        expect(trigger).toHaveAttribute('aria-expanded', 'false')

        fireEvent.click(trigger)
        expect(trigger).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText(/R\$20/)).toBeInTheDocument()
        expect(screen.getByText(/Brla Digital Ltda/)).toBeInTheDocument()
        expect(screen.getByText(en.pix.deposit.reusableRateNote)).toBeInTheDocument()
        expect(screen.getByText(/Caixa Economica Federal/)).toBeInTheDocument()

        // No upfront quote or bare pooled Pix key is displayed.
        expect(screen.queryByText(/You get/)).toBeNull()
        expect(screen.queryByText(/00000000-0000-0000-0000-000000000000/)).toBeNull()

        fireEvent.click(screen.getByTestId('copy-brcode'))
        expect(mockCapture).toHaveBeenCalledWith(
            'deposit_details_copied',
            expect.objectContaining({ field: 'br_code', method_type: 'avenia', country: 'brazil' })
        )

        fireEvent.click(screen.getByRole('button', { name: en.pix.deposit.useFixedAmount }))
        expect(onUseFixedAmount).toHaveBeenCalledTimes(1)
    })

    it('caps large blocked-bank lists instead of rendering thousands of raw rows inline (F15)', () => {
        const manyBanks = [
            { ispb: '00360305', name: 'Caixa' },
            { ispb: '01181521', name: 'Sicredi' },
            { ispb: '02038232', name: 'Sicoob' },
            { ispb: '92702067', name: 'Banrisul' },
            { ispb: '07237373', name: 'Banco do Nordeste' },
            { ispb: '99999999', name: null },
        ]
        renderWithIntl(
            <PixReusableDeposit
                code={{ ...SAMPLE_CODE, blockedBanks: manyBanks }}
                onBack={jest.fn()}
                onUseFixedAmount={jest.fn()}
            />
        )

        fireEvent.click(screen.getByRole('button', { name: en.pix.deposit.reusableDetailsTrigger }))
        expect(screen.getByText(/Caixa, Sicredi, Sicoob, Banrisul and some smaller banks/)).toBeInTheDocument()
        expect(screen.queryByText(/Banco do Nordeste/)).toBeNull()
    })

    it('omits recipient and blocked-bank lines when not supplied by the API', () => {
        renderWithIntl(
            <PixReusableDeposit
                code={{ ...SAMPLE_CODE, recipientName: null, blockedBanks: [] }}
                onBack={jest.fn()}
                onUseFixedAmount={jest.fn()}
            />
        )

        fireEvent.click(screen.getByRole('button', { name: en.pix.deposit.reusableDetailsTrigger }))
        expect(screen.queryByText(/as recipient/)).toBeNull()
        expect(screen.queryByText(/Not supported from/)).toBeNull()
    })
})
