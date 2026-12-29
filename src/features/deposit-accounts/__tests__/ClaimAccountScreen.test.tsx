import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/i18n/app/messages/en.json'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { ClaimAccountContent as ClaimAccountScreen } from '../components/ClaimAccountContent'
import { CLAIMABLE_COP, CLAIMABLE_EUR, CLAIMABLE_USD_PREVIEW } from '../__fixtures__/railPolicy'
import { DEPOSIT_RAILS } from '../rails'
import type { ClaimableCorridor, DepositRail, ExtraAccountOffer } from '../types'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const openWhoCanPay = () =>
    fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.claim.whoCanPay }))

type ClaimProps = {
    onTopUp?: () => void
    onClaim?: () => void
    error?: string
    isWaiting?: boolean
    onContactSupport?: () => void
    isUnavailable?: boolean
    rail?: DepositRail
    terms?: ClaimableCorridor
    freeAccounts?: number
    offer?: ExtraAccountOffer
    onKeepBoth?: () => void
}

const claim = ({ rail = DEPOSIT_RAILS.SEPA_EU, ...props }: ClaimProps = {}) =>
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <ToastProvider>
                <ClaimAccountScreen
                    rail={rail}
                    userName="Demo User"
                    isClaiming={false}
                    onClaim={() => {}}
                    onBack={() => {}}
                    {...props}
                />
            </ToastProvider>
        </NextIntlClientProvider>
    )

/**
 * The claim route carries a server-side rollout gate that refuses users
 * outside the rollout whatever the client-side flag says. That refusal is not
 * a failure the user can retry their way out of, and the backend's own
 * sentence is written for us, not for them.
 */
