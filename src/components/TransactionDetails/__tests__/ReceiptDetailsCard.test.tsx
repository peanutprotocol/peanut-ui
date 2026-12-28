// What the details card prints for the rows the view model turns on — the
// labels and values a user reads, after consolidation.
import React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReceiptDetailsCard } from '../ReceiptDetailsCard'
import { useReceiptViewModel } from '../useReceiptViewModel'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '../transactionTransformer'
import type { ReceiptSurface } from '../transaction-types'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useOptionalAuth: () => null }))
jest.mock('@/assets', () => ({}))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '', PIX: '' }))
const mockCopy = jest.fn(async (_text: string) => true)
jest.mock('@/utils/clipboard.utils', () => ({ copyTextToClipboard: (text: string) => mockCopy(text) }))

// rendered without a parent drawer, as on a receipt page
function Card({
    transaction,
    isPublic = false,
    surface = 'page',
}: {
    transaction: TransactionDetails
    isPublic?: boolean
    surface?: ReceiptSurface
}) {
    const vm = useReceiptViewModel(transaction, { isPublic, surface })
    return (
        <QueryClientProvider client={new QueryClient()}>
            <ToastProvider>
                <ReceiptDetailsCard transaction={transaction} vm={vm} shouldShowQrShare={false} />
            </ToastProvider>
        </QueryClientProvider>
    )
}

const vaDeposit = (overrides: Record<string, unknown> = {}, drawer: Record<string, unknown> = {}) =>
    ({
        id: 'dep-1',
        direction: 'bank_deposit',
        userName: 'Bank account',
        fullName: '',
        initials: 'BA',
        amount: 24.32,
        tokenSymbol: 'USDC',
        status: 'completed',
        date: '2026-09-10T10:00:00Z',
        createdAt: '2026-09-10T09:00:00Z',
        completedAt: '2026-09-10T10:00:00Z',
        currency: { code: 'EUR', amount: '21.33' },
        extraDataForDrawer: {
            originalType: 'TRANSACTION_INTENT',
            originalUserRole: EHistoryUserRole.RECIPIENT,
            kind: 'ONRAMP',
            isDepositAccountDeposit: true,
            receipt: { exchange_rate: '0.8769' },
            ...drawer,
        },
        ...overrides,
    }) as unknown as TransactionDetails

