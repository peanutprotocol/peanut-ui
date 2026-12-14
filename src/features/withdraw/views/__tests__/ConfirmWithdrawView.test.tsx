import React from 'react'
import { screen, fireEvent } from '@testing-library/react'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { renderWithIntl as baseRenderWithIntl } from '@/test-utils/intl'
import ConfirmWithdrawView from '../ConfirmWithdrawView'

const renderWithIntl = (ui: React.ReactElement) => {
    const view = baseRenderWithIntl(<ToastProvider>{ui}</ToastProvider>)
    return {
        ...view,
        rerender: (next: React.ReactElement) => view.rerender(<ToastProvider>{next}</ToastProvider>),
    }
}

jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/PeanutActionDetailsCard', () => ({
    __esModule: true,
    default: ({ amount }: { amount: string }) => <div data-testid="spend-amount">{amount}</div>,
}))
jest.mock('@/components/Global/AddressLink', () => ({
    __esModule: true,
    default: ({ address }: { address: string }) => <span>{address}</span>,
}))
jest.mock('@/components/Global/DisplayIcon', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({
        children,
        disabled,
        onClick,
    }: {
        children: React.ReactNode
        disabled?: boolean
        onClick: () => void
    }) => (
        <button disabled={disabled} onClick={onClick}>
            {children}
        </button>
    ),
}))
let mockTokenSymbol = 'USDC'
jest.mock('@/hooks/useTokenChainIcons', () => ({
    useTokenChainIcons: () => ({ resolvedChainName: 'Solana', resolvedTokenSymbol: mockTokenSymbol }),
}))

