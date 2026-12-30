import { StrictMode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import posthog from 'posthog-js'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import messages from '@/i18n/app/messages/en.json'
import { copyTextToClipboard } from '@/utils/clipboard.utils'
import { shootDoubleStarConfetti } from '@/utils/confetti'
import { DEPOSIT_RAIL_POLICY } from '../__fixtures__/railPolicy'
import { AccountOpenedScreen } from '../components/AccountOpenedScreen'
import type { DepositAccountView } from '../types'

jest.mock('@/utils/confetti', () => ({ shootDoubleStarConfetti: jest.fn() }))
jest.mock('@/utils/clipboard.utils', () => ({ copyTextToClipboard: jest.fn() }))
// each account's owner lives in the account's own country unless a test says otherwise
let mockResidenceIso2s: string[]
jest.mock('../useResidenceIso2s', () => ({ useResidenceIso2s: () => mockResidenceIso2s }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const opened = messages.depositAccounts.opened
const eur = {
    id: 'acct-eur',
    railId: 'bridge.sepa_eu',
    country: 'EU',
    currency: 'EUR',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: 'business-only' },
    rules: DEPOSIT_RAIL_POLICY.SEPA_EU.rules!,
    instructions: { accountHolderName: 'Demo User', iban: 'DE89 3704 0044 0532 0130 00', paymentRails: ['sepa'] },
} satisfies DepositAccountView

const usd = {
    ...eur,
    railId: 'bridge.ach_us',
    country: 'US',
    currency: 'USD',
    matching: { nameOnAccount: 'user', sender: 'own-name-only' },
    rules: DEPOSIT_RAIL_POLICY.ACH_US.rules,
    instructions: {
        accountHolderName: 'Demo User',
        accountNumber: '000123',
        routingNumber: '000123456',
        paymentRails: ['ach_push'],
    },
} satisfies DepositAccountView

function show(account: DepositAccountView) {
    const onContinue = jest.fn()
    render(
        <StrictMode>
            <NextIntlClientProvider locale="en" messages={messages}>
                <ToastProvider>
                    <AccountOpenedScreen account={account} onContinue={onContinue} />
                </ToastProvider>
            </NextIntlClientProvider>
        </StrictMode>
    )
    return onContinue
}

beforeEach(() => {
    jest.clearAllMocks()
    mockResidenceIso2s = ['US', 'GB', 'MX', 'CO']
})

it('celebrates once, hides back and keeps the full account details accessible', () => {
    const onContinue = show(eur)
    expect(shootDoubleStarConfetti).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: /EUR/ })).toBeInTheDocument()
    expect(screen.queryByTestId('nav-back')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: opened.cta }))
    expect(onContinue).toHaveBeenCalledTimes(1)
    expect(copyTextToClipboard).not.toHaveBeenCalled()
})

it('copies just the IBAN on request, confirms in place and keeps bank details out of analytics', async () => {
    jest.mocked(copyTextToClipboard).mockResolvedValueOnce(true)
    const onContinue = show(eur)
    expect(screen.getByRole('heading', { name: 'Try a €20 transfer' })).toBeInTheDocument()
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent(opened.iban)
    expect(screen.getByText(messages.depositAccounts.corridors.SEPA_EU.arrivalShort)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: opened.copyIban }))
    expect(copyTextToClipboard).toHaveBeenCalledWith('DE89370400440532013000')
    expect(await screen.findByRole('button', { name: messages.global.copyField.copied })).toBeInTheDocument()
    expect(screen.getByText(opened.ibanCopied)).toBeInTheDocument()
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent(/€20 by SEPA/)
    expect(onContinue).not.toHaveBeenCalled()
    expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_IBAN_COPIED, {
        corridor: 'SEPA_EU',
    })
})

it('leaves the details available if clipboard access fails and records no copy', async () => {
    jest.mocked(copyTextToClipboard).mockResolvedValueOnce(false)
    const onContinue = show(eur)
    fireEvent.click(screen.getByRole('button', { name: opened.copyIban }))
    expect(await screen.findByText(messages.global.copyToClipboard.copyFailed)).toBeInTheDocument()
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent(opened.iban)
    expect(posthog.capture).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: opened.cta }))
    expect(onContinue).toHaveBeenCalledTimes(1)
})

