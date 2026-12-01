/**
 * BridgeDepositInstructions — the deposit-instructions block in the
 * transaction drawer.
 *
 * The reference here must be the SAME shortened 10-char form the Add Money
 * screen shows (some banks cap reference fields at 10 chars; Bridge matches
 * deposits on the partial reference). Showing the full form only here made a
 * user believe they wired with the wrong code — the two-different-codes
 * confusion. Nested primitives are stubbed.
 */
import React from 'react'
import { act, render as rtlRender, screen, type RenderOptions } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

const render = (ui: React.ReactElement, options?: RenderOptions) => rtlRender(ui, { wrapper: IntlWrapper, ...options })

jest.mock('@/components/Payment/PaymentInfoRow', () => ({
    PaymentInfoRow: ({ label, value }: { label: React.ReactNode; value: React.ReactNode }) => (
        <div>
            {label}
            {value}
        </div>
    ),
}))
jest.mock('@/components/Global/CopyToClipboard', () => ({
    __esModule: true,
    default: ({ textToCopy }: { textToCopy: string }) => <div data-testid="copy" data-text={textToCopy} />,
}))
jest.mock('@/components/Global/MoreInfo', () => ({ __esModule: true, default: () => <span /> }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => <span /> }))

// import must come after jest.mock
import { BridgeDepositInstructions } from '../BridgeDepositInstructions'

// these components call useTranslations; IntlWrapper supplies the en catalog
// so the English assertions below keep asserting the real shipped copy
const FULL_REFERENCE = 'BRGTESTREF1234567890'
const SHORT_REFERENCE = FULL_REFERENCE.slice(0, 10)

const transaction = {
    extraDataForDrawer: {
        depositInstructions: {
            deposit_message: FULL_REFERENCE,
            bank_name: 'Deutsche Bank',
            bank_address: 'Frankfurt, Germany',
            account_holder_name: 'Peanut Protocol',
            iban: 'DE89370400440532013000',
            bic: 'COBADEFFXXX',
        },
    },
} as unknown as import('@/components/TransactionDetails/transactionTransformer').TransactionDetails

describe('BridgeDepositInstructions deposit message', () => {
    it('shows and copies the same shortened 10-char reference as the Add Money screen', () => {
        render(<BridgeDepositInstructions transaction={transaction} />)

        expect(screen.getByText(SHORT_REFERENCE)).toBeInTheDocument()
        expect(screen.queryByText(FULL_REFERENCE)).not.toBeInTheDocument()

        const copyTexts = screen.getAllByTestId('copy').map((el) => el.getAttribute('data-text'))
        expect(copyTexts).toContain(SHORT_REFERENCE)
        expect(copyTexts).not.toContain(FULL_REFERENCE)
    })
})

// QA 2026-09-24 (QA-10): the MXN receipt showed "Bank address" with nothing under it
describe('BridgeDepositInstructions bank details', () => {
    const open = () => screen.getByText('See bank details').click()

    it('leaves out a row the rail does not provide', () => {
        const spei = {
            extraDataForDrawer: {
                depositInstructions: {
                    deposit_message: FULL_REFERENCE,
                    bank_name: 'STP',
                    account_holder_name: 'Peanut',
                    clabe: '646180546701072890',
                },
            },
        } as unknown as import('@/components/TransactionDetails/transactionTransformer').TransactionDetails
        render(<BridgeDepositInstructions transaction={spei} />)
        act(open)

        expect(screen.getByText('STP')).toBeInTheDocument()
        expect(screen.getByText('646180546701072890')).toBeInTheDocument()
        expect(screen.queryByText('Bank Address')).not.toBeInTheDocument()
    })

    it('folds the details behind a link that names what a tap does', () => {
        render(<BridgeDepositInstructions transaction={transaction} />)
        const toggle = screen.getByRole('button', { name: /See bank details/ })
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByText('Deutsche Bank')).not.toBeInTheDocument()

        act(() => toggle.click())
        expect(toggle).toHaveAttribute('aria-expanded', 'true')
        expect(toggle).toHaveTextContent('Hide bank details')
        expect(screen.getByText('Deutsche Bank')).toBeInTheDocument()

        act(() => toggle.click())
        expect(screen.queryByText('Deutsche Bank')).not.toBeInTheDocument()
    })

    it('keeps the row where the rail provides it', () => {
        render(<BridgeDepositInstructions transaction={transaction} />)
        act(open)
        expect(screen.getByText('Bank Address')).toBeInTheDocument()
        expect(screen.getByText('Frankfurt, Germany')).toBeInTheDocument()
    })
})

// Release 171 journey: a top-up not received yet opens on the details to send to
describe('BridgeDepositInstructions for a transfer not received yet', () => {
    it('starts with the bank details open', () => {
        render(
            <BridgeDepositInstructions
                transaction={
                    {
                        ...transaction,
                        extraDataForDrawer: { ...transaction.extraDataForDrawer, awaitingTransfer: true },
                    } as typeof transaction
                }
            />
        )
        expect(screen.getByText('Hide bank details')).toBeInTheDocument()
        expect(screen.getByText('Deutsche Bank')).toBeInTheDocument()
    })

    it('keeps them folded otherwise', () => {
        render(<BridgeDepositInstructions transaction={transaction} />)
        expect(screen.getByText('See bank details')).toBeInTheDocument()
        expect(screen.queryByText('Deutsche Bank')).not.toBeInTheDocument()
    })
})

// blind QA, Release 171: "LU89 408 0 00 00 4 140 3511", double spaces on copy, the holder name cut off
describe('BridgeDepositInstructions IBAN and holder name', () => {
    const grouped = {
        extraDataForDrawer: {
            ...transaction.extraDataForDrawer,
            awaitingTransfer: true,
            depositInstructions: {
                ...transaction.extraDataForDrawer!.depositInstructions!,
                account_holder_name: 'Peanut Protocol Technology Services S.A.',
                iban: 'LU89 4080 0000 4140 3511',
            },
        },
    } as typeof transaction

    it('shows an IBAN Bridge sent already grouped in groups of 4, and copies it without spaces', () => {
        render(<BridgeDepositInstructions transaction={grouped} />)
        expect(screen.getByText('LU89 4080 0000 4140 3511')).toBeInTheDocument()
        const copyTexts = screen.getAllByTestId('copy').map((el) => el.getAttribute('data-text'))
        expect(copyTexts).toContain('LU894080000041403511')
        expect(copyTexts.some((text) => text?.includes('  '))).toBe(false)
    })

    it('shows the whole holder name, wrapping, with a copy', () => {
        render(<BridgeDepositInstructions transaction={grouped} />)
        const name = screen.getByText('Peanut Protocol Technology Services S.A.')
        // the receipt card truncates `ds-data-row-copyable-value`; the name must not carry it
        expect(name.closest('.ds-data-row-copyable-value')).toBeNull()
        expect(name).toHaveClass('break-words')
        const copyTexts = screen.getAllByTestId('copy').map((el) => el.getAttribute('data-text'))
        expect(copyTexts).toContain('Peanut Protocol Technology Services S.A.')
    })
})
