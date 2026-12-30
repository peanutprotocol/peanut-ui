import React from 'react'
import { screen, fireEvent, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { WithdrawBankReviewView } from '../WithdrawBankReviewView'
import {
    bankReferenceProblem,
    bankReferenceSpecForRail,
    payoutDefaultReferenceNoteForRail,
    payoutNoteForRail,
} from '../../bank-reference'
import { AccountType, type Account } from '@/interfaces/interfaces'
import { getBankPayout } from '@/utils/bridge.utils'
import { usdPayoutSpeedOptions, type UsdPayoutSpeed, type UsdRailFees } from '../../usd-payout-speed'

jest.mock('@/components/Global/PeanutActionDetailsCard', () => ({
    __esModule: true,
    default: ({ amountDisplay, secondaryAmount }: { amountDisplay?: string; secondaryAmount?: string }) => (
        <div>
            <p data-testid="headline">{amountDisplay}</p>
            <p data-testid="secondary">{secondaryAmount ?? ''}</p>
        </div>
    ),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { fullName: 'Anna Rossi' } } }) }))

const ibanAccount = {
    id: 'acct-1',
    type: AccountType.IBAN,
    identifier: 'de89370400440532013000',
    bic: 'COBADEFFXXX',
    details: { countryCode: 'DEU', accountOwnerName: 'Anna Rossi' },
} as unknown as Account

/** The view is dumb: the harness holds the reference the way the flow hook does. */
const Harness = ({
    rail,
    isLoading = false,
    account = ibanAccount,
    showError = false,
    bankAmount,
    onRetryQuote,
    isSubmitReady = true,
    onAddBankAccountAgain,
    onChangeAmount,
    usdSpeed,
    amount = '50',
    convertedFeeUsd,
    limitsValidation,
}: {
    limitsValidation?: React.ComponentProps<typeof WithdrawBankReviewView>['limitsValidation']
    rail: string
    amount?: string
    convertedFeeUsd?: string
    usdSpeed?: React.ComponentProps<typeof WithdrawBankReviewView>['usdSpeed']
    isLoading?: boolean
    account?: Account
    showError?: boolean
    bankAmount?: { amount?: string; rate?: string }
    onRetryQuote?: () => void
    isSubmitReady?: boolean
    onAddBankAccountAgain?: () => void
    onChangeAmount?: () => void
}) => {
    const [reference, setReference] = React.useState('')
    const spec = bankReferenceSpecForRail(rail)
    // the currency comes from the account, the way the flow hook builds it
    const { currency, bankConvertsTo } = getBankPayout(account)
    return (
        <WithdrawBankReviewView
            bankAccount={account}
            amount={amount}
            convertedFeeUsd={convertedFeeUsd}
            payout={{ currency, bankConvertsTo, ...bankAmount }}
            isRateLoading={false}
            fromSendFlow={false}
            isLoading={isLoading}
            isSubmitReady={isSubmitReady}
            error={{ showError, errorMessage: showError ? 'Something went wrong' : '' }}
            balanceErrorMessage={null}
            referenceSpec={spec}
            payoutNoteKey={payoutNoteForRail(rail)}
            payoutDefaultReferenceNoteKey={payoutDefaultReferenceNoteForRail(rail)}
            reference={reference}
            referenceProblem={spec ? bankReferenceProblem(reference, spec) : null}
            onReferenceChange={setReference}
            onSubmit={jest.fn()}
            onRetryQuote={onRetryQuote}
            onAddBankAccountAgain={onAddBankAccountAgain}
            onChangeAmount={onChangeAmount}
            providerId="bridge-eea"
            usdSpeed={usdSpeed}
            limitsValidation={limitsValidation}
            {...noAddMoney}
        />
    )
}

// TASK-25467: the short-balance actions have their own test (BridgeBankWithdrawView.add-money)
const noAddMoney = {
    addMoney: { gapUsd: undefined, openAddMoney: jest.fn(), isOpen: false, bankSent: undefined, drawer: null },
    onSpendBalance: jest.fn(),
}

const referenceInput = () => screen.queryByLabelText('Reference (optional)') as HTMLInputElement | null
const submitButton = () => screen.getByRole('button', { name: /withdraw/i })