const baseProps = {
    amount: '10',
    token: { address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', symbol: 'USDC', decimals: 6, price: 1 } as never,
    chain: { chainId: 'solana', networkName: 'Solana' } as never,
    toAddress: '11111111111111111111111111111111',
    onConfirm: jest.fn(),
    onBack: jest.fn(),
    isCrossChain: true,
    receiveAmount: '10',
    payAmount: '10',
}

describe('ConfirmWithdrawView — network fee row', () => {
    it('shows the sponsored label when the account quote carries no fee, and pay == receive', () => {
        renderWithIntl(<ConfirmWithdrawView {...baseProps} networkFee={0} />)
        expect(screen.getByText('Sponsored by Peanut!')).toBeInTheDocument()
        // "Recipient receives" and "Total" both read $10 — nothing on top.
        expect(screen.getAllByText('$10')).toHaveLength(2)
    })

    it('shows a dash, not the sponsored label, when the quote failed', () => {
        renderWithIntl(<ConfirmWithdrawView {...baseProps} networkFee={0} quoteFailed />)
        expect(screen.getByText('-')).toBeInTheDocument()
        expect(screen.queryByText('Sponsored by Peanut!')).not.toBeInTheDocument()
    })

    it('shows a quoted fee verbatim when Rhino quotes one', () => {
        renderWithIntl(<ConfirmWithdrawView {...baseProps} networkFee={0.51} payAmount="10.51" />)
        expect(screen.getByText('$0.51')).toBeInTheDocument()
        expect(screen.queryByText('Sponsored by Peanut!')).not.toBeInTheDocument()
    })
})

describe('ConfirmWithdrawView — the gates hold on both CTAs', () => {
    it('does not explain the fee when the quote failed', () => {
        // the row shows a dash; "delivery is free" and "this network charges"
        // are both wrong when nothing was quoted. The tooltip text only enters
        // the DOM on hover, so assert on its trigger: PaymentInfoRow renders
        // the info icon only when it is given text.
        const quoted = renderWithIntl(<ConfirmWithdrawView {...baseProps} networkFee={0} />)
        const withTooltips = quoted.container.querySelectorAll('svg.lucide-info').length
        quoted.unmount()

        const failed = renderWithIntl(<ConfirmWithdrawView {...baseProps} networkFee={0} quoteFailed />)
        expect(failed.container.querySelectorAll('svg.lucide-info').length).toBe(withTooltips - 1)
    })

    it('blocks Retry too — a failed send is not a way past the gate', () => {
        const onConfirm = jest.fn()
        renderWithIntl(
            <ConfirmWithdrawView
                {...baseProps}
                onConfirm={onConfirm}
                networkFee={10}
                belowMinimumMessage="The network fee would leave nothing to deliver."
                error="Something went wrong"
            />
        )

        const retry = screen.getByRole('button', { name: /retry/i })
        expect(retry).toBeDisabled()
        fireEvent.click(retry)
        expect(onConfirm).not.toHaveBeenCalled()
    })

    it('disables Confirm when the live-fee message appears and re-enables it once cleared', () => {
        const onConfirm = jest.fn()
        const message =
            'The network fee to Solana is $3.00, which would leave nothing to deliver. Enter a larger amount.'
        const view = renderWithIntl(
            <ConfirmWithdrawView
                {...baseProps}
                onConfirm={onConfirm}
                amount="2"
                payAmount="2"
                receiveAmount="1.5"
                networkFee={0.5}
            />
        )
        expect(screen.getByRole('button', { name: /withdraw/i })).toBeEnabled()

        view.rerender(
            <ConfirmWithdrawView
                {...baseProps}
                onConfirm={onConfirm}
                amount="2"
                payAmount="2"
                receiveAmount="0"
                networkFee={3}
                belowMinimumMessage={message}
            />
        )
        expect(screen.getByRole('button', { name: /withdraw/i })).toBeDisabled()
        expect(screen.getByText(message)).toBeInTheDocument()

        view.rerender(
            <ConfirmWithdrawView
                {...baseProps}
                onConfirm={onConfirm}
                amount="4"
                networkFee={3}
                receiveAmount="1"
                payAmount="4"
            />
        )
        expect(screen.getByRole('button', { name: /withdraw/i })).toBeEnabled()
        expect(screen.queryByText(message)).not.toBeInTheDocument()
    })

    it('blocks Retry when the balance cannot cover the spend', () => {
        const onConfirm = jest.fn()
        renderWithIntl(
            <ConfirmWithdrawView {...baseProps} onConfirm={onConfirm} insufficientBalance error="Send failed" />
        )

        expect(screen.getByRole('button', { name: /retry/i })).toBeDisabled()
    })
})

// EURC is worth about $1.12, so a quote that delivers 8.90032 EURC must never
// read as $8.90032. The spend stays in dollars: it is USDC.
describe('ConfirmWithdrawView — a token that is not a dollar', () => {
    it.each([
        ['EURC', '8.90032'],
        ['USDe', '10.086357'],
    ])('shows what %s delivers in the token, and the spend in dollars', (symbol, receiveAmount) => {
        mockTokenSymbol = symbol
        try {
            renderWithIntl(
                <ConfirmWithdrawView
                    {...baseProps}
                    amount="10"
                    payAmount="10"
                    receiveAmount={receiveAmount}
                    networkFee={0.03}
                    isCrossChain
                />
            )
            expect(screen.getByText(`${receiveAmount} ${symbol}`)).toBeInTheDocument()
            expect(screen.queryByText(`$${receiveAmount}`)).not.toBeInTheDocument()
            // the spend side is the dollar amount the kernel moves, and the fee is Rhino's USD quote
            expect(screen.getByText('$10')).toBeInTheDocument()
            expect(screen.getByText('$0.03')).toBeInTheDocument()
        } finally {
            mockTokenSymbol = 'USDC'
        }
    })
})

describe('USDC confirmation precision', () => {
    it.each(['0.000001', '0.100001', '12.345678'])('preserves all six decimals for %s', (amount) => {
        const onConfirm = jest.fn()
        renderWithIntl(
            <ConfirmWithdrawView
                {...baseProps}
                amount={amount}
                payAmount={amount}
                receiveAmount={amount}
                onConfirm={onConfirm}
            />
        )
        expect(screen.getByTestId('spend-amount')).toHaveTextContent(amount)
        expect(screen.getAllByText(`$${amount}`)).toHaveLength(2)
        fireEvent.click(screen.getByRole('button', { name: /withdraw/i }))
        expect(onConfirm).toHaveBeenCalledTimes(1)
    })
})

describe('ConfirmWithdrawView — address-book prompt placement', () => {
    it('renders the prompt after the recipient and before the fee rows', () => {
        renderWithIntl(<ConfirmWithdrawView {...baseProps} saveAddressPrompt={<div data-testid="save-prompt" />} />)
        const recipient = screen.getByText(baseProps.toAddress)
        const prompt = screen.getByTestId('save-prompt')
        const fee = screen.getByText('Network fee')
        expect(recipient.compareDocumentPosition(prompt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(prompt.compareDocumentPosition(fee) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('lets the user inspect the full address in a DS tooltip and copy it', () => {
        const evmAddress = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F'
        renderWithIntl(<ConfirmWithdrawView {...baseProps} toAddress={evmAddress} />)

        // copy button is rendered for the full recipient address
        expect(screen.getByRole('button', { name: /copy/i })).toBeInTheDocument()

        // tapping the address opens the DS tooltip with the full monospace address
        fireEvent.click(screen.getByTestId('confirm-to-address-tooltip'))
        const tooltip = screen.getByRole('tooltip')
        expect(tooltip).toHaveTextContent(evmAddress)
        expect(tooltip.querySelector('.font-mono')).not.toBeNull()
    })
})
