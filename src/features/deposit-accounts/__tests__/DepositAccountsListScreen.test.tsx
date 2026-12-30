/** the identity the profile reports; the hub reads a final rejection off it */
let mockIdentity: { status: IdentityVerificationStatus; reason?: { code: string; userMessage: string } } | undefined
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'legacy-user' },
            capabilities: withFeatureReport({ rails: [], nextActions: [] }, { identity: { status: 'verified' } }),
            identityVerification: mockIdentity,
        },
    }),
    useOptionalAuth: () => null,
}))
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/i18n/app/messages/en.json'
import esMessages from '@/i18n/app/messages/es-419.json'
import ptMessages from '@/i18n/app/messages/pt-BR.json'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { DepositAccountsFlow } from '../components/DepositAccountsFlow'
import { DepositAccountsListScreen } from '../components/DepositAccountsListScreen'
import { corridorRecord, DEPOSIT_RAIL_ORDER, emptyCorridorRecord, railIdFor } from '../rails'
import { holdsSlot } from '../resolveScreen'
import type {
    ClaimableCorridor,
    DepositAccount,
    DepositCorridor,
    UnavailableCorridor,
    ExtraAccountOffer,
    ExtraAccountPayment,
} from '../types'
import { capabilityStateForProfile, deriveGate, type GateState } from '@/utils/capability-gate'
import type { IUserProfile } from '@/interfaces/interfaces'
import type { BankRowsInput } from '@/utils/unlock-payments.utils'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { closeRefusedCorridors } from '../reportClosures'
import { accountEntry, entryChip, statusWord } from '@/features/kyc-features/report'
import type { BankRowKey } from '@/utils/unlock-payments.utils'
import type { IdentityVerificationStatus, RailCapability } from '@/types/capabilities'
import { withReturnTo } from '@/utils/return-to.utils'

/** the hub the top-ups return to — the origin every top-up push carries */
const HUB_RETURN = '/add-money?method=bank'
const LIST = messages.depositAccounts.list
const PAUSED = messages.verification.status.paused
const NOT_SET_UP = messages.verification.status.notSetUp

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/add-money',
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
}))

const mockOpenSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => undefined,
    useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }),
}))

// the country list is covered by its own tests; here it only has to hand a
// country back to the screen the way a tap does, and show the search it got
jest.mock('@/components/Common/CountryList', () => ({
    CountryList: (props: any) => (
        <div data-testid="country-list" data-search={props.searchTerm ?? 'own'}>
            <button
                data-testid="country-germany"
                data-supported={String(props.isCountrySupported({ type: 'country', iso2: 'DE', currency: 'EUR' }))}
                onClick={() => {
                    const country = { type: 'country', iso2: 'DE', currency: 'EUR', path: 'germany' }
                    const supported = props.isCountrySupported(country)
                    props.onCountrySelect?.(country, supported ? 'route' : 'waitlist')
                    if (supported) props.onCountryClick(country)
                }}
            >
                Germany
            </button>
        </div>
    ),
}))

const mockOpenCountry = jest.fn()
const mockIsCountrySupported = jest.fn(() => true)
jest.mock('../useDepositCountryRouting', () => ({
    useDepositCountryRouting: () => ({
        openCountry: mockOpenCountry,
        isCountrySupported: mockIsCountrySupported,
    }),
}))

let residenceIso2s: string[] = []
jest.mock('../useResidenceIso2s', () => ({ useResidenceIso2s: () => residenceIso2s }))

/** does ARS lead the Add list for this user (the picker's own rule, tested in useAddMoneyReadiness) */
let mockArsLeads = false
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({ useArsLeadsAddMoney: () => mockArsLeads }))

let depositAccountsEnabled = true
jest.mock('../useDepositAccountsEnabled', () => ({
    useDepositAccountsEnabled: () => depositAccountsEnabled,
}))

/** the bank rows Accounts and payments shows too, from the real builder */
const UNLOCK_ALL = { brl: 'unlock', ars: 'unlock', usd: 'unlock', mxn: 'unlock', sepa: 'unlock' } as const
let mockBankInput: BankRowsInput & { restrictions: { banking: boolean; card: boolean } }
jest.mock('@/hooks/useBankRows', () => ({
    useBankRows: () => {
        const specs = [
            ['brl', 'manteca', 'PIX_BR', 'BR', 'BRL'],
            ['ars', 'manteca', 'BANK_TRANSFER_AR', 'AR', 'ARS'],
            ['usd', 'bridge', 'ACH_US', 'US', 'USD'],
            ['mxn', 'bridge', 'SPEI_MX', 'MX', 'MXN'],
            ['sepa', 'bridge', 'SEPA_EU', 'EU', 'EUR'],
        ] as const
        const rails: RailCapability[] = specs
            .filter(([key]) => mockBankInput.bankChips[key] === 'active')
            .map(([, provider, method, country, currency]) => ({
                id: `${provider}.${method.toLowerCase()}`,
                provider,
                method,
                channel: 'bank',
                country,
                currency,
                status: 'enabled',
            }))
        const capabilities = withFeatureReport(
            { rails, nextActions: [] },
            {
                identity: mockIdentity ?? { status: 'verified' },
                residence: mockBankInput.residenceIso2,
                restrictions: {
                    banking: mockBankInput.restrictions.banking
                        ? { code: 'residence_bank_restricted', userMessage: '' }
                        : null,
                    card: mockBankInput.restrictions.card,
                },
                planReasons: mockBankInput.restrictions.banking ? { manteca: 'residence_bank_restricted' } : {},
            }
        )
        const entries = specs.map(
            ([key, provider, , , currency]) =>
                [key, accountEntry(capabilities.features!, provider === 'bridge' ? 'bank' : 'local', currency)] as const
        )
        const input: BankRowsInput = {
            ...mockBankInput,
            bankChips: Object.fromEntries(
                entries.map(([key, entry]) => [key, entryChip(entry)])
            ) as BankRowsInput['bankChips'],
            bankWords: Object.fromEntries(
                entries.map(([key, entry]) => [key, statusWord(entry)])
            ) as BankRowsInput['bankWords'],
            closedBecause: Object.fromEntries(
                entries.map(([key, entry]) => [
                    key,
                    entry.reason === 'local_residence_unsupported' ? 'residence' : 'restricted-country',
                ])
            ) as Partial<Record<BankRowKey, 'residence' | 'restricted-country'>>,
        }
        return { rows: jest.requireActual('@/utils/unlock-payments.utils').buildBankRows(input) }
    },
}))

// the drawer names card issuing from the same restrictions the rows read
jest.mock('@/hooks/useResidenceRestrictions', () => ({ useResidenceRestrictions: () => mockBankInput.restrictions }))

beforeEach(() => {
    jest.clearAllMocks()
    mockIdentity = undefined
    depositAccountsEnabled = true
    mockArsLeads = false
    residenceIso2s = []
    mockIsCountrySupported.mockReturnValue(true)
    mockBankInput = {
        bankChips: UNLOCK_ALL,
        bankWords: { brl: null, ars: null, usd: null, mxn: null, sepa: null },
        closedBecause: {},
        restrictions: { banking: false, card: false },
        residenceIso2: 'BR',
        isEuropeResidence: false,
    }
})

const READY: GateState = { kind: 'ready' }

/** one gate for every corridor, the way a user with every rail enabled looks */
const allGates = (gate: GateState = READY): Record<DepositCorridor, GateState> => corridorRecord(() => gate)

const NONE = emptyCorridorRecord<DepositAccount>()

/** a corridor the user already holds, active and receiving money */
const heldAccount = (corridor: DepositCorridor): DepositAccount => ({
    id: `acct-${corridor}`,
    railId: `bridge.${corridor.toLowerCase()}`,
    country: 'DE',
    currency: 'EUR',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: 'anyone' },
    instructions: { accountHolderName: 'Ana Pérez', iban: 'DE00', paymentRails: ['sepa'] },
})

const list = (
    isLoading: boolean,
    opts: {
        corridors?: DepositCorridor[]
        gates?: Record<DepositCorridor, GateState>
        isError?: boolean
        accounts?: Record<DepositCorridor, DepositAccount | undefined>
        claimable?: Partial<Record<DepositCorridor, ClaimableCorridor>>
        unavailable?: Partial<Record<DepositCorridor, UnavailableCorridor>>
        slotsHeld?: number
        accountLimit?: number
        offer?: ExtraAccountOffer
        payments?: ExtraAccountPayment[]
        presentation?: 'add-money' | 'bank-account'
        onBack?: () => void
        onOpen?: (corridor: DepositCorridor) => void
        onRetry?: () => void
        strictMode?: boolean
        /** the hub reads `?method=` to decide whether crypto is still a question */
        searchParams?: string
    } = {}
) =>
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <NuqsTestingAdapter searchParams={opts.searchParams ?? ''}>
                <DepositAccountsListScreen
                    presentation={opts.presentation}
                    corridors={opts.corridors ?? DEPOSIT_RAIL_ORDER}
                    accounts={opts.accounts ?? NONE}
                    claimable={{ ...emptyCorridorRecord<ClaimableCorridor>(), ...opts.claimable }}
                    unavailable={{ ...emptyCorridorRecord<UnavailableCorridor>(), ...opts.unavailable }}
                    slotsHeld={opts.slotsHeld ?? Object.values(opts.accounts ?? NONE).filter(holdsSlot).length}
                    accountLimit={opts.accountLimit}
                    offer={opts.offer}
                    payments={opts.payments}
                    gates={opts.gates ?? allGates()}
                    isLoading={isLoading}
                    isError={opts.isError ?? false}
                    onBack={opts.onBack ?? (() => {})}
                    onOpen={opts.onOpen ?? (() => {})}
                    onRetry={opts.onRetry ?? (() => {})}
                />
            </NuqsTestingAdapter>
        </NextIntlClientProvider>,
        { reactStrictMode: opts.strictMode }
    )

/** a corridor the backend withholds from this user, and why */
const withheld = (
    corridor: DepositCorridor,
    reason: UnavailableCorridor['reason'],
    cause?: UnavailableCorridor['cause']
): UnavailableCorridor => ({
    railId: `bridge.${corridor.toLowerCase()}`,
    method: corridor,
    country: 'CO',
    currency: 'COP',
    reason,
    ...(cause ? { cause } : {}),
})

/** a corridor the backend offers this user, with the block it carries, if any */
const offered = (corridor: DepositCorridor, blockedBy?: ClaimableCorridor['blockedBy']): ClaimableCorridor => ({
    railId: `bridge.${corridor.toLowerCase()}`,
    method: corridor,
    country: 'CO',
    currency: 'COP',
    matching: { sender: 'unknown' },
    ...(blockedBy ? { blockedBy } : {}),
})

const rowOf = (container: HTMLElement, corridor: DepositCorridor) =>
    container.querySelector(`[data-testid="deposit-account-${corridor}"]`) as HTMLElement | null
const inRow = (container: HTMLElement, corridor: DepositCorridor) => within(rowOf(container, corridor) as HTMLElement)
const bankRow = (key: string) => screen.getByTestId(`bank-row-${key}`)

/** the account rows of one section, in the order the screen renders them */
const corridorsIn = (testId: string) =>
    Array.from(screen.getByTestId(testId).querySelectorAll('[data-testid^="deposit-account-"]'), (row) =>
        row.getAttribute('data-testid')!.replace('deposit-account-', '')
    )

