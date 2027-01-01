import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import messages from '@/i18n/app/messages/en.json'
import { NextIntlClientProvider } from 'next-intl'
import { DepositAccountDetailsScreen } from '../components/DepositAccountDetailsScreen'
import { DEPOSIT_RAIL_POLICY } from '../__fixtures__/railPolicy'
import { DEPOSIT_RAILS } from '../rails'
import type { DepositAccountView, DepositRail } from '../types'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
const mockCopy = jest.fn(async (_text: string) => true)
jest.mock('@/utils/clipboard.utils', () => ({ copyTextToClipboard: (text: string) => mockCopy(text) }))

const provisioning: DepositAccountView = {
    id: 'acct-usd',
    railId: 'bridge.ach_us',
    country: 'US',
    currency: 'USD',
    status: 'provisioning',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: 'anyone' },
}

const details = (
    account: DepositAccountView,
    onRetry = () => {},
    canShare = false,
    onContactSupport = () => {},
    rail: DepositRail = DEPOSIT_RAILS.ACH_US
) =>
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <ToastProvider>
                <DepositAccountDetailsScreen
                    rail={rail}
                    account={account}
                    userName="Ana Pérez"
                    canShare={canShare}
                    onBack={() => {}}
                    onRetry={onRetry}
                    onContactSupport={onContactSupport}
                />
            </ToastProvider>
        </NextIntlClientProvider>
    )

const openTerms = () => fireEvent.click(screen.getByRole('button', { name: /^Limits and fees/ }))

/**
 * The provider never answered inside the wait the app gives it. The backend
 * still says `provisioning` and never says otherwise, so the screen has to
 * read the client's own flag — and it is the one state with a retry on it.
 * Nothing else can show this screen, which is why it has a test rather than a
 * fixture: no mocked response reaches it.
 */
describe('the details screen when the provisioning wait runs out', () => {
    it('keeps the skeleton while the account is still within its budget', () => {
        details(provisioning)
        expect(screen.getByTestId('deposit-details-skeleton')).toBeInTheDocument()
    })

    // The pulse is decorative: it stops when the user asks for reduced motion
    // (sep-23 review, A34).
    it('stops every skeleton pulse under reduced motion', () => {
        details(provisioning)
        const pulses = screen.getByTestId('deposit-details-skeleton').querySelectorAll('.animate-pulse')
        expect(pulses.length).toBeGreaterThan(0)
        pulses.forEach((el) => expect(el).toHaveClass('motion-reduce:animate-none'))
    })

    it('offers a retry once the wait has timed out', () => {
        const onRetry = jest.fn()
        details({ ...provisioning, timedOut: true }, onRetry)

        expect(screen.queryByTestId('deposit-details-skeleton')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.details.timedOutRetry }))
        expect(onRetry).toHaveBeenCalled()
    })
})

/**
 * The footer used to ask only whether the rail's sender policy allows sharing,
 * while the resolver also wanted live details and an open corridor. A retiring
 * account therefore offered a Share button that bounced straight back here,
 * with nothing said to the user.
 */
describe('the details screen share footer', () => {
    const active: DepositAccountView = {
        ...provisioning,
        status: 'active',
        instructions: { accountHolderName: 'Ana Pérez', accountNumber: '9600', paymentRails: ['ach_push'] },
    }

    it('offers Share when the resolver would serve it', () => {
        details(active, () => {}, true)
        expect(screen.getByRole('button', { name: messages.depositAccounts.details.shareCta })).toBeInTheDocument()
    })

    it('offers no Share button when the resolver would send it back', () => {
        details({ ...active, status: 'retiring' }, () => {}, false)
        expect(
            screen.queryByRole('button', { name: messages.depositAccounts.details.shareCta })
        ).not.toBeInTheDocument()
    })
})

/**
 * Revoked details have no self-service fix. Claiming again returns the same
 * dead account — the provider's create call is idempotent per customer and
 * currency — so the screen hands the user to a person rather than to a button
 * that loops back to the same failure.
 */
describe('the details screen for revoked details', () => {
    const revoked: DepositAccountView = { ...provisioning, status: 'revoked' }

    it('offers support, which is the only way out', () => {
        const onContactSupport = jest.fn()
        details(revoked, () => {}, false, onContactSupport)

        fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.details.revokedCta }))
        expect(onContactSupport).toHaveBeenCalled()
    })

    it('still says what the dead details do to money sent to them', () => {
        details(revoked)

        expect(screen.getByText(messages.depositAccounts.details.revokedBody)).toBeInTheDocument()
    })
})