describe('WithdrawBankReviewView — the optional reference', () => {
    it('SEPA: shows the field capped at the rail limit, and an empty reference leaves submit enabled', () => {
        renderWithIntl(<Harness rail="sepa" />)
        expect(referenceInput()).toBeInTheDocument()
        expect(referenceInput()).toHaveAttribute('maxlength', '140')
        expect(submitButton()).toBeEnabled()
    })

    it('a rail with no reference shows no field', () => {
        renderWithIntl(<Harness rail="swift" />)
        expect(referenceInput()).not.toBeInTheDocument()
    })

    it('a reference that breaks the limits disables submit and names the problem after blur', () => {
        renderWithIntl(<Harness rail="sepa" />)
        fireEvent.change(referenceInput()!, { target: { value: 'rent' } })
        expect(submitButton()).toBeDisabled()
        // not an error while the user is still typing
        expect(screen.queryByText(/Use at least 6 characters/)).not.toBeInTheDocument()

        fireEvent.blur(referenceInput()!)
        expect(screen.getByText('Use at least 6 characters, or leave it empty.')).toBeInTheDocument()

        fireEvent.change(referenceInput()!, { target: { value: 'rent #9' } })
        expect(screen.getByText('Use only letters a-z, numbers, spaces and & - . /')).toBeInTheDocument()

        fireEvent.change(referenceInput()!, { target: { value: 'rent september' } })
        expect(submitButton()).toBeEnabled()
    })

    it('ACH: caps the field at its own limit', () => {
        renderWithIntl(<Harness rail="ach" />)
        expect(referenceInput()).toHaveAttribute('maxlength', '10')
    })

    it('Faster Payments: caps the field at its own limit', () => {
        renderWithIntl(<Harness rail="faster_payments" />)
        expect(referenceInput()).toHaveAttribute('maxlength', '18')
    })

    it('SPEI: caps the field at its own limit and refuses punctuation', () => {
        renderWithIntl(<Harness rail="spei" />)
        expect(referenceInput()).toHaveAttribute('maxlength', '40')

        fireEvent.change(referenceInput()!, { target: { value: 'RENTA-09' } })
        expect(submitButton()).toBeDisabled()
        fireEvent.blur(referenceInput()!)
        expect(screen.getByText('Use only letters a-z, numbers and spaces.')).toBeInTheDocument()

        fireEvent.change(referenceInput()!, { target: { value: 'RENTA 09 2026' } })
        expect(submitButton()).toBeEnabled()
    })

    it('Colombia: caps the field at its own limit', () => {
        renderWithIntl(<Harness rail="co_bank_transfer" />)
        expect(referenceInput()).toHaveAttribute('maxlength', '18')
    })

    it('an over-length reference blocks submit on every rail that takes one', () => {
        // maxLength stops typing past the ceiling, so drive the value directly.
        for (const [rail, over] of [
            ['faster_payments', 'x'.repeat(19)],
            ['spei', 'x'.repeat(41)],
            ['co_bank_transfer', 'x'.repeat(19)],
        ] as const) {
            const { unmount } = renderWithIntl(<Harness rail={rail} />)
            fireEvent.change(referenceInput()!, { target: { value: over } })
            expect(submitButton()).toBeDisabled()
            unmount()
        }
    })

    it('while the withdrawal runs the reference is locked', () => {
        renderWithIntl(<Harness rail="sepa" isLoading />)
        expect(referenceInput()).toBeDisabled()
    })

    it('SEPA: says what the reference does, and claims nothing about the sender', () => {
        // Our own round trip recorded the user's own legal name as the payout's
        // sender_name, so the old "arrives from our payment partner" claim is
        // gone rather than replaced by the opposite claim.
        renderWithIntl(<Harness rail="sepa" />)
        expect(screen.getByText(/replaces the default text Bridge sends/)).toBeInTheDocument()
        expect(screen.queryByText(/arrives from/)).not.toBeInTheDocument()
    })

    it('shows no helper text under the field on any rail', () => {
        // Release 166 smoke test: the limits are named by the field error when
        // the text breaks them, so the line under the field went on every rail.
        for (const rail of ['sepa', 'ach', 'wire', 'faster_payments', 'spei', 'co_bank_transfer']) {
            const { unmount } = renderWithIntl(<Harness rail={rail} />)
            expect(screen.queryByText(/bank shows it with the payment/)).not.toBeInTheDocument()
            expect(screen.queryByText(/characters: letters a-z/)).not.toBeInTheDocument()
            expect(screen.queryByText(/spacing and capital letters may change/)).not.toBeInTheDocument()
            unmount()
        }
    })

    it.each(['ach', 'ach_same_day', 'wire', 'spei'])(
        '%s: the provider sheet, not the review, names who the bank shows as the sender',
        async (rail) => {
            renderWithIntl(<Harness rail={rail} />)
            expect(screen.queryByText(/The payment arrives from Bridge/)).not.toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: 'About Bridge' }))
            expect(await screen.findByText(/The payment arrives from Bridge/)).toBeInTheDocument()
        }
    )

    it('says nothing about the sender on a rail we cannot confirm', () => {
        // Faster Payments is absent from the provider's payout configuration.
        renderWithIntl(<Harness rail="faster_payments" />)
        expect(screen.queryByText(/arrives from/)).not.toBeInTheDocument()
    })

    it('a saved account the provider refused offers to add a bank account instead of Retry (TASK-23054)', () => {
        const onAddBankAccountAgain = jest.fn()
        renderWithIntl(<Harness rail="sepa" showError onAddBankAccountAgain={onAddBankAccountAgain} />)
        expect(screen.queryByRole('button', { name: /retry/i })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Add new bank account' }))
        expect(onAddBankAccountAgain).toHaveBeenCalled()
    })

    it('a refused amount offers to change it instead of Retry, which would send the same amount', () => {
        const onChangeAmount = jest.fn()
        renderWithIntl(<Harness rail="sepa" showError onChangeAmount={onChangeAmount} />)
        expect(screen.queryByRole('button', { name: /retry|withdraw/i })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Change amount' }))
        expect(onChangeAmount).toHaveBeenCalledTimes(1)
        expect(screen.getByText('Something went wrong')).toBeInTheDocument()
    })

    it('Retry is disabled while the reference breaks the rail limits', () => {
        // The flow hook returns early on a reference problem, so an enabled
        // Retry here is a button that looks live and does nothing.
        renderWithIntl(<Harness rail="sepa" showError />)
        const retry = screen.getByRole('button', { name: /retry/i })
        expect(retry).toBeEnabled()

        fireEvent.change(referenceInput()!, { target: { value: 'rent' } })
        expect(screen.getByRole('button', { name: /retry/i })).toBeDisabled()
    })

    it('names the reference problem in the error state without waiting for a blur', () => {
        // The user already submitted once, so there is nothing left to "finish
        // typing" — hiding the reason would leave a dead Retry unexplained.
        renderWithIntl(<Harness rail="sepa" showError />)
        fireEvent.change(referenceInput()!, { target: { value: 'rent' } })
        expect(screen.getByText('Use at least 6 characters, or leave it empty.')).toBeInTheDocument()
    })

    it('SEPA: says the default text carries the name only while the user typed none', () => {
        renderWithIntl(<Harness rail="sepa" />)
        expect(screen.getByText(/default text carries your name/)).toBeInTheDocument()

        // A typed reference replaces that whole line — measured on a real
        // transfer (TD-37) — so the sentence goes and the note above it is
        // what tells the user they gave the name up.
        fireEvent.change(referenceInput()!, { target: { value: 'RENT SEPTEMBER' } })
        expect(screen.queryByText(/default text carries your name/)).not.toBeInTheDocument()
        expect(screen.getByText(/replaces the default text Bridge sends/)).toBeInTheDocument()
    })

    it('SEPA: whitespace alone is not a reference, so the sentence stays', () => {
        renderWithIntl(<Harness rail="sepa" />)
        fireEvent.change(referenceInput()!, { target: { value: '   ' } })
        expect(screen.getByText(/default text carries your name/)).toBeInTheDocument()
    })
})