it('suggests an ACH transfer from the holder’s bank and leads to both numbers together', () => {
    const onContinue = show({
        ...usd,
        instructions: { ...usd.instructions, paymentRails: ['wire', 'fednow', 'ach_push'] },
    })
    expect(screen.getByText(opened.numbers)).toBeInTheDocument()
    expect(screen.getByText(/\$20 by ACH/)).toBeInTheDocument()
    expect(screen.getByText(messages.depositAccounts.corridors.ACH_US.arrivalShort)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: opened.copyIban })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: opened.cta }))
    expect(onContinue).toHaveBeenCalledTimes(1)
})

it('shows no arrival line for an ACH account that takes no wire, since the line names wire', () => {
    show(usd)
    expect(screen.getByText(/\$20 by ACH/)).toBeInTheDocument()
    expect(screen.queryByText(messages.depositAccounts.corridors.ACH_US.arrivalShort)).toBeNull()
})

it('shows the current deposit fee alongside the example when the account charges one', () => {
    show({ ...eur, rules: { ...eur.rules, feePercent: '0.3' } })
    expect(screen.getByText(/€20 by SEPA/)).toBeInTheDocument()
    expect(screen.getByText(/Peanut fee: 0.3%/)).toBeInTheDocument()
})

it.each<[string, DepositAccountView]>([
    ['a required reference', { ...eur, instructions: { ...eur.instructions, depositMessage: 'required' } }],
    ['no usable IBAN', { ...eur, instructions: { ...eur.instructions, iban: ' ' } }],
    ['unknown terms', { ...eur, rules: undefined }],
    ['own payments disabled', { ...eur, rules: { ...eur.rules, ownAccount: { allowed: false } } }],
    ['an account held by the provider', { ...eur, matching: { ...eur.matching, nameOnAccount: 'provider' } }],
    ['a higher minimum', { ...eur, rules: { ...eur.rules, min: { amount: '21', currency: 'EUR' } } }],
    ['a monthly limit', { ...eur, rules: { ...eur.rules, monthlyLimit: { amount: '50', currency: 'EUR' } } }],
    ['an invalid fee', { ...eur, rules: { ...eur.rules, feePercent: 'unknown' } }],
    ['unrecognized USD method', { ...usd, instructions: { ...usd.instructions, paymentRails: ['unknown'] } }],
    ['fee on USD', { ...usd, rules: { ...usd.rules!, feePercent: '0.5' } }],
    ['unknown holder', { ...eur, matching: { ...eur.matching, nameOnAccount: 'unknown' } }],
    ['currency mismatch', { ...eur, currency: 'GBP' }],
    ['no routing number', { ...usd, instructions: { ...usd.instructions, routingNumber: undefined } }],
    ['another rail', { ...eur, railId: 'bridge.faster_payments_gb', currency: 'GBP' }],
])('directs the user to the instructions without a shortcut for %s', (_, account) => {
    show(account)
    expect(screen.getByText(opened.body)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: opened.copyIban })).toBeNull()
    expect(screen.getByRole('button', { name: opened.cta })).toBeInTheDocument()
})

it.each([
    ['wire', opened.wireDetails, opened.wire],
    ['fednow', opened.numbers, opened.instant],
])('guides a %s-only account without suggesting ACH or a test amount', (method, first, second) => {
    show({ ...usd, instructions: { ...usd.instructions, paymentRails: [method] } })
    expect(screen.getByText(first)).toBeInTheDocument()
    expect(screen.getByText(second)).toBeInTheDocument()
    expect(screen.queryByText(/ACH|\$20/)).toBeNull()
})

const cop = {
    ...eur,
    currency: 'COP',
    railId: 'bridge.bank_transfer_co',
    rules: DEPOSIT_RAIL_POLICY.BANK_TRANSFER_CO.rules,
    instructions: { accountHolderName: 'Demo User', breBKey: '@demo', paymentRails: ['bre_b'] },
} satisfies DepositAccountView