const countriesTrigger = () => screen.getByTestId('other-countries-toggle')
/** the one row the accounts still to open fold into once the user holds one */
const unfoldOpenAccounts = () => fireEvent.click(screen.getByTestId('open-accounts-toggle'))
const search = (term: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: term } })
const drawer = () => within(screen.getByTestId('closed-row-drawer'))

/*
 * QA 2026-09-24 (QA-03/04/15): "Accounts" lists only the accounts the
 * user holds; the others sit under "Open new account". Aleks read MXN
 * under "Your account numbers" as his own.
 */
describe('the virtual accounts, held and to open', () => {
    it('lists held accounts under their own heading and the rest under "Open new account"', () => {
        list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), SPEI_MX: heldAccount('SPEI_MX') } })

        expect(screen.getByRole('heading', { name: LIST.heldTitle })).toBeInTheDocument()
        expect(corridorsIn('virtual-accounts')).toEqual(['SEPA_EU', 'SPEI_MX'])
        unfoldOpenAccounts()
        expect(corridorsIn('open-virtual-accounts')).toEqual(['FASTER_PAYMENTS_GB', 'ACH_US', 'BANK_TRANSFER_CO'])
    })

    it('has no held section while the user holds nothing', () => {
        list(false)

        expect(screen.queryByTestId('virtual-accounts')).not.toBeInTheDocument()
        expect(screen.getByRole('heading', { name: LIST.openTitle })).toBeInTheDocument()
    })

    // QA-16/05/23: the currency alone; the rail is named behind the tap
    it('titles each row by its currency alone, with no subtitle', () => {
        const { container } = list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') } })
        unfoldOpenAccounts()

        expect(rowOf(container, 'SEPA_EU')).toHaveTextContent(/^EUR/)
        expect(rowOf(container, 'SEPA_EU')).not.toHaveTextContent('SEPA')
        expect(rowOf(container, 'ACH_US')).not.toHaveTextContent('ACH or wire')
        expect(bankRow('ars')).not.toHaveTextContent(/Mercado Pago|Bank transfer|One-off/)
        expect(bankRow('ars')).toHaveTextContent(/^ARS/)
    })

    // QA-22/47/11 and QA-24: one title, no pitch, no cap sentence
    it('carries no second heading, pitch or cap sentence, and keeps the counter', () => {
        list(false, {
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), ACH_US: heldAccount('ACH_US') },
            claimable: { SPEI_MX: offered('SPEI_MX', 'account-limit') },
        })

        expect(screen.queryByText('How would you like to add money?')).not.toBeInTheDocument()
        expect(screen.queryByText(/Share them once/)).not.toBeInTheDocument()
        expect(screen.queryByText(/Need another\? Contact support/)).not.toBeInTheDocument()
        expect(screen.getByTestId('account-counter')).toHaveTextContent('2 of 2 used')
    })

    // TASK-25133: one word per state, from the one mapping (`heldAccountWord`, `statusWord`)
    it('reads a held account by its status and an account to open by its currency', () => {
        const revoked = { ...heldAccount('ACH_US'), status: 'revoked' as const }
        const { container } = list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), ACH_US: revoked } })
        unfoldOpenAccounts()

        expect(inRow(container, 'SEPA_EU').getByText(messages.kyc.setup.available)).toBeInTheDocument()
        expect(inRow(container, 'ACH_US').getByText(messages.verification.status.closed)).toBeInTheDocument()
        // verified, nothing opened yet: the currency is not set up
        expect(inRow(container, 'SPEI_MX').getByText(messages.verification.status.notSetUp)).toBeInTheDocument()
    })

    it('opens a held account, revoked included, so support stays reachable', () => {
        const onOpen = jest.fn()
        const revoked = { ...heldAccount('ACH_US'), status: 'revoked' as const }
        const { container } = list(false, { accounts: { ...NONE, ACH_US: revoked }, onOpen })

        fireEvent.click(rowOf(container, 'ACH_US') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('ACH_US')
    })
})

/*
 * Hugo, 2026-09-25: under a held account, a list of "Not set up" rows read as
 * a checklist, and working through it runs into the account limit. Once the
 * user holds one, the rest fold into one row; with none held they stay listed.
 */
describe('the accounts still to open fold once one is held', () => {
    it('lists them open while the user holds none', () => {
        const { container } = list(false)

        expect(screen.queryByTestId('open-accounts-toggle')).not.toBeInTheDocument()
        expect(screen.getByRole('heading', { name: LIST.openTitle })).toBeInTheDocument()
        expect(rowOf(container, 'SEPA_EU')).toBeInTheDocument()
    })

    it('folds them into one closed row once the user holds one, and lists them on a tap', () => {
        const onOpen = jest.fn()
        const { container } = list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') }, onOpen })

        const toggle = screen.getByTestId('open-accounts-toggle')
        expect(toggle).toHaveTextContent(LIST.openTitle)
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
        // the held account stays in view; only the ones to open fold
        expect(rowOf(container, 'SEPA_EU')).toBeInTheDocument()
        expect(rowOf(container, 'ACH_US')).not.toBeInTheDocument()
        // the bank rows below do not fold with them
        expect(bankRow('ars')).toBeInTheDocument()

        unfoldOpenAccounts()
        expect(toggle).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(rowOf(container, 'ACH_US') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('ACH_US')
    })

    // Hugo, 2026-09-25: the fold is the last row of the held card, not a card of its own
    it('closes the held card with the fold, one outline and no doubled border', () => {
        const { container } = list(false, {
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), SPEI_MX: heldAccount('SPEI_MX') },
            accountLimit: 3,
        })

        const held = screen.getByTestId('virtual-accounts')
        const toggle = screen.getByTestId('open-accounts-toggle')
        expect(held).toContainElement(toggle)
        // the held rows and the fold item are siblings in one list
        const item = screen.getByTestId('open-accounts-item')
        expect(item).toContainElement(toggle)
        const heldList = rowOf(container, 'SEPA_EU')!.closest('.border')!.parentElement
        expect(item.parentElement).toBe(heldList)
        // the item is the card's foot: square top, no top border of its own
        expect(item).toHaveClass('rounded-b-sm', 'border-t-0')
        expect(heldList?.lastElementChild).toBe(item)

        unfoldOpenAccounts()
        // the rows inside sit under the line the content draws; none adds its own top border
        for (const corridor of corridorsIn('open-virtual-accounts')) {
            expect(rowOf(container, corridor as DepositCorridor)!.closest('.border')).toHaveClass('border-t-0')
        }
    })

    // nothing behind the fold can be opened at the limit; the counter says why
    // Hugo, 2026-09-25: the fold stays at the limit, and every row in it says why. On the Bank account
    // page only: Add money gives the one-time transfer behind a row the limit holds (below).
    it('keeps the fold at the account limit, and every row in it explains the limit', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            presentation: 'bank-account',
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), SPEI_MX: heldAccount('SPEI_MX') },
            accountLimit: 2,
            claimable: { ACH_US: offered('ACH_US', 'account-limit') },
            gates: corridorRecord<GateState>((corridor) =>
                corridor === 'ACH_US' ? READY : { kind: 'needs-enrollment' }
            ),
            onOpen,
        })

        unfoldOpenAccounts()
        // a row the backend offers takes the claim step's own limit screen
        fireEvent.click(rowOf(container, 'ACH_US') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('ACH_US')
        // a row with no rail explains the limit in place
        fireEvent.click(rowOf(container, 'FASTER_PAYMENTS_GB') as HTMLElement)
        expect(drawer().getByText('2 accounts already open')).toBeInTheDocument()
        expect(drawer().getByRole('button', { name: 'Contact support' })).toBeInTheDocument()
    })

    // TASK-25508: the limit drawer was a dead end; the accounts already held are how money comes in
    it('lists the held accounts in the limit drawer, and a tap opens that account', () => {
        jest.useFakeTimers()
        try {
            const onOpen = jest.fn()
            const { container } = list(false, {
                presentation: 'bank-account',
                accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), SPEI_MX: heldAccount('SPEI_MX') },
                accountLimit: 2,
                onOpen,
            })

            unfoldOpenAccounts()
            fireEvent.click(rowOf(container, 'FASTER_PAYMENTS_GB') as HTMLElement)
            expect(drawer().getByText(messages.depositAccounts.gate.limitBodyHeld)).toBeInTheDocument()
            expect(drawer().getByTestId('limit-held-SEPA_EU')).toHaveTextContent('EUR')
            expect(drawer().getByTestId('limit-held-SPEI_MX')).toHaveTextContent('MXN')
            // support stays, as the link under the accounts
            expect(drawer().getByRole('button', { name: 'Contact support' })).toBeInTheDocument()

            fireEvent.click(drawer().getByTestId('limit-held-SPEI_MX'))
            act(() => jest.runOnlyPendingTimers())
            expect(onOpen).toHaveBeenCalledWith('SPEI_MX')
        } finally {
            jest.useRealTimers()
        }
    })

    // chip, ui#3479: a support or verification block cleared alone would still not open a third account
    // chip on ui#4358: an account still provisioning, or revoked, has no details that take money
    it('lists only active accounts in the limit drawer, and keeps support first when none is active', () => {
        const { container } = list(false, {
            presentation: 'bank-account',
            accounts: {
                ...NONE,
                SEPA_EU: { ...heldAccount('SEPA_EU'), status: 'provisioning' },
                SPEI_MX: { ...heldAccount('SPEI_MX'), status: 'revoked' },
            },
            slotsHeld: 2,
            accountLimit: 2,
        })

        unfoldOpenAccounts()
        fireEvent.click(rowOf(container, 'FASTER_PAYMENTS_GB') as HTMLElement)
        expect(drawer().getByText('2 accounts already open')).toBeInTheDocument()
        expect(drawer().queryByTestId('limit-held-SEPA_EU')).not.toBeInTheDocument()
        expect(drawer().queryByTestId('limit-held-SPEI_MX')).not.toBeInTheDocument()
        expect(drawer().queryByText(messages.depositAccounts.gate.limitBodyHeld)).not.toBeInTheDocument()
        expect(drawer().getByRole('button', { name: 'Contact support' })).toBeInTheDocument()
    })

    it('puts the cap first at the limit, before a support or verification block', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            presentation: 'bank-account',
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), SPEI_MX: heldAccount('SPEI_MX') },
            accountLimit: 2,
            unavailable: {
                BANK_TRANSFER_CO: withheld('BANK_TRANSFER_CO', 'support-required'),
                FASTER_PAYMENTS_GB: withheld('FASTER_PAYMENTS_GB', 'identity-required'),
            },
            onOpen,
        })

        unfoldOpenAccounts()
        for (const corridor of ['BANK_TRANSFER_CO', 'FASTER_PAYMENTS_GB'] as const) {
            expect(inRow(container, corridor).queryByText('Contact support')).not.toBeInTheDocument()
        }
        fireEvent.click(rowOf(container, 'BANK_TRANSFER_CO') as HTMLElement)
        expect(onOpen).not.toHaveBeenCalled()
        expect(drawer().getByText('2 accounts already open')).toBeInTheDocument()
    })

    it('asks for a residence where none is set', () => {
        residenceIso2s = []
        const { container } = list(false, {
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') },
            unavailable: { SPEI_MX: withheld('SPEI_MX', 'not-offered') },
        })

        unfoldOpenAccounts()
        fireEvent.click(rowOf(container, 'SPEI_MX') as HTMLElement)
        expect(drawer().getByText('Residence not set')).toBeInTheDocument()
        expect(
            drawer().getByText('MXN accounts depend on where you live. Set a residence to check.')
        ).toBeInTheDocument()
        expect(drawer().getByRole('button', { name: 'Update residence' })).toBeInTheDocument()
    })

    // chip, ui#3479: the gate cannot speak for a corridor the backend gave no verdict on
    it('reads an unchecked row as Not available even where the gate offers verification', () => {
        const { container } = list(false, {
            corridors: ['SEPA_EU'],
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') },
            gates: corridorRecord<GateState>((c) => (c === 'SEPA_EU' ? READY : { kind: 'needs-identity' })),
        })

        unfoldOpenAccounts()
        expect(inRow(container, 'ACH_US').queryByText(messages.verification.status.notSetUp)).not.toBeInTheDocument()
    })

    // chip, ui#3479: no verdict from the backend is unknown, never "Not set up" and never residence
    it.each([
        ['a ready rail with no verdict', 'ACH_US', READY],
        [
            'a review corridor with no rail and no verdict',
            'BANK_TRANSFER_CO',
            { kind: 'needs-enrollment' } as GateState,
        ],
    ] as const)('shows %s as Not available, and the tap offers a retry', (_case, corridor, gate) => {
        const onRetry = jest.fn()
        const onOpen = jest.fn()
        const { container } = list(false, {
            corridors: ['SEPA_EU'],
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') },
            gates: corridorRecord<GateState>((c) => (c === corridor ? gate : READY)),
            onOpen,
            onRetry,
        })

        unfoldOpenAccounts()
        expect(inRow(container, corridor).queryByText(LIST.badgeSetUp)).not.toBeInTheDocument()
        fireEvent.click(rowOf(container, corridor) as HTMLElement)
        expect(onOpen).not.toHaveBeenCalled()
        const currency = corridor === 'ACH_US' ? 'USD' : 'COP'
        expect(drawer().getByText(`We could not check the ${currency} account`)).toBeInTheDocument()
        expect(drawer().queryByText(/residence/i)).not.toBeInTheDocument()
        jest.useFakeTimers()
        fireEvent.click(drawer().getByRole('button', { name: LIST.errorRetry }))
        act(() => jest.runAllTimers())
        jest.useRealTimers()
        expect(onRetry).toHaveBeenCalled()
    })

    it('folds under a revoked account too, which still sits in the held list', () => {
        const revoked = { ...heldAccount('ACH_US'), status: 'revoked' as const }
        list(false, { accounts: { ...NONE, ACH_US: revoked } })

        expect(screen.getByTestId('open-accounts-toggle')).toBeInTheDocument()
    })

    it('lists every match while a search runs, and folds back when it clears', () => {
        const { container } = list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') } })

        search('usd')
        expect(screen.queryByTestId('open-accounts-toggle')).not.toBeInTheDocument()
        expect(rowOf(container, 'ACH_US')).toBeInTheDocument()

        search('')
        expect(screen.getByTestId('open-accounts-toggle')).toBeInTheDocument()
        expect(rowOf(container, 'ACH_US')).not.toBeInTheDocument()
    })
})