/**
 * The account decides the payout, the way the transfer does (TASK-23054).
 *
 * The flag comes off the IBAN, never off the country picked upstream (QA round
 * 3, W1). The currency comes off the account TYPE: Bridge pays GBP only to a
 * sort-code account, and every IBAN is paid EUR over SEPA, even in the UK.
 */
describe('WithdrawBankReviewView — the account is the only country on the screen', () => {
    const accountFrom = (countryCode: string, type = AccountType.IBAN) =>
        ({ ...ibanAccount, type, details: { ...ibanAccount.details, countryCode } }) as unknown as Account

    it('a euro IBAN gets a EUR rate and no conversion notice', () => {
        renderWithIntl(<Harness rail="sepa" account={accountFrom('DEU')} bankAmount={{ rate: '0.8955' }} />)

        expect(screen.queryByText('Bridge sends EUR to the bank')).not.toBeInTheDocument()
        expect(screen.getByText('1 USD ≈ 0.90 EUR')).toBeInTheDocument()
    })

    it.each([
        ['GBR', 'the UK'],
        ['POL', 'Poland'],
        ['SWE', 'Sweden'],
        ['CHE', 'Switzerland'],
    ])('an IBAN from %s (%s) is paid EUR: EUR rate and amount, and the conversion notice', (countryCode) => {
        // Konrad, 2026-09-25: a UK IBAN quoted "1 USD = 0.7508 GBP" and "£…"
        // while the transfer paid EUR over SEPA
        renderWithIntl(
            <Harness rail="sepa" account={accountFrom(countryCode)} bankAmount={{ rate: '0.8955', amount: '44.78' }} />
        )

        expect(screen.getByText('1 USD ≈ 0.90 EUR')).toBeInTheDocument()
        expect(screen.getByTestId('headline')).toHaveTextContent('€44.78')
        expect(screen.queryByText(/GBP|PLN|SEK|CHF|£/)).not.toBeInTheDocument()
        expect(screen.getByText('Bridge sends EUR to the bank')).toBeInTheDocument()
    })

    it('a UK sort-code account is paid GBP: GBP rate, no EUR notice', () => {
        renderWithIntl(
            <Harness
                rail="faster_payments"
                account={accountFrom('GBR', AccountType.GB)}
                bankAmount={{ rate: '0.7508', amount: '37.54' }}
            />
        )

        expect(screen.getByText('1 USD ≈ 0.75 GBP')).toBeInTheDocument()
        expect(screen.getByTestId('headline')).toHaveTextContent('£37.54')
        expect(screen.queryByText('Bridge sends EUR to the bank')).not.toBeInTheDocument()
    })

    it("a Lithuanian IBAN is euro, so it never borrows another country's currency", () => {
        // the W1 case: the flag said Lithuania while the rate said zloty
        renderWithIntl(<Harness rail="sepa" account={accountFrom('LTU')} bankAmount={{ rate: '0.8955' }} />)

        expect(screen.getByText('1 USD ≈ 0.90 EUR')).toBeInTheDocument()
        expect(screen.queryByText('Bridge sends EUR to the bank')).not.toBeInTheDocument()
    })

    it('a US account converts nothing: no rate row, one amount', () => {
        renderWithIntl(
            <Harness rail="ach" account={accountFrom('USA', AccountType.US)} bankAmount={{ amount: '50.00' }} />
        )

        expect(screen.queryByText('Exchange rate')).not.toBeInTheDocument()
        expect(screen.getByTestId('headline')).toHaveTextContent('$50')
        expect(screen.getByTestId('secondary')).toBeEmptyDOMElement()
    })
})