describe('the claim screen when the backend refuses to open an account', () => {
    it('says the feature is not open to them yet, in our own words', () => {
        claim({ error: 'deposit accounts are not enabled', isUnavailable: true })

        expect(screen.getByText(messages.depositAccounts.gate.notYetTitle)).toBeInTheDocument()
        expect(screen.getByText(messages.depositAccounts.gate.notYetBody)).toBeInTheDocument()
        expect(screen.queryByText('deposit accounts are not enabled')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /open .* account/i })).not.toBeInTheDocument()
    })

    it('still shows an ordinary failure, which is worth retrying', () => {
        claim({ error: 'Could not open the account' })

        expect(screen.getByText(messages.depositAccounts.claim.errorTitle)).toBeInTheDocument()
        expect(screen.getByText('Could not open the account')).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.gate.notYetTitle)).not.toBeInTheDocument()
    })

    it.each([
        [true, 'Not reopened yet'],
        [undefined, 'Not opened yet'],
    ] as const)('does not call it a failure while the provider has not answered (reopens: %s)', (reopens, title) => {
        const text = messages.depositAccounts.errors.refused
        claim({ terms: { ...CLAIMABLE_EUR, reopens }, error: text, isWaiting: true, onContactSupport: () => {} })
        expect(screen.getByText(title)).toBeInTheDocument()
        expect(screen.getByText(text)).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.claim.errorTitle)).toBeNull()
        expect(screen.getByRole('button', { name: messages.depositAccounts.gate.supportCta })).toBeInTheDocument()
    })

    it('says why the last account closed before it offers a new one', () => {
        claim({ terms: { ...CLAIMABLE_EUR, closedUnusedAt: '2027-01-28T14:00:00.000Z' } })

        expect(
            screen.getByText(
                'Your last account closed on January 28, 2027 because no money arrived. This one has new bank details.'
            )
        ).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /open .* account/i })).toBeEnabled()
    })

    it('offers the closed account back, and promises nothing about its bank details', () => {
        const onClaim = jest.fn()
        claim({ terms: { ...CLAIMABLE_EUR, closedUnusedAt: '2027-01-28T14:00:00.000Z', reopens: true }, onClaim })

        expect(screen.getByText('It closed on January 28, 2027 because no money arrived.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Reopen EUR account' }))
        expect(onClaim).toHaveBeenCalledTimes(1)
    })

    it('switches only after the user confirmed what it closes, and offers the transfer that closes nothing', () => {
        const onTopUp = jest.fn()
        const onClaim = jest.fn()
        const swap = { ...CLAIMABLE_EUR, blockedBy: 'account-limit' as const, swapFrom: { id: 'usd', currency: 'USD' } }
        claim({ terms: swap, onTopUp, onClaim })

        expect(screen.getByText('Your USD account closes for good')).toBeInTheDocument()
        expect(screen.getByText('Money sent to it goes back to the sender.')).toBeInTheDocument()

        const open = () => fireEvent.click(screen.getByTestId('claim-account'))
        open()
        expect(onClaim).not.toHaveBeenCalled()
        expect(screen.getByText('Switch to EUR?')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Keep USD account' }))
        expect(onClaim).not.toHaveBeenCalled()
        open()
        fireEvent.click(screen.getByTestId('claim-swap-confirm'))
        expect(onClaim.mock.calls).toEqual([[swap.swapFrom]])

        expect(screen.getByText('Add EUR once. The USD account stays open.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'One-time EUR transfer' }))
        expect(onTopUp).toHaveBeenCalled()
    })

    it('opens an ordinary account on the first tap', () => {
        const onClaim = jest.fn()
        claim({ terms: CLAIMABLE_EUR, onClaim })
        fireEvent.click(screen.getByTestId('claim-account'))
        expect(onClaim).toHaveBeenCalledTimes(1)
    })

    it.each([
        [{}, null],
        [{ pausesIfIdle: true }, /^If no money arrives for 3 months, we may pause it\./],
        [{ closesIfUnused: true }, /^If no money arrives in about five weeks, we pause it\./],
        [{ pausesIfIdle: true, closesIfUnused: true }, /3 months, or five weeks for a new account/],
    ] as const)('says when an account is paused only where the API says so: %j', (rule, line) => {
        claim({ terms: { ...CLAIMABLE_EUR, ...rule } })
        if (line) expect(screen.getByText(line)).toHaveTextContent('you can switch it on again.')
        else expect(screen.queryByText(/pause/)).not.toBeInTheDocument()
    })

    it('says that this is the free one, and what more cost', () => {
        const { unmount } = claim({ terms: CLAIMABLE_EUR, freeAccounts: 1 })
        expect(screen.getByRole('button', { name: 'Open free EUR account' })).toBeInTheDocument()
        expect(screen.getByTestId('free-account')).toHaveTextContent(/^You get one free account\.$/)
        unmount()
        claim({ terms: CLAIMABLE_EUR, freeAccounts: 1, offer: { priceUsd: 10, months: 6, left: 4 } })
        expect(screen.getByTestId('free-account')).toHaveTextContent(
            'You get one free account. More are $10 for 6 months.'
        )
    })

    it('follows the limit that the API sends', () => {
        claim({ terms: CLAIMABLE_EUR, freeAccounts: 2 })
        expect(screen.getByTestId('free-account')).toHaveTextContent('You get 2 free accounts.')
    })

    it('offers to pay for both accounts beside the free swap, which leads', () => {
        const onKeepBoth = jest.fn()
        const swapFrom = { id: 'usd', currency: 'USD' }
        claim({
            terms: { ...CLAIMABLE_EUR, blockedBy: 'account-limit', swapFrom, extra: true },
            offer: { priceUsd: 10, months: 6, left: 4 },
            onKeepBoth,
        })
        expect(screen.getByTestId('claim-account')).toHaveTextContent('Switch to EUR')
        fireEvent.click(screen.getByRole('button', { name: 'Keep both for $10' }))
        expect(onKeepBoth).toHaveBeenCalled()
    })

    it('switches a paused account on again, and says what happens to money sent to it', () => {
        const onClaim = jest.fn()
        const paused = { since: '2027-04-28T14:05:00.000Z', reason: 'idle' as const }
        claim({ terms: { ...CLAIMABLE_EUR, reopens: true, paused }, onClaim })
        expect(screen.getByText('EUR account paused')).toBeInTheDocument()
        expect(screen.getByText(/Payments to it go back to the sender\./)).toBeInTheDocument()
        expect(screen.getByText('The bank details can change. We tell you if they do.')).toBeInTheDocument()
        expect(screen.queryByText(/closed/i)).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Switch it on' }))
        expect(onClaim).toHaveBeenCalledTimes(1)
    })

    it('waits, with no button, while the switch-on has no answer', () => {
        const paused = { since: '2027-04-28T14:05:00.000Z', reason: 'idle' as const, switchingOn: true as const }
        claim({ terms: { ...CLAIMABLE_EUR, reopens: true, paused } })
        expect(screen.getByText('Switching on the EUR account')).toBeInTheDocument()
        expect(screen.queryByTestId('claim-account')).not.toBeInTheDocument()
    })

    it('keeps the conditions on screen when nothing has failed', () => {
        claim()

        expect(screen.queryByText(messages.depositAccounts.gate.notYetTitle)).not.toBeInTheDocument()
        expect(screen.getByText(messages.depositAccounts.claim.conditionNoReference)).toBeInTheDocument()
    })
})

/**
 * The CTA has to END the page. The app shell reserves 6rem below the scroller
 * to clear the fixed bottom nav, and that reservation clears whatever the last
 * element is. With a Callout after the button the reservation cleared the
 * Callout, and at 375x667 the button first painted 49px inside the band
 * the nav owns — visible, and a tap on it changed tabs.
 */
describe('the CTA ends the page, so the shell reservation clears it', () => {
    const orderOf = (cta: HTMLElement, note: HTMLElement) =>
        cta.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_PRECEDING ? 'note-first' : 'cta-first'

    it.each([
        ['the conditions', {}, messages.depositAccounts.claim.conditionNoReference],
        ['a failure', { error: 'Could not open the account' }, 'Could not open the account'],
        // the tallest the step gets: three rule lines and the state note, all
        // of which have to fit above the button rather than push it into the nav
        [
            'the payer terms',
            { rail: DEPOSIT_RAILS.ACH_US, terms: CLAIMABLE_USD_PREVIEW },
            messages.depositAccounts.claim.statePending,
        ],
    ])('puts %s above the button', (_name, props, noteText) => {
        const { rail, terms } = props as ClaimProps
        claim(props as ClaimProps)
        if (terms) openWhoCanPay()
        const cta = screen.getByRole('button', { name: new RegExp(`Open ${rail?.currency ?? 'EUR'} account`, 'i') })
        expect(orderOf(cta, screen.getByText(noteText))).toBe('note-first')
    })
})

/**
 * The terms are the reason to open an account or not, so the step states them
 * before the tap — the same three lines, from the same resolver, as the
 * details screen states once the account exists.
 */
describe('the claim screen when the backend previewed the terms', () => {
    // QA 2026-09-24: each rule once per screen — the floor is a rule line, not a second "good to know" item
    it('states the minimum deposit once', () => {
        claim({ terms: CLAIMABLE_EUR })
        openWhoCanPay()

        expect(screen.getAllByText(/Minimum/)).toHaveLength(1)
        expect(screen.getByText('Minimum: €1')).toBeInTheDocument()
    })

    const ruleText = (key: keyof typeof messages.depositAccounts.rules) => messages.depositAccounts.rules[key].line

    // TASK-23054: the terms sit behind one closed toggle, so the benefit rows are the screen
    it('keeps who may pay in behind a closed toggle', () => {
        claim({ rail: DEPOSIT_RAILS.ACH_US, terms: CLAIMABLE_USD_PREVIEW })

        expect(screen.getByRole('button', { name: messages.depositAccounts.claim.whoCanPay })).toHaveAttribute(
            'aria-expanded',
            'false'
        )
        expect(screen.queryByText(ruleText('ownOrBusinessAny'))).not.toBeInTheDocument()
    })

    it('states who may pay in: the holder, a business, another person', () => {
        claim({ rail: DEPOSIT_RAILS.ACH_US, terms: CLAIMABLE_USD_PREVIEW })
        openWhoCanPay()

        expect(screen.getByText(ruleText('ownOrBusinessAny'))).toBeInTheDocument()
        expect(screen.getByText('Other people: Under $4,000 per transfer')).toBeInTheDocument()
    })

    it('states the Colombian terms in the lines the details screen uses', () => {
        claim({ rail: DEPOSIT_RAILS.BANK_TRANSFER_CO, terms: CLAIMABLE_COP })
        openWhoCanPay()

        expect(screen.getByText(ruleText('ownAccount'))).toBeInTheDocument()
        expect(screen.getByText(ruleText('businessAllowed'))).toBeInTheDocument()
        expect(screen.getByText(ruleText('individualNotYet'))).toBeInTheDocument()
    })

    it('lists the reference rule in the conditions, with the terms on screen', () => {
        claim({ rail: DEPOSIT_RAILS.ACH_US, terms: CLAIMABLE_USD_PREVIEW })

        expect(screen.getByText(messages.depositAccounts.claim.conditionNoReference)).toBeInTheDocument()
    })

    it('says the state rule is still to come only where one exists — the dollar corridor', () => {
        claim({ rail: DEPOSIT_RAILS.ACH_US, terms: CLAIMABLE_USD_PREVIEW })
        openWhoCanPay()

        expect(screen.getByText(messages.depositAccounts.claim.statePending)).toBeInTheDocument()
    })

    it('says nothing about a state rule on a corridor whose terms are resolved', () => {
        claim({ terms: CLAIMABLE_EUR })
        openWhoCanPay()

        expect(screen.getByText(ruleText('ownOrBusinessAny'))).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.claim.statePending)).not.toBeInTheDocument()
    })

    /** an API that predates the preview: no who-can-pay section, and no promise of rules to come (TASK-25708 B4) */
    it('shows no who-can-pay section when none were previewed', () => {
        claim()

        expect(screen.queryByText(messages.depositAccounts.claim.whoCanPay)).not.toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.claim.statePending)).not.toBeInTheDocument()
        expect(screen.getByText(messages.depositAccounts.claim.conditionNoReference)).toBeInTheDocument()
    })
})