const OFFER = { priceUsd: 10, months: 6, left: 4 }

describe('an account the user could open', () => {
    // hugo, 2026-09-25: an action the user can take now reads "Set up", in the info tone
    it('says Set up where a tap opens it', () => {
        const onOpen = jest.fn()
        const { container } = list(false, { claimable: { SEPA_EU: offered('SEPA_EU') }, onOpen })

        fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('SEPA_EU')
    })

    it.each([['needs-identity'], ['restart-identity']] as const)(
        'names verification and leads to it when the gate reads %s',
        (kind) => {
            const onOpen = jest.fn()
            const { container } = list(false, {
                corridors: ['SEPA_EU'],
                gates: allGates({ kind, userMessage: null } as GateState),
                onOpen,
            })

            fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
            expect(onOpen).toHaveBeenCalledWith('SEPA_EU')
        }
    )

    // a verified user whose provider asks for one more thing is never sent back to "Verify ID"
    it('names the provider ask, not the identity, when the gate reads fixable-rejection', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            corridors: ['SEPA_EU'],
            gates: allGates({ kind: 'fixable-rejection', userMessage: null }),
            onOpen,
        })

        fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('SEPA_EU')
    })

    it('keeps asking for the provider ask while the backend says the review waits on the user', () => {
        const { container } = list(false, {
            corridors: ['SEPA_EU'],
            gates: allGates({ kind: 'fixable-rejection', userMessage: null }),
            claimable: { SEPA_EU: offered('SEPA_EU', 'endorsement-required') },
        })

        expect(inRow(container, 'SEPA_EU').queryByText(LIST.badgeUnderReview)).not.toBeInTheDocument()
    })

    it('keeps an actionable gate ahead of the provider-review badge, as the tap destination does', () => {
        const { container } = list(false, {
            corridors: ['SEPA_EU'],
            gates: allGates({ kind: 'fixable-rejection', userMessage: null }),
            claimable: { SEPA_EU: offered('SEPA_EU', 'endorsement-pending') },
        })

        expect(inRow(container, 'SEPA_EU').queryByText(LIST.badgeUnderReview)).not.toBeInTheDocument()
    })

    /*
     * At the account limit the Bank account page's tap explains the limit and offers support (the gate
     * drawer behind `onOpen`). The row no longer reads "Available", which under "Open new account"
     * promised an account the user cannot open.
     */
    it('says the limit is reached on the Bank account page, and leads to the drawer that explains it', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            presentation: 'bank-account',
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), ACH_US: heldAccount('ACH_US') },
            claimable: { SPEI_MX: offered('SPEI_MX', 'account-limit') },
            onOpen,
        })
        unfoldOpenAccounts()

        expect(inRow(container, 'SPEI_MX').queryByText('Active')).not.toBeInTheDocument()
        fireEvent.click(rowOf(container, 'SPEI_MX') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('SPEI_MX')
    })

    it('opens the claim step for a swap, ahead of the one-time transfer the limit would give', () => {
        const onOpen = jest.fn()
        mockPush.mockClear()
        const { container } = list(false, {
            accounts: { ...NONE, ACH_US: heldAccount('ACH_US') },
            accountLimit: 1,
            claimable: {
                SPEI_MX: { ...offered('SPEI_MX', 'account-limit'), swapFrom: { id: 'usd', currency: 'USD' } },
            },
            onOpen,
        })
        unfoldOpenAccounts()
        fireEvent.click(rowOf(container, 'SPEI_MX') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('SPEI_MX')
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('names the price of one more account on its row, and opens it', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            accounts: { ...NONE, ACH_US: heldAccount('ACH_US') },
            accountLimit: 1,
            offer: OFFER,
            claimable: { SPEI_MX: { ...offered('SPEI_MX', 'account-limit'), extra: true } },
            onOpen,
        })
        expect(screen.getByText('Add another')).toBeInTheDocument()
        expect(screen.queryByTestId('account-counter')).not.toBeInTheDocument()
        unfoldOpenAccounts()
        expect(inRow(container, 'SPEI_MX').getByText('$10 for 6 months')).toBeInTheDocument()
        expect(inRow(container, 'ACH_US').queryByText(/\$10/)).not.toBeInTheDocument()
        fireEvent.click(rowOf(container, 'SPEI_MX') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('SPEI_MX')
    })

    it.each([
        [1, 'Pick one free account'],
        [2, 'Pick 2 free accounts'],
    ])('before the first account the title says that %i cost nothing, and so does each row', (accountLimit, title) => {
        const { container } = list(false, {
            accountLimit,
            offer: OFFER,
            claimable: { SEPA_EU: offered('SEPA_EU') },
            unavailable: { BANK_TRANSFER_CO: withheld('BANK_TRANSFER_CO', 'not-offered', 'paused') },
        })
        expect(screen.getByText(title)).toBeInTheDocument()
        expect(screen.queryByTestId('account-counter')).not.toBeInTheDocument()
        expect(inRow(container, 'SEPA_EU').getByText('Free')).toBeInTheDocument()
        expect(inRow(container, 'SEPA_EU').queryByText('Available')).not.toBeInTheDocument()
        // a paused rail is not on offer, free or not
        expect(inRow(container, 'BANK_TRANSFER_CO').getByText('Paused')).toBeInTheDocument()
        expect(inRow(container, 'BANK_TRANSFER_CO').queryByText('Free')).not.toBeInTheDocument()
    })

    it('puts no price on a row whose tap opens no account yet', () => {
        const { container } = list(false, {
            accountLimit: 2,
            offer: OFFER,
            claimable: { SEPA_EU: offered('SEPA_EU'), SPEI_MX: offered('SPEI_MX', 'endorsement-pending') },
            unavailable: { ACH_US: withheld('ACH_US', 'not-offered', 'address-in-review') },
        })
        expect(inRow(container, 'SEPA_EU').getByText('Free')).toBeInTheDocument()
        for (const corridor of ['ACH_US', 'SPEI_MX'] as const) {
            expect(inRow(container, corridor).queryByText('Free')).not.toBeInTheDocument()
            expect(rowOf(container, corridor)).not.toHaveTextContent(/\$/)
        }
    })

    it('never puts a price on a paused rail', () => {
        const { container } = list(false, {
            accounts: { ...NONE, ACH_US: heldAccount('ACH_US') },
            accountLimit: 1,
            offer: OFFER,
            claimable: { BANK_TRANSFER_CO: { ...offered('BANK_TRANSFER_CO', 'account-limit'), extra: true } },
            unavailable: { BANK_TRANSFER_CO: withheld('BANK_TRANSFER_CO', 'not-offered', 'paused') },
        })
        unfoldOpenAccounts()
        expect(inRow(container, 'BANK_TRANSFER_CO').getByText('Paused')).toBeInTheDocument()
        expect(inRow(container, 'BANK_TRANSFER_CO').queryByText(/\$/)).not.toBeInTheDocument()
    })

    it('reads as before while paid accounts are off', () => {
        list(false, { accountLimit: 1, claimable: { SEPA_EU: offered('SEPA_EU') } })
        expect(screen.getByRole('heading', { name: LIST.openTitle })).toBeInTheDocument()
        expect(screen.getByTestId('account-counter')).toBeInTheDocument()
        expect(screen.queryByTestId('one-time-line')).not.toBeInTheDocument()
        expect(screen.queryByText('Free')).not.toBeInTheDocument()
    })

    it('says that one payment needs no account, and leads to the transfer', () => {
        mockPush.mockClear()
        list(false, { accountLimit: 1, offer: OFFER, claimable: { SEPA_EU: offered('SEPA_EU') } })
        fireEvent.click(screen.getByRole('button', { name: 'Use a one-time transfer.' }))
        expect(mockPush).toHaveBeenCalledTimes(1)
    })

    it('leaves the one-time line out where no listed currency has that transfer', () => {
        list(false, { accountLimit: 1, offer: OFFER, claimable: { BANK_TRANSFER_CO: offered('BANK_TRANSFER_CO') } })
        expect(screen.queryByTestId('one-time-line')).not.toBeInTheDocument()
    })

    it('shows a paused account as Paused, and opens the step that switches it on', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            accountLimit: 1,
            claimable: {
                SEPA_EU: {
                    ...offered('SEPA_EU'),
                    reopens: true,
                    paused: { since: '2026-08-01T00:00:00.000Z', reason: 'idle' },
                },
            },
            onOpen,
        })
        expect(inRow(container, 'SEPA_EU').getByText('Paused')).toBeInTheDocument()
        fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('SEPA_EU')
    })

    it('opens a renewal under review from its row even without a renewal offer', () => {
        const onOpen = jest.fn()
        const account = { ...heldAccount('SEPA_EU'), paid: { until: '2027-06-30T00:00:00.000Z' } }
        list(false, {
            accounts: { ...NONE, SEPA_EU: account },
            payments: [
                {
                    method: 'SEPA_EU',
                    currency: 'EUR',
                    status: 'review',
                    amountUsd: 10,
                    chargeId: 'charge',
                    depositAccountId: account.id,
                },
            ],
            onOpen,
        })
        fireEvent.click(screen.getByTestId('account-payment-review'))
        expect(onOpen).toHaveBeenCalledWith('SEPA_EU', 'pay')
    })

    it.each([
        ['confirming', 'Confirming the payment'],
        ['opening', 'Opening the account'],
        ['review', 'Checking the payment'],
        ['refund_owed', 'The account didn’t open. Your $10 is on its way back.'],
        ['refunded', 'The account didn’t open. Your $10 is back in your balance.'],
    ] as const)('says where a payment for an account stands: %s', (status, line) => {
        const onOpen = jest.fn()
        const back = status === 'refund_owed' || status === 'refunded'
        const { container } = list(false, {
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') },
            accountLimit: 1,
            offer: OFFER,
            claimable: { ACH_US: { ...offered('ACH_US', 'account-limit'), extra: true } },
            payments: [{ method: 'ACH_US', currency: 'USD', status, amountUsd: 10, chargeId: 'charge' }],
            onOpen,
        })
        const row = screen.getByTestId(`account-payment-${status}`)
        expect(within(row).getByText(line)).toBeInTheDocument()
        fireEvent.click(row)
        expect(onOpen).toHaveBeenCalledTimes(back ? 0 : 1)
        // an account on its way is not on sale a second time
        if (!back) expect(rowOf(container, 'ACH_US')).toBeNull()
    })

    it('opens the claim step for an account still being reopened, although it fills the one slot itself', () => {
        const onOpen = jest.fn()
        mockPush.mockClear()
        const { container } = list(false, {
            accounts: NONE,
            slotsHeld: 1,
            accountLimit: 1,
            claimable: { SPEI_MX: { ...offered('SPEI_MX'), reopens: true } },
            onOpen,
        })
        fireEvent.click(rowOf(container, 'SPEI_MX') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('SPEI_MX')
        expect(mockPush).not.toHaveBeenCalled()
    })

    // TASK-24909: Bridge reviewing the customer read as a refusal with a support button
    it.each([
        ['waiting-on-provider', { kind: 'waiting-on-provider', userMessage: null }],
        [
            'pending in review',
            { kind: 'pending', userMessage: null, reason: { code: 'requirements_in_review', userMessage: '' } },
        ],
        ['pending', { kind: 'pending', userMessage: null }],
    ] as const)(
        'opens the wait drawer where the backend lists the corridor nowhere and the gate reads %s',
        (_, gate) => {
            const onOpen = jest.fn()
            const { container } = list(false, {
                gates: { ...allGates(), BANK_TRANSFER_CO: gate as unknown as GateState },
                onOpen,
            })

            const row = rowOf(container, 'BANK_TRANSFER_CO') as HTMLElement
            fireEvent.click(row)
            // the claim step's wait drawer explains it; the closed-row drawer never opens
            expect(onOpen).toHaveBeenCalledWith('BANK_TRANSFER_CO')
            expect(screen.queryByTestId('closed-row-drawer')).not.toBeInTheDocument()
        }
    )

    it('points at support where the backend says only a person can open it', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            unavailable: { BANK_TRANSFER_CO: withheld('BANK_TRANSFER_CO', 'support-required') },
            onOpen,
        })

        fireEvent.click(rowOf(container, 'BANK_TRANSFER_CO') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('BANK_TRANSFER_CO')
    })
})