/**
 * The form stopped asking for a BIC, so a euro account added after that change
 * carries none. An unconditional row read "BIC: N/A" on every new account.
 */
describe('WithdrawBankReviewView — the provider row (TASK-23295)', () => {
    it('ends the details card with Provider · Bridge and its (?)', () => {
        renderWithIntl(<Harness rail="sepa" />)
        expect(screen.getByText('Provider')).toBeInTheDocument()
        const brand = screen.getByText('Bridge')
        expect(screen.getByRole('button', { name: 'About Bridge' })).toBeInTheDocument()
        // the row follows the total, in the same money group
        const total = screen.getByText('Total')
        expect(total.compareDocumentPosition(brand) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(total.closest('.ds-data-row-group')).toContainElement(brand)
    })

    it('says nothing about what the bank statement shows', () => {
        renderWithIntl(<Harness rail="ach" />)
        expect(screen.queryByText(/statement shows/)).not.toBeInTheDocument()
    })
})

describe('WithdrawBankReviewView — the fee of a US withdrawal (TASK-26216)', () => {
    const usAccount = { ...ibanAccount, type: AccountType.US, routingNumber: '021000021' } as unknown as Account
    const cost = (feeUsd: number) => ({
        feeUsd: feeUsd.toFixed(2),
        bankReceivesUsd: '100.00',
        totalUsd: (100 + feeUsd).toFixed(2),
    })
    const fees = (isOn: boolean): UsdRailFees => ({
        minimumAfterFeeUsd: '1.00',
        rails: [
            { rail: 'ach', railFeeUsd: '0.00', minimumUsd: '1.00', ...cost(isOn ? 0.3 : 0) },
            { rail: 'ach_same_day', railFeeUsd: isOn ? '5.00' : '0.00', minimumUsd: '1.00', ...cost(isOn ? 5.3 : 0) },
            { rail: 'wire', railFeeUsd: '20.00', minimumUsd: '21.00', ...cost(isOn ? 20.3 : 20) },
        ],
        ...(isOn && { schedule: { active: true, bps: 30, flatUsd: '0.00' } }),
    })
    /** $100 typed: what the bank gets. */
    const Review = ({ isOn }: { isOn: boolean }) => {
        const [selected, onSelect] = React.useState<UsdPayoutSpeed>('ach')
        const options = usdPayoutSpeedOptions({ fees: fees(isOn) })
        const option = options.find(({ speed }) => speed === selected)!
        return (
            <Harness
                rail={selected}
                account={usAccount}
                amount={option.quote!.totalUsd}
                bankAmount={{ amount: option.quote!.bankReceivesUsd }}
                usdSpeed={{
                    options,
                    selected,
                    onSelect,
                    quote: option.quote!,
                    isFeeLoading: false,
                    hasPayoutFee: option.hasPayoutFee,
                    monthlyAllowance: null,
                }}
            />
        )
    }
    const valueOf = (label: string) => screen.getByText(label).closest<HTMLElement>('.ds-data-row')!
    const feeRow = () => screen.getByText('Fee').closest<HTMLElement>('.ds-data-row')!
    const pickWire = () => {
        const wire = screen.getByRole('tab', { name: 'Wire' })
        fireEvent.mouseDown(wire)
        fireEvent.click(wire)
    }
    const openFeeInfo = () => fireEvent.click(within(feeRow()).getByRole('button', { name: 'More info' }))

    it('shows the total of each speed in the row, and what it is made of in the tooltip', () => {
        renderWithIntl(<Review isOn />)
        expect(feeRow()).toHaveTextContent('$0.30')
        expect(valueOf('Total')).toHaveTextContent('$100.30')
        openFeeInfo()
        expect(screen.getByRole('tooltip')).toHaveTextContent(/^0\.3%$/)

        fireEvent.click(screen.getByRole('switch', { name: 'Same day +$5' }))
        expect(feeRow()).toHaveTextContent('$5.30')
        expect(valueOf('Total')).toHaveTextContent('$105.30')
        expect(screen.getByRole('tooltip')).toHaveTextContent('0.3% + $5')

        pickWire()
        expect(feeRow()).toHaveTextContent('$20.30')
        expect(valueOf('Total')).toHaveTextContent('$120.30')
        // whatever the speed, the bank gets the dollars typed
        expect(valueOf('Bank gets')).toHaveTextContent('$100')
        expect(screen.getByTestId('headline')).toHaveTextContent('$100')
        expect(screen.getByRole('tooltip')).toHaveTextContent('0.3% + $20')
    })

    it('announces the price of a wire as soon as it is picked', () => {
        renderWithIntl(<Review isOn={false} />)
        const live = feeRow().closest('[aria-live="polite"]')
        expect(live).toHaveTextContent('FeeFree')
        pickWire()
        expect(live).toHaveTextContent('Fee$20')
        expect(live).toHaveTextContent('Bank gets$100')
        expect(live).toHaveTextContent('Total$120')
        expect(live).toHaveAttribute('aria-atomic', 'true')
    })

    it('reads as free while no fee is set, with no price at the switch and no terms to accept', () => {
        renderWithIntl(<Review isOn={false} />)
        expect(feeRow()).toHaveTextContent('Free')
        expect(within(feeRow()).queryByRole('button')).toBeNull()
        expect(screen.getByRole('switch', { name: 'Same day' })).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Terms of Service' })).toBeNull()
    })

    it('keeps the terms that a confirm accepts on screen', () => {
        renderWithIntl(<Review isOn />)
        expect(screen.getByRole('link', { name: 'Terms of Service' })).toBeInTheDocument()
    })
})

describe('WithdrawBankReviewView — the BIC row', () => {
    it('shows the BIC of a saved account that still carries one', () => {
        renderWithIntl(<Harness rail="sepa" />)

        expect(screen.getByText('BIC')).toBeInTheDocument()
        expect(screen.getByText('COBADEFFXXX')).toBeInTheDocument()
    })

    it('leaves the row out for an account with no BIC, rather than showing N/A', () => {
        const noBic = { ...ibanAccount, bic: undefined } as unknown as Account
        renderWithIntl(<Harness rail="sepa" account={noBic} />)

        expect(screen.queryByText('BIC')).not.toBeInTheDocument()
        expect(screen.queryByText('N/A')).not.toBeInTheDocument()
    })
})

/**
 * TASK-18624: withdrawing to someone else's account (a parent's) showed the
 * user as the account owner, because a missing stored name fell back to the
 * viewer's own name.
 */
describe('WithdrawBankReviewView — the account owner row', () => {
    it("shows the holder name stored on the account, not the user's", () => {
        const mothersAccount = {
            ...ibanAccount,
            details: { ...ibanAccount.details, accountOwnerName: 'Maria Montenegro' },
        } as unknown as Account
        renderWithIntl(<Harness rail="sepa" account={mothersAccount} />)

        expect(screen.getByText('Account owner')).toBeInTheDocument()
        expect(screen.getByText('Maria Montenegro')).toBeInTheDocument()
        expect(screen.queryByText('Anna Rossi')).not.toBeInTheDocument()
    })

    it("leaves the row out when no holder name was stored, rather than showing the user's name", () => {
        const noOwner = {
            ...ibanAccount,
            details: { ...ibanAccount.details, accountOwnerName: '' },
        } as unknown as Account
        renderWithIntl(<Harness rail="sepa" account={noOwner} />)

        expect(screen.queryByText('Account owner')).not.toBeInTheDocument()
        expect(screen.queryByText('Anna Rossi')).not.toBeInTheDocument()
    })
})

describe('WithdrawBankReviewView — what the bank gets leads (TASK-26382)', () => {
    it('a converted payout: the bank amount leads, the dollars follow, and there is no Fee row', () => {
        renderWithIntl(<Harness rail="sepa" bankAmount={{ amount: '2000', rate: '0.8955' }} />)
        expect(screen.getByTestId('headline')).toHaveTextContent('€2,000')
        expect(screen.getByTestId('secondary')).toHaveTextContent('$50')
        expect(screen.getByText('1 USD ≈ 0.90 EUR')).toBeInTheDocument()
        const rowOf = (label: string) => screen.getByText(label).closest('.ds-data-row')
        expect(rowOf('Bank gets')).toHaveTextContent('€2,000')
        // Peanut's part is in the rate: "Fee $0" would not be true
        expect(screen.queryByText('Fee')).toBeNull()
        expect(rowOf('Total')).toHaveTextContent('$50')
    })

    it('a small payout shows its fee, the total with it, and the terms that a confirm accepts', () => {
        renderWithIntl(
            <Harness rail="sepa" amount="55.94" convertedFeeUsd="1.00" bankAmount={{ amount: '50', rate: '0.9101' }} />
        )
        const rowOf = (label: string) => screen.getByText(label).closest('.ds-data-row')
        expect(rowOf('Bank gets')).toHaveTextContent('€50')
        expect(rowOf('Fee')).toHaveTextContent('$1')
        expect(rowOf('Total')).toHaveTextContent('$55.94')
        expect(screen.getByRole('link', { name: 'Terms of Service' })).toBeInTheDocument()
    })

    it('before the bank amount is known, the total never stands in its place', () => {
        renderWithIntl(<Harness rail="sepa" />)
        expect(screen.getByTestId('headline')).toHaveTextContent('-')
        expect(screen.getByTestId('headline')).not.toHaveTextContent('$')
        expect(screen.getByTestId('secondary')).toBeEmptyDOMElement()
    })

    it('the whole dollar balance: the top amount is what the bank gets, not the total', () => {
        renderWithIntl(
            <Harness
                rail="ach"
                amount="100"
                account={{ ...ibanAccount, type: AccountType.US } as unknown as Account}
                bankAmount={{ amount: '99.70' }}
            />
        )
        expect(screen.getByTestId('headline')).toHaveTextContent('$99.70')
        expect(screen.getByTestId('secondary')).toBeEmptyDOMElement()
    })

    it('a total over the limit says how much can go', () => {
        renderWithIntl(
            <Harness
                rail="sepa"
                bankAmount={{ amount: '2000', rate: '0.8955' }}
                limitsValidation={
                    {
                        isBlocking: true,
                        isWarning: false,
                        remainingLimit: 1000,
                        totalLimit: 1000,
                        limitCurrency: 'USD',
                        daysUntilReset: null,
                        message: null,
                        isLoading: false,
                    } as React.ComponentProps<typeof WithdrawBankReviewView>['limitsValidation']
                }
            />
        )
        expect(screen.getByText('You can withdraw up to $1,000.')).toBeInTheDocument()
    })

    // a failed 30-second refresh: the review, and any step open over it, stays
    it('a failed quote refresh is an inline error with a retry, on the same review', () => {
        const onRetryQuote = jest.fn()
        renderWithIntl(
            <Harness rail="sepa" bankAmount={{ amount: '2000', rate: '0.8955' }} onRetryQuote={onRetryQuote} />
        )
        expect(screen.getByTestId('headline')).toHaveTextContent('€2,000')
        expect(
            screen.getByText('Exchange rates are temporarily unavailable. Please try again in a moment.')
        ).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /retry/i }))
        expect(onRetryQuote).toHaveBeenCalled()
    })

    // Chip: a failed submit, then a failed quote refresh — the submit Retry must
    // not look live while the flow refuses the quote that is no longer current
    it('after a failed submit, the submit Retry waits for a current quote; the quote Retry stays live', () => {
        const onRetryQuote = jest.fn()
        renderWithIntl(
            <Harness
                rail="sepa"
                showError
                isSubmitReady={false}
                bankAmount={{ amount: '2000', rate: '0.8955' }}
                onRetryQuote={onRetryQuote}
            />
        )
        const [quoteRetry, submitRetry] = screen.getAllByRole('button', { name: /retry/i })
        expect(submitRetry).toBeDisabled()
        expect(quoteRetry).toBeEnabled()
    })
})