/**
 * The Colombian account is credited by key AND reference. The API returns the
 * reference as `depositMessage`; it was never rendered, copied or shared, so a
 * payer following the screen sent money that never arrived.
 */
describe('the details screen on an account with a reference', () => {
    const cop: DepositAccountView = {
        ...provisioning,
        id: 'acct-cop',
        railId: 'bridge.bank_transfer_co',
        country: 'CO',
        currency: 'COP',
        status: 'active',
        matching: { nameOnAccount: 'user', sender: 'business-only' },
        instructions: {
            accountHolderName: 'Ana Pérez',
            breBKey: '@DEMO123',
            depositMessage: 'PEANUT-7F3A',
            paymentRails: ['bre_b'],
        },
    }

    it('renders the reference as a row of its own and says it is required', () => {
        details(
            cop,
            () => {},
            true,
            () => {},
            DEPOSIT_RAILS.BANK_TRANSFER_CO
        )

        expect(screen.getByText(messages.depositAccounts.rows.reference)).toBeInTheDocument()
        expect(screen.getByText('PEANUT-7F3A')).toBeInTheDocument()
        expect(screen.getByText(messages.depositAccounts.details.referenceRequired)).toBeInTheDocument()
    })

    it('says nothing about a reference on an account without one', () => {
        details({ ...provisioning, status: 'active', instructions: { accountHolderName: 'Ana', paymentRails: [] } })

        expect(screen.queryByText(messages.depositAccounts.rows.reference)).not.toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.details.referenceRequired)).not.toBeInTheDocument()
    })
})

/**
 * The founders review (2026-09-23) called this the heaviest screen in the app.
 * Closed, it carries what a bank's own account-details screen carries: a
 * title, one card of numbers, and the actions that hand them over. Who can
 * pay, fees and timing sit behind one toggle.
 */