/*
 * TASK-23054 (C11, C12): the backend names what stands behind a withheld
 * corridor, and each cause gets its own words and its own next step.
 */
describe('a withheld account with the cause the backend names', () => {
    it('sends a review that waits on the user to the claim step, badged as an action', () => {
        residenceIso2s = []
        const onOpen = jest.fn()
        const { container } = list(false, {
            unavailable: { SEPA_EU: withheld('SEPA_EU', 'not-offered', 'review-action') },
            onOpen,
        })

        const row = rowOf(container, 'SEPA_EU') as HTMLElement
        fireEvent.click(row)
        // never "set a residence" while their own review is the cause
        expect(onOpen).toHaveBeenCalledWith('SEPA_EU')
        expect(screen.queryByTestId('closed-row-drawer')).not.toBeInTheDocument()
    })

    it('shows a review under way as a wait, not as "not available"', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            unavailable: { SPEI_MX: withheld('SPEI_MX', 'not-offered', 'review-pending') },
            onOpen,
        })

        const row = rowOf(container, 'SPEI_MX') as HTMLElement
        expect(within(row).queryByText(LIST.badgeNotOffered)).not.toBeInTheDocument()
        fireEvent.click(row)
        expect(onOpen).toHaveBeenCalledWith('SPEI_MX')
    })

    it('shows an account still being opened after verification as setting up, not as "not available"', () => {
        const { container } = list(false, {
            unavailable: { ACH_US: withheld('ACH_US', 'not-offered', 'setup-pending') },
        })

        const row = rowOf(container, 'ACH_US') as HTMLElement
        expect(within(row).queryByText(LIST.badgeNotOffered)).not.toBeInTheDocument()
    })

    // 30 Nov (ACH_US): the tap on a setting-up row said "not offered" and prefilled support with it
    it.each(['setup-pending', 'review-pending', 'review-action', 'address-in-review'] as const)(
        'opens the claim step for %s, still in flight, never the "not offered" drawer or its support prefill',
        (cause) => {
            residenceIso2s = ['AR']
            const onOpen = jest.fn()
            const { container } = list(false, {
                unavailable: { ACH_US: withheld('ACH_US', 'not-offered', cause) },
                onOpen,
            })

            fireEvent.click(rowOf(container, 'ACH_US') as HTMLElement)
            expect(onOpen).toHaveBeenCalledWith('ACH_US')
            expect(screen.queryByTestId('closed-row-drawer')).not.toBeInTheDocument()
            expect(mockOpenSupport).not.toHaveBeenCalled()
        }
    )

    it('keeps the "not offered" drawer and its support prefill where the backend names no step in flight', () => {
        residenceIso2s = ['AR']
        const onOpen = jest.fn()
        const { container } = list(false, {
            unavailable: { ACH_US: withheld('ACH_US', 'not-offered') },
            onOpen,
        })

        fireEvent.click(rowOf(container, 'ACH_US') as HTMLElement)
        expect(onOpen).not.toHaveBeenCalled()
        expect(drawer().getByText(LIST.notOfferedHereBody)).toBeInTheDocument()
        jest.useFakeTimers()
        fireEvent.click(drawer().getByRole('button', { name: messages.common.contactSupport }))
        jest.runAllTimers()
        jest.useRealTimers()
        expect(mockOpenSupport).toHaveBeenCalledWith('Account not offered: ACH_US')
    })

    it('offers normal setup for a picked feature whose provider onboarding has not started', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            unavailable: { ACH_US: withheld('ACH_US', 'not-offered', 'not_started') },
            onOpen,
        })
        const row = rowOf(container, 'ACH_US') as HTMLElement
        fireEvent.click(row)
        expect(onOpen).toHaveBeenCalledWith('ACH_US')
    })

    it('keeps the MXN support action when the feature report refuses a closed review', () => {
        const { features } = withFeatureReport({ rails: [], nextActions: [] }, { identity: { status: 'verified' } })
        const report = {
            ...features!,
            bank: {
                ...features!.bank,
                accounts: {
                    ...features!.bank.accounts,
                    MXN: { state: 'refused' as const, reason: 'provider_rejected' },
                },
            },
        }
        const onOpen = jest.fn()
        const { unavailable } = closeRefusedCorridors(report, [], {
            accounts: NONE,
            claimable: emptyCorridorRecord<ClaimableCorridor>(),
            unavailable: {
                ...emptyCorridorRecord<UnavailableCorridor>(),
                SPEI_MX: withheld('SPEI_MX', 'support-required', 'review-closed'),
            },
        })
        const { container } = list(false, {
            unavailable: { SPEI_MX: unavailable.SPEI_MX },
            onOpen,
        })

        const row = rowOf(container, 'SPEI_MX') as HTMLElement
        expect(within(row).queryByText(LIST.badgeNotOffered)).not.toBeInTheDocument()
        fireEvent.click(row)
        expect(onOpen).toHaveBeenCalledWith('SPEI_MX')
    })

    it('says a restricted residence plainly, with no support and no "or not yet"', () => {
        residenceIso2s = ['CN']
        const { container } = list(false, {
            unavailable: { SEPA_EU: withheld('SEPA_EU', 'not-offered', 'residence-restricted') },
        })

        const row = rowOf(container, 'SEPA_EU') as HTMLElement
        fireEvent.click(row)
        expect(drawer().getByText(LIST.residenceRestrictedBody.replace('{currency}', 'EUR'))).toBeInTheDocument()
        expect(drawer().queryByText(LIST.notOfferedHereBody)).not.toBeInTheDocument()
        expect(drawer().queryByRole('button', { name: messages.common.contactSupport })).not.toBeInTheDocument()
        // a user who moved can still say so
        expect(drawer().getByRole('button', { name: 'Update residence' })).toBeInTheDocument()
    })

    it('says a corridor is unavailable right now without asking for a residence', () => {
        residenceIso2s = []
        const { container } = list(false, {
            unavailable: { FASTER_PAYMENTS_GB: withheld('FASTER_PAYMENTS_GB', 'not-offered', 'not-open') },
        })

        fireEvent.click(rowOf(container, 'FASTER_PAYMENTS_GB') as HTMLElement)
        expect(drawer().getByText(LIST.notOpenTitle)).toBeInTheDocument()
        expect(drawer().getByText(LIST.notOpenBody.replace('{currency}', 'GBP'))).toBeInTheDocument()
        expect(drawer().queryByText(LIST.residenceMissingBody.replace('{currency}', 'GBP'))).not.toBeInTheDocument()
        expect(drawer().queryByRole('button', { name: 'Update residence' })).not.toBeInTheDocument()
    })

    // Neon review of Release 171: the API hides a paused rail's accounts, so a COP holder read their own
    // account as "Not set up", with a dead row under the limit and the limit drawer at it
    it('shows a paused COP row as Paused, and the tap explains the pause with support', () => {
        const { container } = list(false, {
            unavailable: { BANK_TRANSFER_CO: withheld('BANK_TRANSFER_CO', 'not-offered', 'paused') },
        })

        expect(inRow(container, 'BANK_TRANSFER_CO').getByText(PAUSED)).toBeInTheDocument()
        expect(inRow(container, 'BANK_TRANSFER_CO').queryByText(NOT_SET_UP)).not.toBeInTheDocument()
        fireEvent.click(rowOf(container, 'BANK_TRANSFER_CO') as HTMLElement)
        expect(drawer().getByText(LIST.railPausedTitle.replace('{currency}', 'COP'))).toBeInTheDocument()
        expect(drawer().getByText(LIST.railPausedBody.replace('{currency}', 'COP'))).toBeInTheDocument()
        expect(drawer().queryByText(LIST.notOpenTitle)).not.toBeInTheDocument()
        // held COP accounts are hidden while paused, so a holder gets a person to ask
        expect(drawer().getByRole('button', { name: 'Contact support' })).toBeInTheDocument()
    })

    // TASK-25643: our payment partner returns this user's deposits until they answer its request for
    // information; the pause is theirs alone, so the drawer says what to do, not that the rail is closed
    it('a corridor paused by the partner’s request says so, keeps withdrawals in the copy, and opens support', () => {
        const { container } = list(false, {
            unavailable: {
                SEPA_EU: { ...withheld('SEPA_EU', 'not-offered', 'paused'), pauseReason: 'information-request' },
            },
        })

        expect(inRow(container, 'SEPA_EU').getByText(PAUSED)).toBeInTheDocument()
        fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
        expect(drawer().getByText(LIST.railPausedTitle.replace('{currency}', 'EUR'))).toBeInTheDocument()
        expect(drawer().getByText(LIST.informationRequestPausedBody)).toBeInTheDocument()
        expect(drawer().queryByText(LIST.railPausedBody.replace('{currency}', 'EUR'))).not.toBeInTheDocument()
        jest.useFakeTimers()
        fireEvent.click(drawer().getByRole('button', { name: messages.common.contactSupport }))
        jest.runAllTimers()
        jest.useRealTimers()
        expect(mockOpenSupport).toHaveBeenCalledWith('Deposits paused, information request to answer: SEPA_EU')
    })

    it('a paused row stays closed even where its gate asks for the postal code fix', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            gates: {
                ...allGates(),
                BANK_TRANSFER_CO: {
                    kind: 'blocked-fixable',
                    reason: { code: 'invalid_bank_postal_code' },
                } as unknown as GateState,
            },
            unavailable: { BANK_TRANSFER_CO: withheld('BANK_TRANSFER_CO', 'not-offered', 'paused') },
            onOpen,
        })

        fireEvent.click(rowOf(container, 'BANK_TRANSFER_CO') as HTMLElement)
        expect(onOpen).not.toHaveBeenCalled()
        expect(drawer().getByText(LIST.railPausedTitle.replace('{currency}', 'COP'))).toBeInTheDocument()
    })

    it('says the pause before the limit, for a COP holder at the account limit', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') },
            // the hidden COP account still takes a slot
            slotsHeld: 2,
            accountLimit: 2,
            unavailable: { BANK_TRANSFER_CO: withheld('BANK_TRANSFER_CO', 'not-offered', 'paused') },
            onOpen,
        })
        unfoldOpenAccounts()

        expect(inRow(container, 'BANK_TRANSFER_CO').getByText(PAUSED)).toBeInTheDocument()
        fireEvent.click(rowOf(container, 'BANK_TRANSFER_CO') as HTMLElement)
        expect(onOpen).not.toHaveBeenCalled()
        expect(drawer().getByText(LIST.railPausedTitle.replace('{currency}', 'COP'))).toBeInTheDocument()
    })
})