it.each<[string, DepositAccountView, string, string]>([
    ['Bre-B key', cop, opened.copDetails, opened.cop],
    [
        'Bre-B with reference',
        { ...cop, instructions: { ...cop.instructions, depositMessage: 'DEMO' } },
        opened.copReferenceDetails,
        opened.copReference,
    ],
    [
        'SPEI',
        {
            ...eur,
            currency: 'MXN',
            railId: 'bridge.spei_mx',
            rules: DEPOSIT_RAIL_POLICY.SPEI_MX.rules,
            instructions: { accountHolderName: 'Demo User', clabe: '000000000000000000', paymentRails: ['spei'] },
        },
        opened.mxnDetails,
        opened.mxn,
    ],
    [
        'partner-held GBP',
        {
            ...eur,
            currency: 'GBP',
            railId: 'bridge.faster_payments_gb',
            matching: { ...eur.matching, nameOnAccount: 'provider' },
            rules: DEPOSIT_RAIL_POLICY.FASTER_PAYMENTS_GB.rules,
            instructions: {
                accountHolderName: 'Demo Partner',
                sortCode: '00-00-00',
                accountNumber: '00000001',
                paymentRails: ['faster_payments'],
            },
        },
        opened.gbpDetails,
        opened.gbp,
    ],
])('guides %s through full details without a shortcut or suggested amount', (_, account, first, second) => {
    const onContinue = show(account)
    expect(screen.getByText(first)).toBeInTheDocument()
    expect(screen.getByText(second)).toBeInTheDocument()
    expect(screen.queryByText(/20|IBAN/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: opened.cta }))
    expect(onContinue).toHaveBeenCalledTimes(1)
    expect(copyTextToClipboard).not.toHaveBeenCalled()
})

// A freelancer in Germany opens these so that a client can pay: no bank there sends ACH, Faster Payments or SPEI
describe('an owner who lives outside the account’s country', () => {
    const gbp = {
        ...eur,
        currency: 'GBP',
        railId: 'bridge.faster_payments_gb',
        matching: { ...eur.matching, nameOnAccount: 'provider' },
        rules: DEPOSIT_RAIL_POLICY.FASTER_PAYMENTS_GB.rules,
        instructions: {
            accountHolderName: 'Demo Partner',
            sortCode: '00-00-00',
            accountNumber: '00000001',
            paymentRails: ['faster_payments'],
        },
    } satisfies DepositAccountView
    const mxn = {
        ...eur,
        currency: 'MXN',
        railId: 'bridge.spei_mx',
        rules: DEPOSIT_RAIL_POLICY.SPEI_MX.rules,
        instructions: { accountHolderName: 'Demo User', clabe: '000000000000000000', paymentRails: ['spei'] },
    } satisfies DepositAccountView

    it.each<[string, string[], DepositAccountView, string]>([
        ['USD', ['DE'], usd, messages.depositAccounts.claim.subheading],
        [
            'USD by wire',
            ['DE'],
            { ...usd, instructions: { ...usd.instructions, paymentRails: ['wire'] } },
            messages.depositAccounts.claim.subheading,
        ],
        ['USD, no residence known', [], usd, messages.depositAccounts.claim.subheading],
        ['GBP', ['DE'], gbp, messages.depositAccounts.claim.subheadingBusinessPayers],
        ['MXN', ['DE'], mxn, messages.depositAccounts.claim.subheading],
        ['COP', ['DE'], cop, messages.depositAccounts.claim.subheadingBusinessPayers],
    ])('%s: leads with sharing the details, and asks for no transfer', (_, residence, account, line) => {
        mockResidenceIso2s = residence
        const onContinue = show(account)
        expect(screen.getByText(line)).toBeInTheDocument()
        expect(screen.queryByRole('listitem')).toBeNull()
        expect(screen.queryByText(/\$20|ACH|SPEI|Faster Payments|Bre-B/)).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: opened.cta }))
        expect(onContinue).toHaveBeenCalledTimes(1)
    })

    it('EUR keeps its SEPA example: the euro area is many countries', () => {
        mockResidenceIso2s = ['DE']
        show(eur)
        expect(screen.getByText(/€20 by SEPA/)).toBeInTheDocument()
    })
})

it.each([
    ['same-details', /^EUR account \*{4}\s3000 reopened$/, 'Your bank details are the same.'],
    ['new-details', 'EUR account ready', 'Your bank details are new. Send them to anyone who pays you.'],
] as const)('says first whether a reopened account kept its bank details: %s', (reopened, heading, line) => {
    show({ ...eur, reopened })
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    expect(screen.getByText(line)).toBeInTheDocument()
    expect(screen.queryByText(opened.iban)).toBeNull()
})

it('names no number on a reopened account that has none', () => {
    show({ ...eur, reopened: 'same-details', instructions: { ...eur.instructions, iban: undefined } })
    expect(screen.getByRole('heading', { name: 'EUR account reopened' })).toBeInTheDocument()
})