describe("ReceiptDetailsCard — deposit into the user's bank details", () => {
    it('names the payer in a From row', () => {
        renderWithIntl(<Card transaction={vaDeposit({}, { payerName: 'Ana Pérez' })} />)
        expect(screen.getByText('From')).toBeInTheDocument()
        expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
    })

    it('says the name was not provided instead of dropping the row', () => {
        renderWithIntl(<Card transaction={vaDeposit()} />)
        expect(screen.getByText('Bank transfer (name not provided)')).toBeInTheDocument()
    })

    it('shows the payer note as plain text under "Sender\'s note"', () => {
        renderWithIntl(<Card transaction={vaDeposit({}, { senderReference: '<b>INVOICE</b> 4471' })} />)
        expect(screen.getByText("Sender's note")).toBeInTheDocument()
        expect(screen.getByText('<b>INVOICE</b> 4471')).toBeInTheDocument()
    })

    it('prints a settled conversion once, with the rate, and no estimate', () => {
        renderWithIntl(<Card transaction={vaDeposit()} />)
        expect(screen.getByText('Converted')).toBeInTheDocument()
        expect(screen.getByText('EUR 21.33 → 24.32 USD')).toBeInTheDocument()
        expect(screen.getByText('1 USD = EUR 0.88')).toBeInTheDocument()
        expect(screen.queryByText('Estimate conversion')).not.toBeInTheDocument()
        expect(screen.queryByText('Exchange rate')).not.toBeInTheDocument()
    })

    // Aleks, 2026-11-13: a deposit sent back was never converted; the same value reads as its rate
    it.each([
        ['refunded', { status: 'refunded', actionLabelKey: 'type.returnedToSender' }, {}],
        ['returned after it failed', { status: 'failed' }, { wasReturned: true }],
    ])('states a %s deposit at its exchange rate, in one row, never as converted', (_case, overrides, drawer) => {
        renderWithIntl(<Card transaction={vaDeposit(overrides, drawer)} />)
        expect(screen.getAllByText('Exchange rate')).toHaveLength(1)
        // the value as the receipt prints it today, signed as the returned money (staging: "1.73 USD → BRL 10")
        expect(screen.getByText('24.32 USD → EUR 21.33')).toBeInTheDocument()
        expect(screen.getByText('1 USD = EUR 0.88')).toBeInTheDocument()
        expect(screen.queryByText('Converted')).not.toBeInTheDocument()
        expect(screen.queryByText('Estimate conversion')).not.toBeInTheDocument()
    })

    // TASK-25496: the later deposit's receipt states this money, at that deposit's rate
    it('states no conversion for a small deposit added to the next one', () => {
        const added = vaDeposit(
            { amount: 0.47, currency: { code: 'EUR', amount: '0.40' } },
            { depositKind: 'added_to_next_deposit', receipt: undefined }
        )
        renderWithIntl(<Card transaction={added} />)
        expect(screen.getByText('Completed')).toBeInTheDocument()
        expect(screen.queryByText('Converted')).not.toBeInTheDocument()
        expect(screen.queryByText('Estimate conversion')).not.toBeInTheDocument()
        expect(screen.queryByText(/USD/)).not.toBeInTheDocument()
    })

    // a completed Pix deposit: R$10 in, 1.76 USDC out, the rate in reais per dollar
    it('keeps a completed Pix deposit as converted, with its rate line', () => {
        const pix = vaDeposit(
            { amount: 1.76, currency: { code: 'BRL', amount: '10.00' } },
            { receipt: { exchange_rate: '5.681818' } }
        )
        renderWithIntl(<Card transaction={pix} />)
        expect(screen.getByText('Converted')).toBeInTheDocument()
        expect(screen.getByText('BRL 10 → 1.76 USD')).toBeInTheDocument()
        expect(screen.getByText('1 USD = BRL 5.68')).toBeInTheDocument()
        expect(screen.queryByText('Exchange rate')).not.toBeInTheDocument()
    })

    // The first real R$20 deposit through Avenia (15 Nov) under TASK-24967: the rate under Converted
    // holds the conversion and gas fees, the flat In Fee is the row. (20.00 − 0.75) ÷ 5.796567 = 3.32 USD.
    it('shows a settled Avenia deposit’s rate under Converted, and the flat fee as the Provider fee row', () => {
        const avenia = vaDeposit(
            { amount: 3.320931, currency: { code: 'BRL', amount: '20.00' } },
            { provider: 'AVENIA', receipt: { exchange_rate: '5.796567' }, providerFeeBrl: '0.75' }
        )
        renderWithIntl(<Card transaction={avenia} />)
        expect(screen.getByText('BRL 20 → 3.32 USD')).toBeInTheDocument()
        expect(screen.getByText('1 USD = BRL 5.80')).toBeInTheDocument()
        expect(screen.getByText('Provider fee')).toBeInTheDocument()
        expect(screen.getByText('R$0.75')).toBeInTheDocument()
    })

    it('shows no fee row without the rate beside it (the API sends both or neither)', () => {
        const feeAlone = vaDeposit(
            { amount: 3.320931, currency: { code: 'BRL', amount: '20.00' } },
            { provider: 'AVENIA', receipt: undefined, providerFeeBrl: '0.75' }
        )
        renderWithIntl(<Card transaction={feeAlone} />)
        expect(screen.queryByText('Provider fee')).not.toBeInTheDocument()
        expect(screen.queryByText(/^1 USD =/)).not.toBeInTheDocument()
    })

    // QA 2026-09-24 (QA-08): one word for the returned state, on the badge and the date row
    it('dates a returned deposit as Returned, never Refunded', () => {
        renderWithIntl(
            <Card transaction={vaDeposit({ status: 'refunded', actionLabelKey: 'type.returnedToSender' })} />
        )
        expect(screen.getByText('Returned')).toBeInTheDocument()
        expect(screen.queryByText('Refunded')).not.toBeInTheDocument()
    })

    it('keeps the estimate wording only while pending', () => {
        renderWithIntl(<Card transaction={vaDeposit({ status: 'pending', completedAt: undefined })} />)
        expect(screen.getByText('Estimate conversion')).toBeInTheDocument()
        expect(screen.getByText('≈ EUR 21.33')).toBeInTheDocument()
        expect(screen.getByText('Exchange rate')).toBeInTheDocument()
        expect(screen.queryByText('Converted')).not.toBeInTheDocument()
    })
})