/*
 * Smoke test 2026-11-05: after a Sumsub-only rejection every account row
 * turned from "Verify ID" to "Not available", and the tap said "We cannot
 * open … Support can check why". A rejected identity is something support can
 * review, so the rows say Action needed and the tap leads where the Home
 * "Verification issue" card does: support, with the rejection in the prefill.
 * A residence refusal is still Not available.
 */
describe('a rejected identity', () => {
    const ACCOUNT_CORRIDORS: DepositCorridor[] = [
        'SEPA_EU',
        'FASTER_PAYMENTS_GB',
        'ACH_US',
        'SPEI_MX',
        'BANK_TRANSFER_CO',
    ]
    const ISSUE = messages.home.activation.verificationIssue

    /** the gates the app derives from the report the API sends for this identity */
    const reportGates = (identity: NonNullable<typeof mockIdentity>, residence = 'DE') => {
        const capabilities = withFeatureReport({ rails: [], nextActions: [] }, { identity, residence })
        const state = capabilityStateForProfile(
            { identityVerification: identity, capabilities } as unknown as IUserProfile,
            false
        )
        return corridorRecord((corridor) => deriveGate(state, 'deposit', { railId: railIdFor(corridor) }))
    }
    /** the backend's answer for every account corridor of a failed identity */
    const supportRequired = () =>
        Object.fromEntries(ACCOUNT_CORRIDORS.map((corridor) => [corridor, withheld(corridor, 'support-required')]))

    const contactSupport = () => {
        jest.useFakeTimers()
        fireEvent.click(drawer().getByRole('button', { name: messages.common.contactSupport }))
        jest.runAllTimers()
        jest.useRealTimers()
    }

    it.each([
        ['the backend withholds them for support', supportRequired],
        ['the backend names nothing', () => ({})],
    ])('says Action needed on every account, where %s', (_, unavailable) => {
        mockIdentity = { status: 'failed' }
        const { container } = list(false, { gates: reportGates(mockIdentity), unavailable: unavailable() })

        for (const corridor of ACCOUNT_CORRIDORS) {
            const row = inRow(container, corridor)
            expect(row.queryByText(LIST.badgeNotOffered)).not.toBeInTheDocument()
            expect(row.queryByText(messages.common.contactSupport)).not.toBeInTheDocument()
        }
    })

    /*
     * mono#339 4a: a final rejection ends the approved residence, and the API
     * refused every corridor on it, so each row read Not available. The API
     * now names the identity (`identity-rejected`), and the rows follow it.
     */
    describe('when the backend names the identity', () => {
        const identityRejected = () =>
            Object.fromEntries(
                ACCOUNT_CORRIDORS.map((corridor) => [
                    corridor,
                    withheld(corridor, 'support-required', 'identity-rejected'),
                ])
            )

        it.each([
            ['the profile reports the rejection', { status: 'failed' } as const],
            ['the profile has not caught up', undefined],
        ])('says Action needed on every account, where %s', (_, identity) => {
            mockIdentity = identity
            const { container } = list(false, {
                gates: identity ? reportGates(identity) : allGates(),
                unavailable: identityRejected(),
            })

            for (const corridor of ACCOUNT_CORRIDORS) {
                const row = inRow(container, corridor)
                expect(row.queryByText(LIST.badgeNotOffered)).not.toBeInTheDocument()
                expect(row.queryByText(messages.common.contactSupport)).not.toBeInTheDocument()
            }
        })

        /*
         * Chip on ui#3979: useDepositAccounts lays the feature report over these
         * answers, and a refusal with no action in it used to turn every row into
         * a residence closure: Not available, and the residence explanation.
         */
        it.each([
            ['names the identity', identityRejected],
            ['predates that cause and asks for support', supportRequired],
        ])('keeps Action needed under the feature report when the API %s', (_, answers) => {
            mockIdentity = { status: 'failed', reason: { code: 'duplicate_account', userMessage: '' } }
            const { features } = withFeatureReport({ rails: [], nextActions: [] }, { identity: mockIdentity })
            const { claimable, unavailable } = closeRefusedCorridors(features, [], {
                accounts: NONE,
                claimable: emptyCorridorRecord<ClaimableCorridor>(),
                unavailable: { ...emptyCorridorRecord<UnavailableCorridor>(), ...answers() },
            })
            const { container } = list(false, {
                gates: reportGates(mockIdentity),
                claimable: claimable as Partial<Record<DepositCorridor, ClaimableCorridor>>,
                unavailable: unavailable as Partial<Record<DepositCorridor, UnavailableCorridor>>,
            })

            for (const corridor of ACCOUNT_CORRIDORS) {
                expect(unavailable[corridor]?.reason).toBe('support-required')
                const row = inRow(container, corridor)
                expect(row.queryByText(LIST.badgeNotOffered)).not.toBeInTheDocument()
            }
            fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
            expect(drawer().getByText(messages.identity.reasons.duplicate_account)).toBeInTheDocument()
        })

        it('opens the rejection drawer, and support gets the reason', () => {
            mockIdentity = { status: 'failed', reason: { code: 'duplicate_account', userMessage: '' } }
            const onOpen = jest.fn()
            const { container } = list(false, {
                gates: reportGates(mockIdentity),
                unavailable: identityRejected(),
                onOpen,
            })

            fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
            expect(onOpen).not.toHaveBeenCalled()
            expect(drawer().getByText(messages.identity.reasons.duplicate_account)).toBeInTheDocument()
            expect(
                drawer().queryByText(LIST.residenceRestrictedBody.replace('{currency}', 'EUR'))
            ).not.toBeInTheDocument()

            contactSupport()
            expect(mockOpenSupport).toHaveBeenCalledWith(expect.stringContaining('reason: duplicate_account'))
        })
    })

    it('sends the tap to support with the rejection in the prefill, as the Home card does', () => {
        mockIdentity = { status: 'failed', reason: { code: 'sumsub_final_rejection', userMessage: '' } }
        const onOpen = jest.fn()
        const { container } = list(false, { gates: reportGates(mockIdentity), onOpen })

        fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
        expect(onOpen).not.toHaveBeenCalled()
        expect(drawer().getByText(ISSUE.title)).toBeInTheDocument()
        expect(drawer().getByText(messages.kyc.rejectActions.contact_support.description)).toBeInTheDocument()
        expect(drawer().queryByText(LIST.notOfferedBody.replace('{currency}', 'EUR'))).not.toBeInTheDocument()

        contactSupport()
        expect(mockOpenSupport).toHaveBeenCalledWith(expect.stringContaining('reason: sumsub_final_rejection'))
        expect(mockOpenSupport).toHaveBeenCalledWith(expect.stringContaining('user: legacy-user'))
    })

    it('names a duplicate account and asks support to look at both accounts', () => {
        mockIdentity = { status: 'action_required', reason: { code: 'duplicate_account', userMessage: '' } }
        const { container } = list(false, { gates: reportGates(mockIdentity) })

        fireEvent.click(rowOf(container, 'ACH_US') as HTMLElement)
        expect(drawer().getByText(messages.identity.reasons.duplicate_account)).toBeInTheDocument()

        contactSupport()
        expect(mockOpenSupport).toHaveBeenCalledWith(expect.stringContaining('reason: duplicate_account'))
    })

    it('never asks a finally rejected user to verify again', () => {
        mockIdentity = { status: 'failed' }
        list(false, {
            gates: allGates({ kind: 'needs-identity' }),
            unavailable: { SEPA_EU: withheld('SEPA_EU', 'identity-required') },
        })

        // the bank rows the identity holds say only support lifts it, never that they wait to be set up
        expect(within(bankRow('brl')).getByText(messages.verification.status.notApproved)).toBeInTheDocument()
        expect(within(bankRow('brl')).queryByText(messages.verification.status.notSetUp)).not.toBeInTheDocument()
    })

    // adversarial review, ui#4716: free slots are no promise where no row opens
    it('never says how many accounts a finally rejected user can open', () => {
        mockIdentity = { status: 'failed' }
        list(false, { accountLimit: 2, gates: reportGates(mockIdentity) })
        expect(screen.getByTestId('open-virtual-accounts')).toBeInTheDocument()
        expect(screen.queryByTestId('account-limit-notice')).toBeNull()
    })

    it('says the same on the bank rows: Not approved for the identity, Not available for the residence', () => {
        mockIdentity = { status: 'failed' }
        mockBankInput = { ...mockBankInput, residenceIso2: 'BR' }
        list(false, { gates: reportGates(mockIdentity, 'BR') })

        expect(within(bankRow('brl')).getByText(messages.verification.status.notApproved)).toBeInTheDocument()
        expect(within(bankRow('ars')).getByText(LIST.badgeNotOffered)).toBeInTheDocument()

        fireEvent.click(bankRow('brl'))
        expect(mockPush).not.toHaveBeenCalled()
        expect(drawer().getByText(ISSUE.title)).toBeInTheDocument()
        contactSupport()
        expect(mockOpenSupport).toHaveBeenCalledWith(expect.stringContaining('reason: identity_rejected'))
    })
})