/**
 * What the corridor costs, before the account is opened.
 *
 * One sentence for every corridor: Peanut charges nothing, and money that is
 * not already dollars arrives converted. The rate itself moves, so the line
 * links to the page that shows it rather than quoting a number.
 */
describe('the fee line on the claim screen', () => {
    it('says only "no fee" on a dollar account, which converts nothing', () => {
        claim({ rail: DEPOSIT_RAILS.ACH_US })

        expect(screen.getByText(messages.depositAccounts.fees.noFee)).toBeInTheDocument()
        expect(screen.queryByTestId('deposit-fee-rates')).not.toBeInTheDocument()
    })

    it('names the conversion and links to the euro rate', () => {
        claim({ rail: DEPOSIT_RAILS.SEPA_EU })

        expect(screen.getByText(messages.depositAccounts.fees.converted)).toBeInTheDocument()
        expect(screen.getByTestId('deposit-fee-rates')).toHaveAttribute(
            'href',
            '/profile/exchange-rate?from=EUR&to=USD'
        )
    })

    it('links each corridor to its own currency', () => {
        claim({ rail: DEPOSIT_RAILS.SPEI_MX })

        expect(screen.getByTestId('deposit-fee-rates')).toHaveAttribute(
            'href',
            '/profile/exchange-rate?from=MXN&to=USD'
        )
    })
})