describe('ReceiptDetailsCard — a deposit the bank sent back (TASK-25464)', () => {
    const returned = vaDeposit(
        { status: 'refunded', actionLabelKey: 'type.returnedToSender' },
        { returnReference: 'TEST-RETURN-REF-0123456789' }
    )

    it('prints the return reference whole and copies it', async () => {
        renderWithIntl(<Card transaction={returned} />)
        expect(screen.getByText('Return reference')).toBeInTheDocument()
        const value = screen.getByText('TEST-RETURN-REF-0123456789')
        expect(value.closest('.ds-data-row-copyable-value')).toBeNull()
        fireEvent.click(value.parentElement!.querySelector('button')!)
        await waitFor(() => expect(mockCopy).toHaveBeenCalledWith('TEST-RETURN-REF-0123456789'))
    })

    it('a shared receipt never shows it', () => {
        renderWithIntl(<Card transaction={returned} isPublic />)
        expect(screen.queryByText('Return reference')).not.toBeInTheDocument()
    })
})

describe('ReceiptDetailsCard — token rows', () => {
    it('never prints a Token amount row, even on a cancelled non-stable withdraw', () => {
        const tokenDetails = { tokenSymbol: 'ETH', chainName: 'Base', tokenIcon: 'x', chainIconUrl: '' }
        renderWithIntl(
            <Card
                transaction={vaDeposit(
                    {
                        direction: 'withdraw',
                        status: 'cancelled',
                        tokenSymbol: 'ETH',
                        tokenAmount: '0.0041',
                        currency: undefined,
                        sourceView: 'history',
                        tokenDisplayDetails: tokenDetails,
                    },
                    { kind: 'CRYPTO_WITHDRAW', isDepositAccountDeposit: undefined }
                )}
            />
        )
        expect(screen.queryByText('Token amount')).not.toBeInTheDocument()
        expect(screen.queryByText('24.32')).not.toBeInTheDocument()
    })
})

describe('ReceiptDetailsCard — dates and document rows', () => {
    it('prints Created and Completed, never "Issued on" or a receipt reference', () => {
        renderWithIntl(<Card transaction={vaDeposit()} />)
        expect(screen.getByText('Created')).toBeInTheDocument()
        expect(screen.getByText('Completed')).toBeInTheDocument()
        expect(screen.queryByText('Issued on')).not.toBeInTheDocument()
        expect(screen.queryByText('Receipt reference')).not.toBeInTheDocument()
        expect(screen.queryByText('dep-1')).not.toBeInTheDocument()
    })

    it('prints one Cancelled row on a cancelled receipt', () => {
        renderWithIntl(
            <Card
                transaction={vaDeposit({
                    status: 'cancelled',
                    completedAt: undefined,
                    cancelledDate: '2026-09-11T08:00:00Z',
                })}
            />
        )
        expect(screen.getByText('Created')).toBeInTheDocument()
        expect(screen.getAllByText('Cancelled')).toHaveLength(1)
        expect(screen.queryByText('Completed')).not.toBeInTheDocument()
    })
})