/*
 * QA-20/46: a rail the user cannot use stays visible, sorts last, and a tap
 * says why — never a grey row that does nothing (Kush's COP · Bre-B row).
 */
describe('a row the user cannot use', () => {
    it('sorts a withheld account last, reads Not available, and explains itself with the way to change the residence', () => {
        residenceIso2s = ['PT']
        const onOpen = jest.fn()
        const { container } = list(false, {
            unavailable: { FASTER_PAYMENTS_GB: withheld('FASTER_PAYMENTS_GB', 'not-offered') },
            onOpen,
        })

        expect(corridorsIn('open-virtual-accounts').at(-1)).toBe('FASTER_PAYMENTS_GB')
        const row = rowOf(container, 'FASTER_PAYMENTS_GB') as HTMLElement
        expect(row).not.toHaveAttribute('aria-disabled')

        fireEvent.click(row)
        expect(onOpen).not.toHaveBeenCalled()
        // the API's not-offered is "their region, or not open yet", and the wire does not say which
        expect(drawer().getByText('We cannot open a GBP account')).toBeInTheDocument()
        expect(drawer().getByText(LIST.notOfferedHereBody)).toBeInTheDocument()
        // no "GBP · Faster Payments" caption under the button (Hugo QA 2026-09-25)
        expect(drawer().queryByText(/Faster Payments/)).not.toBeInTheDocument()

        // support is the primary: it can check which of the two it is
        jest.useFakeTimers()
        fireEvent.click(drawer().getByRole('button', { name: messages.common.contactSupport }))
        jest.runAllTimers()
        jest.useRealTimers()
        expect(mockOpenSupport).toHaveBeenCalledWith(expect.stringContaining('FASTER_PAYMENTS_GB'))
    })

    it('offers the residence change as the link under support, for a user who moved', () => {
        residenceIso2s = ['PT']
        const { container } = list(false, {
            unavailable: { FASTER_PAYMENTS_GB: withheld('FASTER_PAYMENTS_GB', 'not-offered') },
        })

        fireEvent.click(rowOf(container, 'FASTER_PAYMENTS_GB') as HTMLElement)
        const link = drawer().getByRole('button', { name: 'Update residence' })
        expect(link).toHaveClass('underline')
        jest.useFakeTimers()
        fireEvent.click(link)
        jest.runAllTimers()
        jest.useRealTimers()
        expect(mockPush).toHaveBeenCalledWith(withReturnTo('/settings/verification?open=residence', HUB_RETURN))
        expect(mockOpenSupport).not.toHaveBeenCalled()
    })

    // Kush's staging row: a stale rejected Bre-B rail left the gate at blocked-rejection
    it('explains a corridor whose gate only a person can lift, where it used to say "Not set up" and do nothing', () => {
        const { container } = list(false, {
            gates: { ...allGates(), BANK_TRANSFER_CO: { kind: 'blocked-rejection', userMessage: null } },
            claimable: { BANK_TRANSFER_CO: offered('BANK_TRANSFER_CO') },
        })

        const row = rowOf(container, 'BANK_TRANSFER_CO') as HTMLElement
        expect(within(row).queryByText(LIST.badgeSetUp)).not.toBeInTheDocument()
        fireEvent.click(row)
        expect(drawer().getByText(LIST.notOfferedBody.replace('{currency}', 'COP'))).toBeInTheDocument()
    })

    it('keeps a residence-gated bank row, last, and says which residence it needs, with the way to change it', () => {
        mockBankInput = { ...mockBankInput, residenceIso2: 'PT', isEuropeResidence: true }
        list(false)

        const keys = Array.from(
            screen.getByTestId('other-ways').querySelectorAll('[data-testid^="bank-row-"]'),
            (row) => row.getAttribute('data-testid')
        )
        expect(keys.slice(-2)).toEqual(['bank-row-brl', 'bank-row-ars'])
        expect(within(bankRow('ars')).getByText('Not available')).toBeInTheDocument()

        fireEvent.click(bankRow('ars'))
        const corridor = messages.depositAccounts.corridors.BANK_TRANSFER_AR
        expect(drawer().getByText(corridor.residenceTitle)).toBeInTheDocument()
        expect(drawer().getByText(new RegExp(corridor.residenceRequired.slice(0, 30)))).toBeInTheDocument()

        jest.useFakeTimers()
        fireEvent.click(drawer().getByRole('button', { name: messages.depositAccounts.details.residenceCta }))
        jest.runAllTimers()
        jest.useRealTimers()
        expect(mockPush).toHaveBeenCalledWith(withReturnTo('/settings/verification?open=residence', HUB_RETURN))
    })

    it('says bank transfers and the card are closed where the country of residence closes both', () => {
        mockBankInput = { ...mockBankInput, restrictions: { banking: true, card: true } }
        list(false)

        // a one-off transfer row: the account currencies say it on their own rows
        fireEvent.click(bankRow('brl'))
        expect(drawer().getByText(messages.profile.unlockPayments.bankNotAvailableNote)).toBeInTheDocument()
        expect(mockPush).not.toHaveBeenCalled()
    })

    // C42: a banking-only resident (JP, DZ, TN, BI, GW) keeps a working card
    it('names only bank transfers where the residence closes banking and not the card', () => {
        mockBankInput = { ...mockBankInput, restrictions: { banking: true, card: false } }
        list(false)

        fireEvent.click(bankRow('brl'))
        expect(drawer().getByText(messages.profile.unlockPayments.bankOnlyNotAvailableNote)).toBeInTheDocument()
        expect(drawer().queryByText(messages.profile.unlockPayments.bankNotAvailableNote)).not.toBeInTheDocument()
    })
})

/*
 * QA-17 and QA-18: the bank rows Accounts and payments lists sit here too,
 * under one heading that sets them apart from virtual accounts.
 */
describe('the other ways in', () => {
    it('names them apart from virtual accounts, in the order and with the status the other screen shows', () => {
        mockBankInput = { ...mockBankInput, bankChips: { ...UNLOCK_ALL, brl: 'active' } }
        list(false)

        const section = within(screen.getByTestId('other-ways'))
        expect(section.getByRole('heading', { name: LIST.otherWaysTitle })).toBeInTheDocument()
        expect(section.getByText(LIST.otherWaysBody)).toBeInTheDocument()
        expect(within(bankRow('brl')).getByText(messages.kyc.setup.available)).toBeInTheDocument()
        // C16: USD is listed to open above, with its own status; a second USD
        // row down here could only say it again in other words
        expect(screen.queryByTestId('bank-row-usd')).not.toBeInTheDocument()
    })

    it('opens the transfer the user sends themselves, with the way back to this screen', () => {
        list(false)

        fireEvent.click(bankRow('brl'))
        expect(mockPush).toHaveBeenCalledWith(withReturnTo('/add-money/pix', HUB_RETURN))
    })

    // TASK-25643 (Chip, ui#4459): the bank transfer rides the paused euro rail, and the API refuses it.
    // With claims off there is no EUR account row, so the paused set comes from the API's answer.
    it.each([
        ['claims on', true],
        ['claims off', false],
    ])('drops the bank row of a paused corridor, %s', (_case, claimsOn) => {
        depositAccountsEnabled = claimsOn
        mockBankInput = { ...mockBankInput, bankChips: { ...UNLOCK_ALL, sepa: 'active', brl: 'active' } }
        list(false, {
            unavailable: {
                SEPA_EU: { ...withheld('SEPA_EU', 'not-offered', 'paused'), pauseReason: 'information-request' },
            },
        })

        expect(screen.queryByTestId('bank-row-sepa')).not.toBeInTheDocument()
        expect(bankRow('brl')).toBeInTheDocument()
    })

    it('drops the bank row an active virtual account already covers', () => {
        mockBankInput = { ...mockBankInput, bankChips: { ...UNLOCK_ALL, sepa: 'active' } }
        list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') } })

        expect(screen.queryByTestId('bank-row-sepa')).not.toBeInTheDocument()
    })

    it('holds the bank rows behind skeletons until the accounts load, so the deduped list does not jump', () => {
        list(true)

        expect(screen.queryByTestId('bank-row-brl')).not.toBeInTheDocument()
        expect(screen.queryByTestId('virtual-accounts')).not.toBeInTheDocument()
        expect(screen.queryByText(LIST.badgeSetUp)).not.toBeInTheDocument()
        expect(countriesTrigger()).toBeInTheDocument()
    })
})

/*
 * QA-07: every country stays in the picker, and the one search field filters
 * the rows above it as well.
 */
describe('the search', () => {
    it('filters the virtual accounts and the bank rows, and opens the countries on the same term', () => {
        const { container } = list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') } })

        search('brazil')

        expect(rowOf(container, 'SEPA_EU')).not.toBeInTheDocument()
        expect(rowOf(container, 'ACH_US')).not.toBeInTheDocument()
        expect(bankRow('brl')).toBeInTheDocument()
        expect(screen.queryByTestId('bank-row-usd')).not.toBeInTheDocument()
        expect(screen.getByTestId('country-list')).toHaveAttribute('data-search', 'brazil')
    })

    it('finds an account by a country it serves', () => {
        const { container } = list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') } })

        search('germany')

        expect(rowOf(container, 'SEPA_EU')).toBeInTheDocument()
        expect(rowOf(container, 'ACH_US')).not.toBeInTheDocument()
    })

    it('is the only search field: the country list takes its term', () => {
        list(false)

        expect(screen.getAllByRole('textbox')).toHaveLength(1)
        fireEvent.click(countriesTrigger())
        expect(screen.getByTestId('country-list')).toHaveAttribute('data-search', '')
    })
})

describe('crypto and the countries', () => {
    it('drops crypto where the hub was entered as the bank answer', () => {
        list(false, { searchParams: '?method=bank' })

        expect(screen.queryByTestId('add-money-crypto')).not.toBeInTheDocument()
    })

    it('opens the crypto flow from its own row on any other way in', () => {
        list(false)

        fireEvent.click(screen.getByTestId('add-money-crypto'))
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
    })

    it('keeps the countries folded until asked, and hands a pick to the one resolver', () => {
        list(false)

        expect(countriesTrigger()).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByTestId('country-list')).not.toBeInTheDocument()

        fireEvent.click(countriesTrigger())
        expect(countriesTrigger()).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(screen.getByTestId('country-germany'))
        expect(mockOpenCountry).toHaveBeenCalledWith(expect.objectContaining({ iso2: 'DE', path: 'germany' }))
    })

    it('folds the countries again on a second tap', () => {
        list(false)

        fireEvent.click(countriesTrigger())
        fireEvent.click(countriesTrigger())
        expect(countriesTrigger()).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByTestId('country-list')).not.toBeInTheDocument()
    })

    it('opens the countries on a search without the row, and folds them back when the search clears', () => {
        list(false)

        search('germ')
        expect(screen.queryByTestId('other-countries-toggle')).not.toBeInTheDocument()
        expect(screen.getByTestId('country-list')).toHaveAttribute('data-search', 'germ')

        search('')
        expect(countriesTrigger()).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByTestId('country-list')).not.toBeInTheDocument()
    })

    it('marks a country with nothing behind it unsupported, so the list offers the waitlist', () => {
        mockIsCountrySupported.mockReturnValue(false)
        list(false)

        fireEvent.click(countriesTrigger())
        expect(screen.getByTestId('country-germany')).toHaveAttribute('data-supported', 'false')
    })
})