describe('the details screen, collapsed and open', () => {
    const eur: DepositAccountView = {
        ...provisioning,
        id: 'acct-eur',
        railId: 'bridge.sepa_eu',
        currency: 'EUR',
        status: 'active',
        rules: DEPOSIT_RAIL_POLICY.SEPA_EU.rules,
        instructions: {
            accountHolderName: 'Ana Pérez',
            iban: 'DE89 3704 0044 0532 0130 00',
            bic: 'MTBEBEBB',
            paymentRails: ['sepa'],
        },
    }
    const secondary = [
        messages.depositAccounts.rules.youAndBusinesses.value,
        '€1',
        messages.depositAccounts.fees.converted,
        messages.depositAccounts.corridors.SEPA_EU.arrivalRow,
    ]
    const renderEur = () =>
        details(
            eur,
            () => {},
            true,
            () => {},
            DEPOSIT_RAILS.SEPA_EU
        )

    it('ends the details card with Account provider · Bridge and its (?)', () => {
        renderEur()
        expect(screen.getByText('Account provider')).toBeInTheDocument()
        expect(screen.getByText('Bridge')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'About Bridge' })).toBeInTheDocument()
        // after the bank fields, inside the same card
        const iban = screen.getByText('DE89 3704 0044 0532 0130 00')
        expect(iban.compareDocumentPosition(screen.getByText('Bridge')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows only the title, the card, the toggle and the actions while closed', () => {
        renderEur()

        expect(screen.getByText('DE89 3704 0044 0532 0130 00')).toBeInTheDocument()
        expect(screen.getByText(messages.depositAccounts.rows.iban)).toBeInTheDocument()
        // the closed row says that a friend cannot pay in, and the least that arrives, right above Share (TASK-25982)
        const limits = screen.getByRole('button', { name: /^Limits and fees/ })
        expect(limits).toHaveTextContent('Only you and businesses, from €1')
        expect(limits).toHaveAttribute('aria-expanded', 'false')
        expect(screen.getByRole('button', { name: messages.depositAccounts.details.shareCta })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: messages.depositAccounts.share.copyCta })).toBeInTheDocument()
        for (const line of secondary) expect(screen.queryByText(line)).not.toBeInTheDocument()
        // "Bank details" is the screen title only; no section header repeats it over the card
        expect(messages.depositAccounts.title).toBe(messages.depositAccounts.details.sectionTitle)
        expect(screen.getAllByText(messages.depositAccounts.details.sectionTitle)).toHaveLength(1)
        // the heading already names the rail
        expect(screen.queryByText(messages.depositAccounts.rows.accepts)).not.toBeInTheDocument()
    })

    // The shared copy control confirms on itself; a copy that worked is not a
    // toast (sep-23 review, A35).
    it('confirms "Copy all" on the button itself, with no toast', async () => {
        renderEur()

        fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.share.copyCta }))

        await waitFor(() =>
            expect(screen.getByRole('button', { name: messages.global.copyField.copied })).toBeInTheDocument()
        )
        expect(mockCopy).toHaveBeenCalledWith(expect.stringContaining('DE89 3704 0044 0532 0130 00'))
        expect(screen.queryByText('Details copied')).not.toBeInTheDocument()
    })

    /*
     * QA 2026-09-24: each rule is one row, stated once. Nothing stands loose
     * between the card and the toggle (Hugo, 2026-12-30).
     */
    it('states partner-held, business-only and minimum rules once, inside the toggle', () => {
        details(
            {
                ...eur,
                railId: 'bridge.faster_payments_gb',
                currency: 'GBP',
                matching: { nameOnAccount: 'provider', sender: 'business-only' },
                rules: DEPOSIT_RAIL_POLICY.FASTER_PAYMENTS_GB.rules,
                instructions: {
                    accountHolderName: 'Pooled Ltd',
                    sortCode: '040000',
                    accountNumber: '12345678',
                    paymentRails: ['faster_payments'],
                },
            },
            () => {},
            true,
            () => {},
            DEPOSIT_RAILS.FASTER_PAYMENTS_GB
        )

        const { providerHeld, youAndBusinesses, minimum } = messages.depositAccounts.rules
        for (const { label } of [providerHeld, youAndBusinesses, minimum])
            expect(screen.queryByText(label)).not.toBeInTheDocument()
        openTerms()
        for (const { label } of [providerHeld, youAndBusinesses, minimum])
            expect(screen.getAllByText(label)).toHaveLength(1)
        expect(screen.getByText(youAndBusinesses.value)).toBeInTheDocument()
        expect(screen.getByText('£2')).toBeInTheDocument()
    })

    it('reveals who can pay, the fee and the timing when the toggle opens', () => {
        renderEur()
        openTerms()

        for (const line of secondary) expect(screen.getByText(line)).toBeInTheDocument()
        expect(screen.getByTestId('deposit-fee-rates')).toBeInTheDocument()
        expect(screen.getByTestId('deposit-fee-rates')).toHaveAttribute(
            'href',
            '/profile/exchange-rate?from=EUR&to=USD'
        )
    })

    // The capped line, as the API words EUR once Bridge enables individuals
    // (bridge-adapter mirrors the US rail): a round amount without cents, and
    // no closing period (QA 2026-09-24)
    it('writes a cap as a round amount without cents', () => {
        details(
            {
                ...eur,
                rules: {
                    ...eur.rules!,
                    thirdPartyIndividual: {
                        policy: 'capped',
                        capBelow: { amount: '4000', currency: 'EUR' },
                        familySameSurnameExempt: true,
                    },
                },
            },
            () => {},
            true,
            () => {},
            DEPOSIT_RAILS.SEPA_EU
        )
        openTerms()

        expect(screen.getByText('Under €4,000 per transfer')).toBeInTheDocument()
        expect(screen.getByText(messages.depositAccounts.rules.individualCapFamily.label)).toBeInTheDocument()
    })

    it.each([
        ['SEPA_EU', 'Only you and businesses, from €1', 'Only you and businesses can pay in'],
        ['FASTER_PAYMENTS_GB', 'Only you and businesses, from £2', 'Only you and businesses can pay in'],
        ['SPEI_MX', 'Minimum: MX$50', ''],
        ['ACH_US', '', ''],
    ] as const)('%s: the closed row says "%s", and without a minimum "%s"', (corridor, withMinimum, without) => {
        const { sender, rules } = DEPOSIT_RAIL_POLICY[corridor]
        const rail = DEPOSIT_RAILS[corridor]
        const shown = (shownRules: typeof rules) => {
            const matching = { nameOnAccount: 'user', sender } as const
            const account = { ...eur, currency: rail.currency, matching, rules: shownRules }
            const { unmount } = details(account, undefined, true, undefined, rail)
            const text = screen.getByRole('button', { name: /^Limits and fees/ }).textContent
            unmount()
            return text
        }
        expect(shown(rules)).toBe(`Limits and fees${withMinimum}`)
        expect(shown({ ...rules!, min: undefined })).toBe(`Limits and fees${without}`)
    })

    it('says on the closed row that only the holder can pay in', () => {
        details(
            {
                ...eur,
                railId: 'manteca.pix_br',
                currency: 'BRL',
                matching: { nameOnAccount: 'user', sender: 'own-name-only' },
                rules: undefined,
            },
            () => {},
            false,
            () => {},
            DEPOSIT_RAILS.PIX_BR
        )

        expect(screen.getByText(messages.depositAccounts.payers.onlyYou)).toBeInTheDocument()
        openTerms()
        expect(screen.getAllByText(messages.depositAccounts.rules.ownName.value)).toHaveLength(1)
    })
})