/**
 * Colombian details can carry a reference, and none is known before the account
 * is open: the step promises neither "no reference" nor that there is one.
 */
describe('the reference condition on the claim screen', () => {
    it('promises no reference where the account needs none', () => {
        claim({ rail: DEPOSIT_RAILS.SEPA_EU })

        expect(screen.getByText(messages.depositAccounts.claim.conditionNoReference)).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.claim.conditionReference)).not.toBeInTheDocument()
    })

    it('says a reference shown with the details is needed on the Colombian corridor', () => {
        claim({ rail: DEPOSIT_RAILS.BANK_TRANSFER_CO })

        expect(screen.getByText(messages.depositAccounts.claim.conditionReference)).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.claim.conditionNoReference)).not.toBeInTheDocument()
    })
})

/** TASK-23054: each corridor states its own timing as one short benefit row */
describe('the timing row on the claim screen', () => {
    it.each([
        ['BANK_TRANSFER_CO', DEPOSIT_RAILS.BANK_TRANSFER_CO],
        ['SEPA_EU', DEPOSIT_RAILS.SEPA_EU],
        ['ACH_US', DEPOSIT_RAILS.ACH_US],
    ] as const)('shows the short %s timing, not the full sentence', (corridor, rail) => {
        claim({ rail })

        expect(screen.getByText(messages.depositAccounts.corridors[corridor].arrivalShort)).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.corridors[corridor].arrivalDetail)).not.toBeInTheDocument()
    })

    it('titles the step by what the account does', () => {
        claim({ rail: DEPOSIT_RAILS.BANK_TRANSFER_CO })

        expect(screen.getByText('Get paid in COP')).toBeInTheDocument()
    })
})