describe('Add Money analytics', () => {
    const capture = (jest.requireMock('posthog-js') as { default: { capture: jest.Mock } }).default.capture
    const capturedNames = () => capture.mock.calls.map(([name]) => name)
    const pickGermany = () => fireEvent.click(screen.getByTestId('country-germany'))
    const openSource = (source: 'all_countries' | 'search' | 'none') => {
        if (source === 'all_countries') fireEvent.click(countriesTrigger())
        if (source === 'search') search('Germ')
    }

    it('captures one view per visit under Strict Mode and across rerenders', () => {
        const view = list(false, { strictMode: true })
        search('Germ')
        search('')
        expect(capturedNames().filter((name) => name === 'add_money_viewed')).toHaveLength(1)
        view.unmount()
        list(false, { strictMode: true })
        expect(capturedNames().filter((name) => name === 'add_money_viewed')).toHaveLength(2)
        expect(capturedNames()).not.toContain('add_money_back_tapped')
    })

    it('reports explicit accordion toggles and leaves search out of the toggle count', () => {
        list(false)
        fireEvent.click(countriesTrigger())
        fireEvent.click(countriesTrigger())
        search('Germ')
        search('')
        fireEvent.click(countriesTrigger())
        expect(capturedNames().filter((name) => name.startsWith('add_money_country_list_'))).toEqual([
            'add_money_country_list_opened',
            'add_money_country_list_closed',
            'add_money_country_list_opened',
        ])
        expect(JSON.stringify(capture.mock.calls)).not.toContain('Germ')
    })

    it.each([
        ['all_countries', 'route'],
        ['all_countries', 'waitlist'],
        ['search', 'route'],
        ['search', 'waitlist'],
    ] as const)('records the %s country selection and its %s outcome', (source, outcome) => {
        mockIsCountrySupported.mockReturnValue(outcome === 'route')
        list(false)
        openSource(source)
        pickGermany()

        expect(capture).toHaveBeenCalledWith('add_money_country_selected', { country: 'germany', source, outcome })
        expect(JSON.stringify(capture.mock.calls)).not.toContain('Germ')
        expect(mockOpenCountry).toHaveBeenCalledTimes(outcome === 'route' ? 1 : 0)
    })

    it.each(['all_countries', 'search', 'none'] as const)('reports a Back tap with %s as context', (source) => {
        const onBack = jest.fn()
        list(false, { onBack })
        openSource(source)
        fireEvent.click(screen.getByTestId('nav-back'))

        expect(capture).toHaveBeenCalledWith('add_money_back_tapped', { country_list_source: source })
        expect(onBack).toHaveBeenCalledTimes(1)
    })

    it('does not mix the Bank account presentation into the Add Money funnel', () => {
        const onBack = jest.fn()
        list(false, { presentation: 'bank-account', onBack })
        fireEvent.click(screen.getByTestId('nav-back'))

        expect(onBack).toHaveBeenCalledTimes(1)
        expect(capturedNames().filter((name) => name.startsWith('add_money_'))).toEqual([])
    })

    it('preserves country navigation and Back when capture throws', () => {
        const onBack = jest.fn()
        capture.mockImplementation(() => {
            throw new Error('PostHog unavailable')
        })
        try {
            list(false, { onBack })
            openSource('all_countries')
            pickGermany()
            fireEvent.click(screen.getByTestId('nav-back'))
            expect(mockOpenCountry).toHaveBeenCalledTimes(1)
            expect(onBack).toHaveBeenCalledTimes(1)
        } finally {
            capture.mockReset()
        }
    })
})

describe('the account counter', () => {
    const counter = (used: number, cap: number) =>
        LIST.accountCounter.replace('{used}', String(used)).replace('{cap}', String(cap))
    const holding = { ...NONE, SEPA_EU: heldAccount('SEPA_EU') }

    it('shows the actual cap and account holder before the first choice', () => {
        list(false, { accountLimit: 5, claimable: { FASTER_PAYMENTS_GB: offered('FASTER_PAYMENTS_GB') } })
        const open = within(screen.getByTestId('open-virtual-accounts'))
        expect(open.getByTestId('account-counter')).toHaveTextContent(counter(0, 5))
        expect(open.getByTestId('deposit-account-FASTER_PAYMENTS_GB')).toHaveTextContent(LIST.partnerHeld)
        expect(open.queryByText(LIST.oneTimeTransfer)).toBeNull()
    })

    // the first pick cannot be undone, so the limit is stated before it (Dec 19 China wave)
    it('states the limit and that a currency cannot be changed before the first pick', () => {
        list(false, { accountLimit: 2 })
        expect(
            within(screen.getByTestId('open-virtual-accounts')).getByTestId('account-limit-notice')
        ).toHaveTextContent('You can open 2 bank accounts, and you can’t change their currencies later.')
    })

    it('states the last slot above the folded rows once one account is held (Chip, ui#4716)', () => {
        list(false, { accounts: holding })
        const held = within(screen.getByTestId('virtual-accounts'))
        expect(held.getByTestId('account-limit-notice')).toHaveTextContent(
            'You can open 1 more bank account, and you can’t change its currency later.'
        )
    })

    // adversarial review, ui#4716: free slots are no promise where no row opens
    it('states no limit where the residence closes every account, and states it once one opens', () => {
        const closed = corridorRecord((corridor) => withheld(corridor, 'not-offered', 'residence-restricted'))
        const { unmount } = list(false, { accountLimit: 2, unavailable: closed })
        expect(screen.getByTestId('open-virtual-accounts')).toBeInTheDocument()
        expect(screen.queryByTestId('account-limit-notice')).toBeNull()
        unmount()

        list(false, { accountLimit: 2, unavailable: { ...closed, SEPA_EU: undefined } })
        expect(screen.getByTestId('account-limit-notice')).toBeInTheDocument()
    })

    it('drops the notice while a search lists only accounts that cannot open (Chip, ui#4716)', () => {
        list(false, { unavailable: { BANK_TRANSFER_CO: withheld('BANK_TRANSFER_CO', 'not-offered', 'paused') } })
        expect(screen.getByTestId('account-limit-notice')).toBeInTheDocument()
        search('cop')
        expect(corridorsIn('open-virtual-accounts')).toEqual(['BANK_TRANSFER_CO'])
        expect(screen.queryByTestId('account-limit-notice')).toBeNull()
        search('')
        expect(screen.getByTestId('account-limit-notice')).toBeInTheDocument()
    })

    it('keeps one count when search hides the held section', () => {
        list(false, { accounts: holding, accountLimit: 4 })
        search('gbp')
        expect(screen.getByTestId('account-counter')).toHaveTextContent(counter(1, 4))
        search('')
        expect(screen.getByTestId('account-counter')).toHaveTextContent(counter(1, 4))
    })

    it('sits beside the held heading, not inside it, with the reason one tap away', () => {
        list(false, { accounts: holding })

        const heading = screen.getByRole('heading', { name: LIST.heldTitle })
        expect(heading.contains(screen.getByTestId('account-counter'))).toBe(false)
        expect(screen.getByTestId('account-counter')).toHaveTextContent(counter(1, 2))
        fireEvent.click(
            within(screen.getByTestId('account-counter')).getByRole('button', { name: LIST.accountLimitWhyLabel })
        )
        expect(screen.getByText(LIST.accountLimitWhy)).toBeInTheDocument()
    })

    it('states the limit the backend sends, raised or not', () => {
        list(false, { accounts: holding, slotsHeld: 2, accountLimit: 5 })

        expect(screen.getByTestId('account-counter')).toHaveTextContent(counter(2, 5))
    })

    it('uses the limit support raised, read off the block, when the backend sends no number', () => {
        list(false, { accounts: holding, slotsHeld: 3, claimable: { SPEI_MX: offered('SPEI_MX', 'account-limit') } })

        expect(screen.getByTestId('account-counter')).toHaveTextContent(counter(3, 3))
    })

    it('shows no number for a raised limit it cannot read', () => {
        list(false, { accounts: holding, slotsHeld: 2, claimable: { SPEI_MX: offered('SPEI_MX') } })

        expect(screen.queryByTestId('account-counter')).not.toBeInTheDocument()
    })

    it('does not count a revoked account, which takes no slot', () => {
        list(false, {
            accounts: { ...holding, ACH_US: { ...heldAccount('ACH_US'), status: 'revoked' } },
        })

        expect(screen.getByTestId('account-counter')).toHaveTextContent(counter(1, 2))
    })

    it('is gone while opening accounts is dark', () => {
        depositAccountsEnabled = false
        list(false, { accounts: holding, accountLimit: 2 })

        expect(screen.queryByTestId('account-counter')).not.toBeInTheDocument()
    })
})

/*
 * The flag is the rollback lever. Turning it off must not hide bank details a
 * user already handed out: money keeps landing on them.
 */