/**
 * The card no longer carries an "Accepts" row, so the heading has to state the
 * rails of THIS account. A static "ACH or wire" over an ACH-only account would
 * send its holder asking a payer for a wire that never arrives.
 */
describe('the details heading names the rails the account takes', () => {
    const usd = (paymentRails: string[]): DepositAccountView => ({
        ...provisioning,
        status: 'active',
        instructions: { accountHolderName: 'Ana Pérez', accountNumber: '9600', routingNumber: '0210', paymentRails },
    })

    const { arrivalRow, arrivalRowFaster, arrivalRowWire, arrivalByRail } = messages.depositAccounts.corridors.ACH_US
    it.each([
        [['ach_push'], arrivalRow, [arrivalByRail.ach]],
        [['ach_push', 'wire'], arrivalRowFaster, [arrivalByRail.ach, arrivalByRail.wire]],
        // FedNow and RTP have no confirmed time, so no sentence
        [['ach_push', 'fednow', 'wire'], arrivalRowFaster, [arrivalByRail.ach, arrivalByRail.wire]],
        [['wire'], arrivalRowWire, [arrivalByRail.wire]],
        [['ach_push', 'some_new_rail'], arrivalRow, [arrivalByRail.ach]],
    ])('says when money arrives on the rails this account takes: %s', (paymentRails, value, sentences) => {
        const { arrives, achPushOnly } = messages.depositAccounts.details
        details(usd(paymentRails))
        openTerms()
        const row = screen.getByText(arrives).closest<HTMLElement>('.ds-data-row')!
        expect(row).toHaveTextContent(value)
        // the apps that cannot pay in are named behind the (i), not as small print
        expect(screen.queryByText(achPushOnly, { exact: false })).not.toBeInTheDocument()
        fireEvent.click(within(row).getByRole('button'))
        expect(screen.getByText([...sentences, achPushOnly].join(' '))).toBeInTheDocument()
    })

    it.each([[['fednow', 'rtp']], [['some_new_rail']], [[]]])(
        'shows no arrival time on rails without one: %s',
        (rails) => {
            details(usd(rails))
            openTerms()
            expect(screen.queryByText(messages.depositAccounts.details.arrives)).not.toBeInTheDocument()
        }
    )

    it.each(['SEPA_EU', 'FASTER_PAYMENTS_GB', 'SPEI_MX'] as const)('omits ACH guidance for %s', (corridor) => {
        const rail = DEPOSIT_RAILS[corridor]
        details({ ...usd([]), currency: rail.currency }, undefined, false, undefined, rail)
        expect(screen.getByText('9600')).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.details.achPushOnly)).not.toBeInTheDocument()
    })

    it('says ACH alone on an ACH-only dollar account, and no wire anywhere', () => {
        details(usd(['ach_push']), () => {}, true)

        expect(screen.getByText('USD · ACH')).toBeInTheDocument()
        expect(screen.queryByText(/wire/i)).not.toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.rows.accepts)).not.toBeInTheDocument()
    })

    it('names both rails when the account takes both', () => {
        details(usd(['ach_push', 'wire']), () => {}, true)

        expect(screen.getByText('USD · ACH or Wire')).toBeInTheDocument()
    })

    // TASK-25580: Bridge's `fednow` covers RTP too
    it('names RTP beside FedNow on an account that takes FedNow', () => {
        details(usd(['ach_push', 'fednow', 'wire']), () => {}, true)

        expect(screen.getByText('USD · ACH, FedNow, RTP, or Wire')).toBeInTheDocument()
    })

    it('falls back to the corridor name while the details are being set up', () => {
        details(provisioning)

        expect(screen.getByText(`USD · ${messages.depositAccounts.corridors.ACH_US.railName}`)).toBeInTheDocument()
    })
})

it('says that the bank details are new only when a reopening changed them', () => {
    const title = messages.depositAccounts.opened.newDetails
    const active: DepositAccountView = {
        ...provisioning,
        status: 'active',
        instructions: { accountHolderName: 'Ana Pérez', accountNumber: '900123', paymentRails: ['ach_push'] },
    }
    const { unmount } = details({ ...active, reopened: 'same-details' })
    expect(screen.queryByText(title)).toBeNull()
    unmount()
    details({ ...active, reopened: 'new-details' })
    expect(screen.getByText(title)).toBeInTheDocument()
})
