/**
 * TASK-23054: the claim-to-bank confirm screen read the currency off the
 * account's COUNTRY, so a UK IBAN showed a GBP rate while the claim's transfer
 * (getOfframpConfigFromAccount, on this same object) paid EUR over SEPA.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { type IBankAccountDetails } from '@/components/AddWithdraw/DynamicBankAccountForm'
import { type ClaimLinkData } from '@/services/sendLinks'
import { AccountType } from '@/interfaces/interfaces'
import { ConfirmBankClaimView } from '../Confirm.bank-claim.view'

const mockRateFor = jest.fn()
jest.mock('@/hooks/useGetExchangeRate', () => ({
    __esModule: true,
    default: ({ accountType }: { accountType: AccountType }) => mockRateFor(accountType),
}))
jest.mock('@/components/Global/PeanutActionDetailsCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))

const RATES: Record<string, string> = { iban: '0.8955', gb: '0.7508', us: '1' }

const details = (overrides: Partial<IBankAccountDetails>) =>
    ({
        firstName: 'Anna',
        lastName: 'Rossi',
        email: '',
        accountNumber: '',
        routingNumber: '',
        sortCode: '',
        clabe: '',
        street: '',
        city: '',
        state: '',
        postalCode: '',
        iban: '',
        country: 'GBR',
        ...overrides,
    }) as IBankAccountDetails

const renderConfirm = (
    bankDetails: IBankAccountDetails,
    props: Partial<React.ComponentProps<typeof ConfirmBankClaimView>> = {}
) =>
    renderWithIntl(
        <ConfirmBankClaimView
            onConfirm={jest.fn()}
            onBack={jest.fn()}
            bankDetails={bankDetails}
            fullName="Anna Rossi"
            claimLinkData={{ amount: 5000000n, tokenDecimals: 6, tokenSymbol: 'USDC' } as unknown as ClaimLinkData}
            {...props}
        />
    )

beforeEach(() => {
    mockRateFor.mockImplementation((accountType: string) => ({
        exchangeRate: RATES[accountType] ?? null,
        isFetchingRate: false,
    }))
})

describe('ConfirmBankClaimView — the rate is in the currency the transfer pays', () => {
    it('a UK IBAN shows the EUR rate, never GBP', () => {
        renderConfirm(details({ type: 'iban', iban: 'GB31PRTC00000000000000' }))
        expect(mockRateFor).toHaveBeenCalledWith(AccountType.IBAN)
        expect(screen.getByText('1 USD ≈ 0.90 EUR')).toBeInTheDocument()
        expect(screen.queryByText(/GBP/)).not.toBeInTheDocument()
    })

    it('a UK sort-code account shows the GBP rate', () => {
        renderConfirm(details({ type: 'gb', accountNumber: '12345678', sortCode: '123456' }))
        expect(screen.getByText('1 USD ≈ 0.75 GBP')).toBeInTheDocument()
    })
})

describe('ConfirmBankClaimView — the button under an error', () => {
    const account = details({ type: 'gb', accountNumber: '12345678', sortCode: '123456' })

    it('retries the claim by default', () => {
        const onConfirm = jest.fn()
        renderConfirm(account, { error: 'Try again', onConfirm })
        fireEvent.click(screen.getByRole('button', { name: /retry/i }))
        expect(onConfirm).toHaveBeenCalledTimes(1)
    })

    it('offers the other claim methods instead of Retry when a retry cannot help', () => {
        const onConfirm = jest.fn()
        const onOtherMethod = jest.fn()
        renderConfirm(account, { error: 'Claim it another way.', onConfirm, onOtherMethod })
        expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Claim another way' }))
        expect(onOtherMethod).toHaveBeenCalledTimes(1)
        expect(onConfirm).not.toHaveBeenCalled()
    })

    it('offers to add a bank account instead of Retry when the bank refused this one', () => {
        const onConfirm = jest.fn()
        const onAddBankAccountAgain = jest.fn()
        renderConfirm(account, { error: 'Add the account again.', onConfirm, onAddBankAccountAgain })
        expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Add new bank account' }))
        expect(onAddBankAccountAgain).toHaveBeenCalledTimes(1)
        expect(onConfirm).not.toHaveBeenCalled()
    })
})

describe('ConfirmBankClaimView — a claim that costs a fee (TASK-26216)', () => {
    const account = details({ type: 'us', accountNumber: '123456789', routingNumber: '021000021', country: 'USA' })

    it('shows the fee, what the bank gets and the terms the claim accepts', () => {
        renderConfirm(account, { fee: { feeUsd: '0.30', bankReceivesUsd: '99.70', totalUsd: '100.00' } })
        expect(screen.getByText('$0.30')).toBeInTheDocument()
        expect(screen.getByText('$99.70')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Terms of Service' })).toBeInTheDocument()
    })

    it('says in the tooltip what the fee is made of', () => {
        const fee = {
            feeUsd: '0.30',
            bankReceivesUsd: '99.70',
            totalUsd: '100.00',
            feeParts: { percent: 0.3, fixedUsd: 0 },
        }
        renderConfirm(account, { fee })
        fireEvent.click(screen.getByRole('button', { name: 'More info' }))
        expect(screen.getByRole('tooltip')).toHaveTextContent('0.3%')
    })

    it('shows no rate for dollars to dollars, free or not', () => {
        renderConfirm(account)
        expect(screen.queryByText('Exchange rate')).toBeNull()
        expect(screen.getByText('$0')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'More info' })).toBeNull()
    })

    it('a changed fee is read above the button, and confirmed with it, not with Retry', () => {
        const fee = { feeUsd: '0.30', bankReceivesUsd: '99.70', totalUsd: '100.00' }
        renderConfirm(account, { fee, error: 'The fee is now $0.30.', isFeeChange: true })
        expect(screen.queryByRole('button', { name: /retry/i })).toBeNull()
        const button = screen.getByRole('button', { name: 'Receive now' })
        const news = screen.getByText('The fee is now $0.30.')
        expect(news.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('says nothing about terms for a free claim', () => {
        renderConfirm(account, { fee: { feeUsd: '0.00', bankReceivesUsd: '100.00', totalUsd: '100.00' } })
        expect(screen.queryByRole('link', { name: 'Terms of Service' })).toBeNull()
    })
})