describe('while opening accounts is dark', () => {
    it('keeps held accounts readable, offers none to open, and keeps the other ways', () => {
        depositAccountsEnabled = false
        const onOpen = jest.fn()
        const { container } = list(false, { accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU') }, onOpen })

        expect(screen.queryByTestId('open-virtual-accounts')).not.toBeInTheDocument()
        fireEvent.click(rowOf(container, 'SEPA_EU') as HTMLElement)
        expect(onOpen).toHaveBeenCalledWith('SEPA_EU')
        expect(bankRow('brl')).toBeInTheDocument()
        expect(countriesTrigger()).toBeInTheDocument()
    })
})

/**
 * A read that failed is not "you hold nothing". Rendering the empty fallback
 * map as unclaimed corridors invites a user to open an account they may
 * already have.
 */
describe('when the accounts cannot be read', () => {
    it('says so, offers a retry, and claims nothing about any corridor', () => {
        const { container } = list(false, { isError: true })

        expect(screen.getByText(LIST.errorTitle)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
        expect(rowOf(container, 'SEPA_EU')).toHaveAttribute('aria-disabled', 'true')
        expect(inRow(container, 'SEPA_EU').queryByText(LIST.badgeSetUp)).not.toBeInTheDocument()
    })
})

/**
 * Which screen is right depends on a network answer. Before it arrives, a
 * missing account is indistinguishable from one that was never claimed — so
 * the flow must not offer to open an account the user may already hold.
 */
describe('DepositAccountsFlow while the accounts are loading', () => {
    const flow = (isLoading: boolean, gates: Record<DepositCorridor, GateState> = allGates(), isError = false) =>
        render(
            <NextIntlClientProvider locale="en" messages={messages}>
                <NuqsTestingAdapter searchParams="?step=details&corridor=SEPA_EU">
                    <DepositAccountsFlow
                        corridors={DEPOSIT_RAIL_ORDER}
                        accounts={NONE}
                        gates={gates}
                        isLoading={isLoading}
                        isError={isError}
                        userName="Demo User"
                        onExit={() => {}}
                        onClaim={() => {}}
                        onResolveGate={() => {}}
                        onRetry={() => {}}
                        onContactSupport={() => {}}
                    />
                </NuqsTestingAdapter>
            </NextIntlClientProvider>
        )

    it('shows neither claim nor details until it knows which is true', () => {
        flow(true)
        expect(screen.queryByRole('button', { name: /open eur account/i })).not.toBeInTheDocument()
    })

    it('offers to open the account once it knows there is none', () => {
        flow(false)
        expect(screen.getByRole('button', { name: /open eur account/i })).toBeInTheDocument()
    })

    // A hand-edited `?corridor=` must not borrow a sibling corridor's gate.
    it('refuses the claim step when the SELECTED corridor is blocked', () => {
        const gates = allGates({ kind: 'needs-enrollment' })
        gates.ACH_US = READY
        flow(false, gates)
        expect(screen.queryByRole('button', { name: /open eur account/i })).not.toBeInTheDocument()
    })
})

describe('DepositAccountsFlow when the accounts cannot be read', () => {
    it('falls back to the list and its retry rather than offering the claim', () => {
        render(
            <NextIntlClientProvider locale="en" messages={messages}>
                <NuqsTestingAdapter searchParams="?step=claim&corridor=SEPA_EU">
                    <DepositAccountsFlow
                        corridors={DEPOSIT_RAIL_ORDER}
                        accounts={NONE}
                        gates={allGates()}
                        isLoading={false}
                        isError
                        userName="Demo User"
                        onExit={() => {}}
                        onClaim={() => {}}
                        onResolveGate={() => {}}
                        onRetry={() => {}}
                        onContactSupport={() => {}}
                    />
                </NuqsTestingAdapter>
            </NextIntlClientProvider>
        )

        expect(screen.queryByRole('button', { name: /open eur account/i })).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
    })
})

/**
 * `?corridor=` is a user input like any other. A link minted for a corridor the
 * user has no rail for has to land somewhere true.
 */
describe('DepositAccountsFlow when a link names a corridor the user has no rail for', () => {
    it('lands an Argentine link on the list, which points at the Argentine flow', () => {
        render(
            <NextIntlClientProvider locale="en" messages={messages}>
                <NuqsTestingAdapter searchParams="?step=details&corridor=BANK_TRANSFER_AR">
                    <DepositAccountsFlow
                        corridors={['SEPA_EU']}
                        accounts={NONE}
                        gates={allGates()}
                        isLoading={false}
                        userName="Demo User"
                        onExit={() => {}}
                        onClaim={() => {}}
                        onResolveGate={() => {}}
                        onRetry={() => {}}
                        onContactSupport={() => {}}
                    />
                </NuqsTestingAdapter>
            </NextIntlClientProvider>
        )

        expect(
            screen.queryByText(messages.depositAccounts.details.unavailableTitle.replace('{currency}', 'ARS'))
        ).not.toBeInTheDocument()
        expect(screen.getByText(LIST.addTitle)).toBeInTheDocument()
        expect(bankRow('ars')).toBeInTheDocument()
    })
})

/**
 * The cursor shipped as `?screen=` and was renamed to `?step=`, the name every
 * other flow in the app uses. Links already minted must still land.
 */
describe('DepositAccountsFlow accepts the cursor by its old name', () => {
    it('opens the step a `?screen=` link asked for', () => {
        render(
            <NextIntlClientProvider locale="en" messages={messages}>
                <NuqsTestingAdapter searchParams="?screen=claim&corridor=SEPA_EU">
                    <DepositAccountsFlow
                        corridors={DEPOSIT_RAIL_ORDER}
                        accounts={NONE}
                        gates={allGates()}
                        userName="Demo User"
                        onExit={() => {}}
                        onClaim={() => {}}
                        onResolveGate={() => {}}
                        onRetry={() => {}}
                        onContactSupport={() => {}}
                    />
                </NuqsTestingAdapter>
            </NextIntlClientProvider>
        )
        expect(screen.getByRole('button', { name: /open eur account/i })).toBeInTheDocument()
    })
})

/**
 * Four catalogs ship this screen. A key that exists only in English reaches a
 * Spanish user as its own raw name.
 */
describe('the hub copy exists in every catalog', () => {
    const HUB_KEYS = [
        'addTitle',
        'heldTitle',
        'openTitle',
        'otherWaysTitle',
        'otherWaysBody',
        'notOfferedBody',
        'countriesTitle',
        'badgeNotOffered',
        'notOpenTitle',
        'notOpenBody',
        'railPausedTitle',
        'railPausedBody',
    ]

    it('es-419 and pt-BR carry every key the hub reads', () => {
        for (const catalog of [esMessages, ptMessages]) {
            const listCopy = (catalog as any).depositAccounts.list
            for (const key of HUB_KEYS) expect(listCopy[key]).toBeTruthy()
        }
    })
})

/*
 * TASK-24662: no residence is approved and the identity check holds no
 * address. The account is one step away, never "not available", and the
 * events say which corridor and state the user saw.
 */
describe('an account that waits for the home address', () => {
    const capture = (jest.requireMock('posthog-js') as { default: { capture: jest.Mock } }).default.capture
    const addressGate: GateState = {
        kind: 'fixable-rejection',
        userMessage: null,
        reason: { code: 'residence_unresolved', userMessage: '' },
        actionKey: 'sumsub:address_of_residence',
        nextAction: {
            key: 'sumsub:address_of_residence',
            kind: 'sumsub',
            purpose: 'residence_address_required',
            levelKey: 'address_of_residence',
        },
    }

    beforeEach(() => capture.mockClear())

    it('says Action needed, opens to the step, and reports the view once', () => {
        const onOpen = jest.fn()
        const { container, rerender } = list(false, {
            unavailable: { ACH_US: withheld('ACH_US', 'not-offered', 'address-required') },
            gates: { ...allGates(), ACH_US: addressGate },
            onOpen,
        })

        const row = rowOf(container, 'ACH_US') as HTMLElement
        expect(within(row).queryByText(LIST.badgeNotOffered)).not.toBeInTheDocument()
        fireEvent.click(row)
        expect(onOpen).toHaveBeenCalledWith('ACH_US')
        expect(screen.queryByTestId('closed-row-drawer')).not.toBeInTheDocument()

        rerender(<div />)
        expect(capture.mock.calls.filter(([event]) => event === 'deposit_account_address_step_viewed')).toEqual([
            ['deposit_account_address_step_viewed', { corridor: 'ACH_US', state: 'required' }],
        ])
    })

    it('says Under review while the address is checked, and the row still explains itself', () => {
        const onOpen = jest.fn()
        const { container } = list(false, {
            unavailable: { ACH_US: withheld('ACH_US', 'not-offered', 'address-in-review') },
            onOpen,
        })

        const row = rowOf(container, 'ACH_US') as HTMLElement
        fireEvent.click(row)
        expect(onOpen).toHaveBeenCalledWith('ACH_US')
        expect(capture).toHaveBeenCalledWith('deposit_account_address_step_viewed', {
            corridor: 'ACH_US',
            state: 'in_review',
        })
    })

    it('reports a refused answer the user sees as rejected', () => {
        list(false, {
            unavailable: { SEPA_EU: withheld('SEPA_EU', 'not-offered', 'address-required') },
            gates: {
                ...allGates(),
                SEPA_EU: {
                    ...addressGate,
                    nextAction: { ...addressGate.nextAction!, purpose: 'residence_address_rejected' },
                } as GateState,
            },
        })
        expect(capture).toHaveBeenCalledWith('deposit_account_address_step_rejected', { corridor: 'SEPA_EU' })
    })

    it('keeps a residence the backend refuses Not available', () => {
        list(false, {
            unavailable: { ACH_US: withheld('ACH_US', 'not-offered', 'residence-restricted') },
        })
        expect(capture).not.toHaveBeenCalledWith('deposit_account_address_step_viewed', expect.anything())
    })
})

/*
 * The owner, 25 Nov (Release 170.2): behind Add money's one "Bank transfer" row nobody meets a dead
 * "Limit reached" row where a one-time transfer exists. A row the account limit holds gives that transfer,
 * as the country list does (`useDepositCountryRouting`). Only a corridor with no transfer at all keeps the
 * limit and its explanation.
 */
describe('Add money at the account limit', () => {
    const atLimit = (onOpen = jest.fn()) =>
        list(false, {
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), SPEI_MX: heldAccount('SPEI_MX') },
            accountLimit: 2,
            claimable: { ACH_US: offered('ACH_US', 'account-limit') },
            gates: corridorRecord<GateState>((corridor) =>
                corridor === 'ACH_US' ? READY : { kind: 'needs-enrollment' }
            ),
            onOpen,
        })

    it('gives the one-time transfer for a row the backend holds at the limit, with no limit badge', () => {
        const onOpen = jest.fn()
        const { container } = atLimit(onOpen)
        unfoldOpenAccounts()

        expect(rowOf(container, 'ACH_US')).toHaveTextContent(LIST.oneTimeTransfer)
        fireEvent.click(rowOf(container, 'ACH_US') as HTMLElement)
        expect(mockPush).toHaveBeenCalledWith(withReturnTo('/add-money/usa/bank', HUB_RETURN))
        expect(onOpen).not.toHaveBeenCalled()
        expect(screen.queryByTestId('closed-row-drawer')).not.toBeInTheDocument()
    })

    it('gives the one-time transfer where the limit comes first, before another block', () => {
        const { container } = atLimit()
        unfoldOpenAccounts()

        expect(rowOf(container, 'FASTER_PAYMENTS_GB')).toHaveTextContent(LIST.oneTimeTransfer)
        expect(rowOf(container, 'FASTER_PAYMENTS_GB')).not.toHaveTextContent(LIST.partnerHeld)
        fireEvent.click(rowOf(container, 'FASTER_PAYMENTS_GB') as HTMLElement)
        expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/add-money\/[a-z-]+\/bank\?returnTo=/))
    })

    it('keeps the limit and its explanation where the corridor has no transfer at all', () => {
        const { container } = atLimit()
        unfoldOpenAccounts()

        fireEvent.click(rowOf(container, 'BANK_TRANSFER_CO') as HTMLElement)
        expect(mockPush).not.toHaveBeenCalled()
        expect(drawer().getByText('2 accounts already open')).toBeInTheDocument()
    })

    // the transfer rides the same rail, so a residence that closes the account closes it too
    it('never gives the transfer on a rail the residence closes', () => {
        const { container } = list(false, {
            accounts: { ...NONE, SEPA_EU: heldAccount('SEPA_EU'), SPEI_MX: heldAccount('SPEI_MX') },
            accountLimit: 2,
            unavailable: { ACH_US: withheld('ACH_US', 'not-offered', 'residence-restricted') },
        })
        unfoldOpenAccounts()

        expect(rowOf(container, 'ACH_US')).not.toHaveTextContent(LIST.oneTimeTransfer)
        fireEvent.click(rowOf(container, 'ACH_US') as HTMLElement)
        expect(mockPush).not.toHaveBeenCalled()
    })
})

/*
 * The owner, 25 Nov (Release 170.2): ARS leads the Add list for a resident of Argentina, so the bank list
 * behind its "Bank transfer" row does not offer pesos a second time.
 */
describe('the peso row where ARS leads the Add list', () => {
    it('leaves ARS out of the other ways on Add money, and keeps every other bank row', () => {
        mockArsLeads = true
        list(false)

        expect(screen.queryByTestId('bank-row-ars')).not.toBeInTheDocument()
        expect(bankRow('brl')).toBeInTheDocument()
    })

    it('keeps ARS where the Add list does not lead with it', () => {
        list(false)

        expect(bankRow('ars')).toBeInTheDocument()
    })

    it('keeps ARS on the Bank account page, which lists every way money moves', () => {
        mockArsLeads = true
        list(false, { presentation: 'bank-account' })

        expect(bankRow('ars')).toBeInTheDocument()
    })
})