/** The tap that opens the account agrees to its terms, so the step links them under the button. */
describe('the account provider on the claim screen (TASK-23295)', () => {
    it('heads the benefits list with Account provider · Bridge and its (?)', () => {
        claim()

        const label = screen.getByText('Account provider')
        expect(screen.getByText('Bridge')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'About Bridge' })).toBeInTheDocument()
        const firstBenefit = screen.getByText(messages.depositAccounts.claim.benefitBalance)
        expect(label.compareDocumentPosition(firstBenefit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it("links the provider's terms under the button, named by their title", () => {
        claim()

        // no verified residence here, so the brand-wide terms page
        const link = screen.getByRole('link', { name: 'Bridge terms' })
        expect(link).toHaveAttribute('href', 'https://www.bridge.xyz/legal')
        expect(link.closest('p')).toHaveTextContent('By opening, you agree to the Bridge terms.')
        const cta = screen.getByRole('button', { name: /Open EUR account/i })
        expect(cta.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows no terms line when the account cannot be opened', () => {
        claim({ error: 'deposit accounts are not enabled', isUnavailable: true })

        expect(screen.queryByRole('link', { name: 'Bridge terms' })).not.toBeInTheDocument()
    })
})

// TASK-24913: the subheading told EUR holders to share their details with
// clients, but another individual cannot pay a EUR account (own account and businesses only)
describe('the subheading names the payers the account takes', () => {
    it('names businesses, not clients, where another individual cannot pay', () => {
        // as the API sends EUR today (bridge-adapter, EUR_INDIVIDUAL_VOLUME_AGREED = false)
        const eur: ClaimableCorridor = {
            ...CLAIMABLE_EUR,
            matching: { sender: 'business-only' },
            rules: {
                ownAccount: { allowed: true },
                thirdPartyBusiness: 'unlimited',
                thirdPartyIndividual: { policy: 'unavailable' },
                min: { amount: '1', currency: 'EUR' },
            },
        }
        claim({ terms: eur })
        expect(screen.getByText(messages.depositAccounts.claim.subheadingBusinessPayers)).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.claim.subheading)).not.toBeInTheDocument()
    })

    // Chip on ui#4230: a Texas resident's USD preview takes only the holder's own transfers
    it("names only the holder's own accounts where nobody else can pay", () => {
        const texasUsd: ClaimableCorridor = {
            ...CLAIMABLE_USD_PREVIEW,
            matching: { sender: 'own-name-only' },
            rules: {
                ownAccount: { allowed: true },
                thirdPartyBusiness: 'unavailable',
                thirdPartyIndividual: { policy: 'unavailable' },
                reason: 'state-restricted',
            },
        }
        claim({ rail: DEPOSIT_RAILS.ACH_US, terms: texasUsd })
        expect(screen.getByText(messages.depositAccounts.claim.subheadingOwnAccounts)).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.claim.subheadingBusinessPayers)).not.toBeInTheDocument()
    })

    it('keeps clients where another person can pay', () => {
        claim({ rail: DEPOSIT_RAILS.ACH_US, terms: CLAIMABLE_USD_PREVIEW })
        expect(screen.getByText(messages.depositAccounts.claim.subheading)).toBeInTheDocument()
    })
})