describe('WithdrawBankReviewView — USD speed and the wire fee (TASK-23054)', () => {
    const usAccount = {
        id: 'acct-us',
        type: AccountType.US,
        identifier: '123456780',
        routingNumber: '021000021',
        details: { countryCode: 'USA', accountOwnerName: 'Anna Rossi' },
    } as unknown as Account

    type Speed = 'ach' | 'ach_same_day' | 'wire'
    const UsdHarness = ({
        initial,
        wireBlock = null,
        wireFeeUsd = '20.00',
        monthlyAllowance = null,
        unpriced,
        changedFee,
        hasPayoutFee = false,
        onSelect = jest.fn(),
    }: {
        initial: Speed
        wireBlock?: 'belowMinimum' | 'accountCannotTake' | null
        wireFeeUsd?: string
        monthlyAllowance?: {
            freeMonthlyUsd: string
            freeRemainingUsd: string
            fee: { percent: number; fixedUsd: number }
        } | null
        /** no price yet: the read runs, or it failed */
        unpriced?: 'loading' | 'failed'
        changedFee?: string
        hasPayoutFee?: boolean
        onSelect?: (speed: Speed) => void
    }) => {
        // the flow hook holds the speed in the URL; the harness holds it here
        const [selected, setSelected] = React.useState<Speed>(initial)
        const feeUsd = selected === 'wire' ? wireFeeUsd : '0.00'
        const quote = { feeUsd, bankReceivesUsd: (50 - Number(feeUsd)).toFixed(2), totalUsd: '50.00' }
        return (
            <WithdrawBankReviewView
                bankAccount={usAccount}
                amount="50"
                payout={{
                    currency: 'usd',
                    bankConvertsTo: null,
                    amount: unpriced ? undefined : quote.bankReceivesUsd,
                }}
                isRateLoading={false}
                fromSendFlow={false}
                isLoading={false}
                isSubmitReady
                error={{ showError: !!changedFee, errorMessage: changedFee ?? '' }}
                isFeeChange={!!changedFee}
                balanceErrorMessage={null}
                referenceSpec={bankReferenceSpecForRail(selected)}
                payoutNoteKey={payoutNoteForRail(selected)}
                payoutDefaultReferenceNoteKey={null}
                reference=""
                referenceProblem={null}
                onReferenceChange={jest.fn()}
                onSubmit={jest.fn()}
                providerId="bridge-us"
                {...noAddMoney}
                usdSpeed={{
                    options: unpriced
                        ? []
                        : [
                              {
                                  speed: 'ach',
                                  railFeeUsd: '0.00',
                                  minimumUsd: '1.00',
                                  hasPayoutFee: false,
                                  block: null,
                              },
                              {
                                  speed: 'ach_same_day',
                                  railFeeUsd: '0.00',
                                  minimumUsd: '1.00',
                                  hasPayoutFee: false,
                                  block: null,
                              },
                              {
                                  speed: 'wire',
                                  railFeeUsd: '20.00',
                                  minimumUsd: '21.00',
                                  hasPayoutFee,
                                  block: wireBlock,
                              },
                          ],
                    selected,
                    onSelect: (speed) => {
                        onSelect(speed)
                        setSelected(speed)
                    },
                    quote: unpriced ? null : quote,
                    isFeeLoading: unpriced === 'loading',
                    hasPayoutFee,
                    monthlyAllowance,
                }}
            />
        )
    }

    // a DataRow: the label's wrapper and the value's wrapper share one row
    const row = (label: string) => screen.getByText(label).closest('.ds-data-row') as HTMLElement
    const sameDay = () => screen.queryByRole('switch', { name: 'Same day' })
    const tab = (name: RegExp) => screen.getByRole('tab', { name })
    // radix tabs activate on mousedown, not click
    const pickTab = (name: RegExp) => {
        fireEvent.mouseDown(tab(name))
        fireEvent.click(tab(name))
    }

    it('titles the section "Send by" and names the tabs without a price', () => {
        renderWithIntl(<UsdHarness initial="ach" />)
        expect(screen.getByRole('heading', { name: 'Send by' })).toBeInTheDocument()
        expect(screen.queryByText('SPEED')).toBeNull()
        expect(tab(/^ACH$/)).toHaveAttribute('aria-selected', 'true')
        expect(tab(/^Wire$/)).toHaveAttribute('aria-selected', 'false')
    })

    it('says how much of the free month is left while the payout fee is on, and nothing while it is off', () => {
        const allowance = { freeMonthlyUsd: '1000.00', freeRemainingUsd: '40.00', fee: { percent: 0.5, fixedUsd: 0 } }
        const { unmount } = renderWithIntl(<UsdHarness initial="ach" monthlyAllowance={allowance} />)
        fireEvent.click(within(row('Fee')).getByRole('button', { name: 'More info' }))
        expect(screen.getByRole('tooltip')).toHaveTextContent('No 0.5% fee on your first $1,000 a month. $40 left.')
        unmount()

        renderWithIntl(<UsdHarness initial="ach" />)
        expect(within(row('Fee')).queryByRole('button')).toBeNull()
    })

    it('says plainly when the free month is used up', () => {
        const allowance = { freeMonthlyUsd: '1000.00', freeRemainingUsd: '0.00', fee: { percent: 0.5, fixedUsd: 0 } }
        renderWithIntl(<UsdHarness initial="ach" monthlyAllowance={allowance} />)
        fireEvent.click(within(row('Fee')).getByRole('button', { name: 'More info' }))
        expect(screen.getByRole('tooltip')).toHaveTextContent(
            "You have used this month's free $1,000. The fee is 0.5%."
        )
    })

    it('names a flat fee in dollars, never as 0%', () => {
        const allowance = { freeMonthlyUsd: '1000.00', freeRemainingUsd: '0.00', fee: { percent: 0, fixedUsd: 1 } }
        renderWithIntl(<UsdHarness initial="ach" monthlyAllowance={allowance} />)
        fireEvent.click(within(row('Fee')).getByRole('button', { name: 'More info' }))
        expect(screen.getByRole('tooltip')).toHaveTextContent("You have used this month's free $1,000. The fee is $1.")
    })

    it.each(['loading', 'failed'] as const)(
        'never calls the withdrawal free while its fee is unknown: %s',
        (unpriced) => {
            renderWithIntl(<UsdHarness initial="ach" unpriced={unpriced} />)
            expect(row('Fee')).not.toHaveTextContent('Free')
            expect(row('Bank gets')).not.toHaveTextContent('$')
            // the amount alone would look like the price
            expect(row('Total')).not.toHaveTextContent('$')
            expect(screen.queryByRole('heading', { name: 'Send by' })).toBeNull()
        }
    )

    it("asks to accept the updated terms for the payout fee, and not for the wire's own $20 (today's price)", () => {
        const { unmount } = renderWithIntl(<UsdHarness initial="wire" />)
        expect(row('Fee')).toHaveTextContent('$20')
        expect(screen.queryByRole('link', { name: 'Terms of Service' })).toBeNull()
        unmount()

        renderWithIntl(<UsdHarness initial="wire" wireFeeUsd="20.30" hasPayoutFee />)
        expect(screen.getByText(/By confirming, you accept Peanut's updated/)).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
            'href',
            expect.stringContaining('/terms')
        )
    })

    it('a changed fee is confirmed with Withdraw, not Retry', () => {
        renderWithIntl(<UsdHarness initial="ach" changedFee="The fee is now $0.50." />)
        expect(screen.getByText('The fee is now $0.50.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
        // read before the next tap: under the button the bottom bar covers it
        const news = screen.getByText('The fee is now $0.50.')
        const button = screen.getByRole('button', { name: 'Withdraw' })
        expect(news.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('reads the wire fee from the backend option, never a fixed number', () => {
        renderWithIntl(<UsdHarness initial="ach" wireFeeUsd="25.00" />)
        pickTab(/^Wire$/)
        expect(row('Fee')).toHaveTextContent('$25')
    })

    it('defaults to ACH with same day off, and the card says when it arrives and that it is free', () => {
        renderWithIntl(<UsdHarness initial="ach" />)
        expect(sameDay()).toHaveAttribute('aria-checked', 'false')
        expect(screen.getByText('Same or next business day')).toBeInTheDocument()
        expect(row('Arrives')).toHaveTextContent('1–3 business days')
        expect(row('Fee')).toHaveTextContent('Free')
        expect(row('Bank gets')).toHaveTextContent(/\$50(\.00)?/)
        expect(row('Routing number')).toHaveTextContent('021000021')
    })

    it('turning same day on picks ach_same_day; off goes back to ach', () => {
        const onSelect = jest.fn()
        renderWithIntl(<UsdHarness initial="ach" onSelect={onSelect} />)
        fireEvent.click(sameDay()!)
        expect(onSelect).toHaveBeenLastCalledWith('ach_same_day')
        expect(sameDay()).toHaveAttribute('aria-checked', 'true')
        expect(row('Arrives')).toHaveTextContent('Same or next business day')
        fireEvent.click(sameDay()!)
        expect(onSelect).toHaveBeenLastCalledWith('ach')
    })

    it('the wire tab hides the same-day row, and going back to ACH keeps what it said', () => {
        const onSelect = jest.fn()
        renderWithIntl(<UsdHarness initial="ach" onSelect={onSelect} />)
        fireEvent.click(sameDay()!)

        pickTab(/^Wire/)
        expect(onSelect).toHaveBeenLastCalledWith('wire')
        expect(sameDay()).toBeNull()

        pickTab(/^ACH/)
        expect(onSelect).toHaveBeenLastCalledWith('ach_same_day')
        expect(sameDay()).toHaveAttribute('aria-checked', 'true')
    })

    it('a wire shows its fee, when it arrives and what the bank receives', () => {
        renderWithIntl(<UsdHarness initial="wire" />)
        expect(tab(/^Wire/)).toHaveAttribute('aria-selected', 'true')
        expect(row('Arrives')).toHaveTextContent('Within hours on a business day')
        expect(row('Fee')).toHaveTextContent(/\$20(\.00)?/)
        expect(row('Bank gets')).toHaveTextContent(/\$30(\.00)?/)
        // the wire memo field replaces the 10-character ACH one
        expect(referenceInput()).toHaveAttribute('maxlength', '140')
    })

    it.each([
        ['belowMinimum' as const, 'Wire needs at least $21.'],
        ['accountCannotTake' as const, 'This account cannot receive a wire'],
    ])('a wire that cannot be picked is a disabled tab with one line that says why (%s)', (block, reason) => {
        const onSelect = jest.fn()
        renderWithIntl(<UsdHarness initial="ach" wireBlock={block} onSelect={onSelect} />)
        expect(screen.getByText(reason)).toBeInTheDocument()
        pickTab(/^Wire/)
        expect(onSelect).not.toHaveBeenCalled()
        expect(tab(/^Wire/)).toBeDisabled()
        // ACH and its same-day row stay usable
        expect(sameDay()).toBeEnabled()
    })

    it('no helper line while the wire can be picked', () => {
        renderWithIntl(<UsdHarness initial="ach" />)
        expect(screen.queryByText(/Wire needs at least/)).toBeNull()
        expect(tab(/^Wire/)).toBeEnabled()
    })
})