describe('ReceiptDetailsCard — the provider row (TASK-23295)', () => {
    const mantecaQr = () =>
        vaDeposit(
            {
                id: 'qr-1',
                direction: 'qr_payment',
                userName: 'Merchant',
                fee: 0,
                currency: { code: 'ARS', amount: '1000' },
            },
            { kind: 'QR_PAY', provider: 'MANTECA', isDepositAccountDeposit: false, receipt: undefined }
        )

    it('names the provider after the fee rows, with a (?) that opens the sheet', () => {
        renderWithIntl(<Card transaction={mantecaQr()} />)
        expect(screen.getByText('Provider')).toBeInTheDocument()
        expect(screen.getByText('Manteca')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'About Manteca' })).toBeInTheDocument()
        const fee = screen.getByText('Fee')
        expect(fee.compareDocumentPosition(screen.getByText('Manteca')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('prints no provider row when no provider moved the money', () => {
        renderWithIntl(<Card transaction={vaDeposit()} />)
        expect(screen.queryByText('Provider')).not.toBeInTheDocument()
    })
})

describe('ReceiptDetailsCard — network fee (TASK-23487)', () => {
    const withdraw = (networkFeeDetails: Record<string, unknown>, recipientReceivesUsd?: number) =>
        vaDeposit(
            {
                direction: 'withdraw',
                userName: '0x1f9a04c7d',
                amount: 64.5,
                currency: undefined,
                sourceView: 'status',
                networkFeeDetails,
                recipientReceivesUsd,
            },
            {
                kind: 'CRYPTO_WITHDRAW',
                originalUserRole: EHistoryUserRole.SENDER,
                isDepositAccountDeposit: undefined,
                receipt: undefined,
            }
        )

    it('prints Pending while the fee settles', () => {
        renderWithIntl(<Card transaction={withdraw({ state: 'pending' })} />)
        expect(screen.getByText('Network fee')).toBeInTheDocument()
        expect(screen.getByText('Pending')).toBeInTheDocument()
        expect(screen.queryByText('Recipient receives')).not.toBeInTheDocument()
    })

    it('prints the quote as an estimate while the fee settles', () => {
        renderWithIntl(<Card transaction={withdraw({ state: 'pending', amountDisplay: '$1.43' })} />)
        expect(screen.getByText('≈ $1.43')).toBeInTheDocument()
        expect(screen.queryByText('Pending')).not.toBeInTheDocument()
        expect(screen.queryByText('Recipient receives')).not.toBeInTheDocument()
    })

    it('prints Sponsored by Peanut! for a settled zero fee', () => {
        renderWithIntl(<Card transaction={withdraw({ state: 'sponsored' })} />)
        expect(screen.getByText('Network fee')).toBeInTheDocument()
        expect(screen.getByText('Sponsored by Peanut!')).toBeInTheDocument()
    })

    it('prints the charged fee and what the recipient received, never a $0 placeholder', () => {
        renderWithIntl(<Card transaction={withdraw({ state: 'charged', amountDisplay: '$1.43' }, 63.067329)} />)
        expect(screen.getByText('Network fee')).toBeInTheDocument()
        expect(screen.getByText('$1.43')).toBeInTheDocument()
        expect(screen.getByText('Recipient receives')).toBeInTheDocument()
        expect(screen.getByText('$63.07')).toBeInTheDocument()
        expect(screen.queryByText('$0')).not.toBeInTheDocument()
        const fee = screen.getByText('Network fee')
        expect(
            fee.compareDocumentPosition(screen.getByText('Recipient receives')) & Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy()
    })
})

describe('ReceiptDetailsCard — the Transaction ID of a crypto withdrawal', () => {
    const txHash = `0x${'a1'.repeat(32)}`
    const withdrawal = vaDeposit(
        {
            direction: 'withdraw',
            userName: '0x9e5b1f0c4a7d3286be1f05c9a2d4783e6b0faec9',
            currency: undefined,
            txHash,
            explorerUrl: `https://arbiscan.io/tx/${txHash}`,
            bankAccountDetails: { identifier: '0x9e5b1f0c4a7d3286be1f05c9a2d4783e6b0faec9', type: 'address' },
        },
        {
            kind: 'CRYPTO_WITHDRAW',
            originalUserRole: EHistoryUserRole.SENDER,
            isDepositAccountDeposit: undefined,
            receipt: undefined,
        }
    )
    const isBefore = (a: HTMLElement, b: HTMLElement) =>
        !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

    it('opens the drawer card as an explorer link, in place of the address', () => {
        renderWithIntl(<Card transaction={withdrawal} surface="drawer" />)
        expect(screen.getByRole('link')).toHaveAttribute('href', `https://arbiscan.io/tx/${txHash}`)
        expect(screen.queryByText('Address')).not.toBeInTheDocument()
        expect(isBefore(screen.getByText('Transaction ID'), screen.getByText('Created'))).toBe(true)
    })

    it('stays under the dates on the full receipt, which keeps the address', () => {
        renderWithIntl(<Card transaction={withdrawal} />)
        expect(screen.getByRole('link')).toHaveAttribute('href', `https://arbiscan.io/tx/${txHash}`)
        expect(isBefore(screen.getByText('Address'), screen.getByText('Created'))).toBe(true)
        expect(isBefore(screen.getByText('Created'), screen.getByText('Transaction ID'))).toBe(true)
    })
})

// Aleks, 2026-11-14 (TASK-24947): a Pix payout names its account "Pix key", prints a CPF, CNPJ or
// phone key punctuated, and the copy button copies the key itself
describe('ReceiptDetailsCard — the Pix key a payout paid', () => {
    const pixPayout = (identifier: string, type = 'pix') =>
        ({
            id: 'wd-1',
            direction: 'bank_withdraw',
            userName: 'Bank account',
            fullName: '',
            initials: 'BA',
            amount: 18.87,
            tokenSymbol: 'USDC',
            status: 'completed',
            date: '2026-11-14T10:00:00Z',
            createdAt: '2026-11-14T10:00:00Z',
            completedAt: '2026-11-14T10:04:00Z',
            currency: { code: 'BRL', amount: '100.00' },
            bankAccountDetails: { identifier, type },
            extraDataForDrawer: {
                originalType: 'TRANSACTION_INTENT',
                originalUserRole: EHistoryUserRole.SENDER,
                kind: 'OFFRAMP',
                provider: 'AVENIA',
            },
        }) as unknown as TransactionDetails

    it.each([
        // the middle six digits only (D2, TASK-25651)
        ['a CPF', '11144477735', '***.444.777-**'],
        ['a phone', '+5511987654321', '11 98765-4321'],
        ['a CNPJ', '12345678000195', '12.345.678/0001-95'],
        ['an email', 'ana.souza@example.com', 'ana.souza@example.com'],
        // whole: a receipt used to cut it at 32 characters
        ['a random', '123e4567-e89b-12d3-a456-426614174000', '123e4567-e89b-12d3-a456-426614174000'],
    ])('labels %s key "Pix key" and prints it as %s', (_kind, key, shown) => {
        renderWithIntl(<Card transaction={pixPayout(key)} />)
        expect(screen.getByText('Pix key')).toBeInTheDocument()
        expect(screen.getByText(shown)).toBeInTheDocument()
        expect(screen.queryByText('Account number')).not.toBeInTheDocument()
    })

    // no receipt prints a Transfer ID (Aleks, 2026-12-03): a withdrawal or a send to another person's key
    it.each(['bank_withdraw', 'send'] as const)('prints no Transfer ID on a %s payout', (direction) => {
        renderWithIntl(<Card transaction={{ ...pixPayout('+5511987654321'), direction }} />)
        expect(screen.queryByText('Transfer ID')).not.toBeInTheDocument()
        expect(screen.queryByText(/WD-1/i)).not.toBeInTheDocument()
    })

    it.each([
        ['a phone', '+5511987654321', '11 98765-4321'],
        // an email read as an IBAN would come out upper case
        ['an email', 'ana.souza@example.com', 'ana.souza@example.com'],
    ])('copies %s key itself, never the printed form', async (_kind, key, shown) => {
        renderWithIntl(<Card transaction={pixPayout(key, 'BANK_PIX')} />)
        const row = screen.getByText(shown).parentElement!
        fireEvent.click(row.querySelector('button')!)
        await waitFor(() => expect(mockCopy).toHaveBeenCalledWith(key))
    })

    it("copies the owner's raw CPF key, though it prints masked", async () => {
        renderWithIntl(<Card transaction={pixPayout('11144477735', 'BANK_PIX')} />)
        fireEvent.click(screen.getByText('***.444.777-**').parentElement!.querySelector('button')!)
        await waitFor(() => expect(mockCopy).toHaveBeenCalledWith('11144477735'))
    })

    // the receipt card cuts a copyable value to one line; a key the payer must read stays whole
    it('prints a copyable random key whole', () => {
        const key = '123e4567-e89b-12d3-a456-426614174000'
        renderWithIntl(<Card transaction={pixPayout(key, 'BANK_PIX')} />)
        expect(screen.getByText(key).closest('.ds-data-row-copyable-value')).toBeNull()
        expect(screen.getByText(key).parentElement!.querySelector('button')).not.toBeNull()
    })

    it('copies no key on a shared receipt', () => {
        renderWithIntl(<Card transaction={pixPayout('+5511987654321', 'BANK_PIX')} isPublic />)
        expect(screen.getByText('11 98765-4321').parentElement!.querySelector('button')).toBeNull()
    })
})

// TASK-25651: the parties and the trace of an Avenia Pix payout, from pixPayoutRows
describe('ReceiptDetailsCard — Pix payout rows', () => {
    const E2E = 'E18236120202611061000Fx0Peanut01'
    const send = {
        id: 'wd-2',
        direction: 'send',
        userName: 'Bruno Lima',
        fullName: '',
        initials: 'BL',
        amount: 18.87,
        tokenSymbol: 'USDC',
        status: 'completed',
        date: '2026-11-06T10:03:00Z',
        createdAt: '2026-11-06T10:00:00Z',
        completedAt: '2026-11-06T10:03:00Z',
        currency: { code: 'BRL', amount: '100.00' },
        bankAccountDetails: { identifier: '***.444.777-**', type: 'BANK_PIX' },
        extraDataForDrawer: {
            originalType: 'TRANSACTION_INTENT',
            originalUserRole: EHistoryUserRole.SENDER,
            kind: 'OFFRAMP',
            provider: 'AVENIA',
            isPix: true,
            senderName: 'Demo User',
            pixPayout: {
                pixKey: '***.444.777-**',
                holderName: 'BRUNO LIMA',
                bankName: 'Nubank',
                ownAccount: false,
                endToEndId: E2E,
            },
        },
    } as unknown as TransactionDetails

    it('prints From, To, the key, Bank and the Pix transaction ID, and one date', () => {
        renderWithIntl(<Card transaction={send} isPublic />)
        expect(screen.getByText('From').parentElement!.parentElement).toHaveTextContent('Demo User')
        expect(screen.getByText('To').parentElement!.parentElement).toHaveTextContent('Bruno Lima')
        expect(screen.getByText('***.444.777-**')).toBeInTheDocument()
        expect(screen.getByText('Nubank')).toBeInTheDocument()
        expect(screen.getByText('Pix transaction ID')).toBeInTheDocument()
        expect(screen.getByText(E2E).closest('.ds-data-row-copyable-value')).toBeNull()
        expect(screen.getByText('Completed')).toBeInTheDocument()
        expect(screen.queryByText('Created')).not.toBeInTheDocument()
    })

    it('shows the Avenia payer tooltip on the From row on tap and keyboard focus', () => {
        renderWithIntl(<Card transaction={send} isPublic />)
        const trigger = screen.getByTestId('pix-payer-info')
        const button = trigger.querySelector('button')!
        expect(button).toBeInTheDocument()
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

        fireEvent.focus(button)
        const tooltip = screen.getByRole('tooltip')
        expect(button).toHaveAttribute('aria-describedby', tooltip.id)
        expect(tooltip).toHaveTextContent('AVENIA SOCIEDADE PRESTADORA DE SERVICOS DE ATIVOS VIRTUAIS LTDA')
        expect(tooltip).toHaveTextContent('CNPJ 50.224.164/0001-70')
        expect(tooltip).toHaveTextContent('Stark Bank')

        fireEvent.keyDown(button, { key: 'Escape' })
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

        fireEvent.click(trigger)
        expect(screen.getByRole('tooltip')).toBeInTheDocument()
    })

    it('shows the Pix key holder name in To even on an own-account withdrawal', () => {
        const ownWithdrawal = {
            ...send,
            direction: 'bank_withdraw',
            extraDataForDrawer: {
                ...send.extraDataForDrawer,
                senderName: 'abstaging',
                pixPayout: {
                    pixKey: 'balinda.centar@gmail.com',
                    holderName: 'ALEKSANDAR BALINDA',
                    bankName: 'Banco Inter S.A.',
                    ownAccount: true,
                    endToEndId: E2E,
                },
            },
        } as unknown as TransactionDetails
        renderWithIntl(<Card transaction={ownWithdrawal} isPublic />)
        expect(screen.getByText('From').parentElement!.parentElement).toHaveTextContent('abstaging')
        expect(screen.getByText('To').parentElement!.parentElement).toHaveTextContent('Aleksandar Balinda')
    })

    it('omits the Pix payer tooltip on a non-Avenia From row', () => {
        renderWithIntl(<Card transaction={vaDeposit()} />)
        expect(screen.getByText('From')).toBeInTheDocument()
        expect(screen.queryByTestId('pix-payer-info')).not.toBeInTheDocument()
    })
})
