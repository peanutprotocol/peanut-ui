import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { withNuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import type { ReactNode } from 'react'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { DEPOSIT_RAIL_ORDER } from '@/features/deposit-accounts/rails'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import type { GateState } from '@/utils/capability-gate'
import type { AddMoneyPickerMethod } from '@/features/add-money/addMoneyMethods'
import { isCapacitor } from '@/utils/capacitor'
import { readStoredValue, writeStoredValue } from '@/utils/safe-storage'
import { CardAcquisitionScreen } from '../components/CardAcquisitionScreen'
import { cardOpenBankKey } from '../cardAddMoney'

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isCapacitor: jest.fn(),
}))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }))
// key passthrough; values follow in brackets so the amounts a line carries are asserted
jest.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, unknown>) =>
        values ? `${key}(${Object.values(values).join('|')})` : key,
    useFormatter: () => ({ list: (items: string[]) => items.join(' or ') }),
}))
jest.mock('framer-motion', () => ({ useReducedMotion: () => true }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title, onPrev, hideBackBtn }: { title?: string; onPrev?: () => void; hideBackBtn?: boolean }) => (
        <div>
            {title && <span>{title}</span>}
            {onPrev && !hideBackBtn && <button onClick={onPrev}>back</button>}
        </div>
    ),
}))
jest.mock('@/components/Card/share-asset/ScaledPixelatedCardFace', () => ({ ScaledPixelatedCardFace: () => null }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({
    __esModule: true,
    default: ({ url }: { url: string }) => <div data-testid="qr">{url}</div>,
}))
let identityStatus: string | undefined
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'u1' }, identityVerification: { status: identityStatus } } }),
}))
// undefined: the wallet has not resolved its address yet
let mockWalletAddress: string | undefined = '0xwallet'
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ address: mockWalletAddress }) }))
// the ID check the drawer's Verify opens has its own test (useIdentityCheckStart.returnTo)
const mockIdCheck = jest.fn<void, [{ source: string; returnTo: () => string }]>()
const idCheckOpened = () => mockIdCheck.mock.calls.at(-1)?.[0]
jest.mock('@/features/add-money/drawer/DrawerIdentityCheck', () => ({
    DrawerIdentityCheck: (props: { source: string; returnTo: () => string }) => {
        mockIdCheck(props)
        return null
    },
}))
jest.mock('@/hooks/useBridgeProviderId', () => ({ useBridgeProviderId: () => null }))

const mockCreateDepositAddress = jest.fn()
const mockMarkFundingPending = jest.fn(async () => undefined)
jest.mock('@/services/card', () => ({ cardApi: { markFundingPending: () => mockMarkFundingPending() } }))
const mockSentry = jest.fn()
jest.mock('@sentry/nextjs', () => ({ captureException: (...args: unknown[]) => mockSentry(...args) }))
jest.mock('@/services/rhino', () => ({
    rhinoApi: { createDepositAddress: (...args: unknown[]) => mockCreateDepositAddress(...args) },
}))

// the Rhino status poll: the test drives its status and the success callback
let pollStatus: 'not_started' | 'loading' | 'failed' | 'completed' = 'not_started'
let pollOnSuccess: ((amount: number) => void) | undefined
// as the real hook: a successful clear leaves the address "not started"
const mockResetStatus = jest.fn(async () => {
    pollStatus = 'not_started'
})
jest.mock('@/components/AddMoney/hooks/useCryptoDepositPolling', () => ({
    useCryptoDepositPolling: (_address: string | undefined, onSuccess: (amount: number) => void) => {
        pollOnSuccess = onSuccess
        return {
            status: pollStatus,
            resetStatus: mockResetStatus,
            isResetting: false,
            isStatusRead: true,
            statusError: false,
            refetchStatus: jest.fn(),
        }
    },
}))

const gates = (kind: GateState['kind'], overrides: Partial<Record<DepositCorridor, GateState>> = {}) =>
    Object.fromEntries(
        DEPOSIT_RAIL_ORDER.map((corridor) => [corridor, overrides[corridor] ?? ({ kind } as GateState)])
    ) as Record<DepositCorridor, GateState>
const noneReady = { account: [] as string[], transfer: [] as string[], pix: [] as string[], ars: [] as string[] }
let readiness = {
    isLoading: false,
    residenceIso2s: ['US'] as string[],
    ready: noneReady,
    topUpGates: gates('blocked-rejection'),
    pickerMethods: ['bank', 'crypto'] as AddMoneyPickerMethod[],
}
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({ useAddMoneyReadiness: () => readiness }))

const ACH_ACCOUNT = {
    railId: 'bridge:usd:ach',
    status: 'active',
    matching: { nameOnAccount: 'user', sender: 'anyone' },
    instructions: {
        bankName: 'Lead Bank',
        accountNumber: '900123456789',
        routingNumber: '101019644',
        paymentRails: ['ach_push'],
    },
}
let depositAccounts: Record<string, unknown> = { ACH_US: ACH_ACCOUNT }
const mockClaim = jest.fn()
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    DEPOSIT_ACCOUNTS_QUERY_KEY: ['deposit-accounts'],
    useDepositAccounts: () => ({ accounts: depositAccounts, isLoading: false, isError: false, claim: mockClaim }),
}))
// the deposit view's fresh balance read (its own tests cover the deposit arithmetic)
let mockLive = 2.5
let mockLiveFails = false
const mockLiveReads = jest.fn()
jest.mock('@/features/add-money/drawer/readLiveSpendableUsd', () => ({
    canReadLiveSpendable: (address: string | undefined) => !!address,
    readLiveSpendableUsd: async () => {
        mockLiveReads()
        if (mockLiveFails) throw new Error('read failed')
        return mockLive
    },
}))
// account-currency units per dollar from the client rate feed; 0 is the hook's "no rate"
let usdRate = 0.92
let rateLoading = false
const mockRateArgs = jest.fn()
jest.mock('@/hooks/useExchangeRate', () => ({
    useExchangeRate: (args: unknown) => {
        mockRateArgs(args)
        return { exchangeRate: usdRate, isLoading: rateLoading, isError: usdRate === 0 }
    },
}))

beforeAll(() => {
    window.matchMedia =
        window.matchMedia ||
        ((query: string) =>
            ({
                matches: false,
                media: query,
                addEventListener: () => {},
                removeEventListener: () => {},
                addListener: () => {},
                removeListener: () => {},
                dispatchEvent: () => false,
                onchange: null,
            }) as MediaQueryList)
})

beforeEach(() => {
    jest.mocked(isCapacitor).mockReturnValue(false)
    mockLive = 2.5
    mockLiveFails = false
    mockWalletAddress = '0xwallet'
    mockLiveReads.mockClear()
    jest.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    pollStatus = 'not_started'
    identityStatus = undefined
    pollOnSuccess = undefined
    readiness = {
        isLoading: false,
        residenceIso2s: ['US'],
        ready: noneReady,
        topUpGates: gates('blocked-rejection'),
        pickerMethods: ['bank', 'crypto'],
    }
    depositAccounts = { ACH_US: ACH_ACCOUNT }
    usdRate = 0.92
    mockCreateDepositAddress.mockResolvedValue({
        depositAddress: '0xdeposit',
        minDepositLimitUsd: 5,
        maxDepositLimitUsd: 10000,
    })
})

const props = {
    userId: 'alice',
    eligible: true,
    funded: false,
    fundingRequired: false,
    spendableUsd: 2.5,
    onApply: jest.fn(),
    onPrev: jest.fn(),
}

function renderFunding(overrides: Partial<typeof props> = {}, searchParams = '?card_step=funding') {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const urlUpdates: UrlUpdateEvent[] = []
    const Nuqs = withNuqsTestingAdapter({
        searchParams,
        hasMemory: true,
        onUrlUpdate: (event) => urlUpdates.push(event),
    })
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
            <ToastProvider>
                <Nuqs>{children}</Nuqs>
            </ToastProvider>
        </QueryClientProvider>
    )
    const view = render(<CardAcquisitionScreen {...props} {...overrides} />, { wrapper })
    return {
        ...view,
        queryClient,
        urlUpdates,
        rerenderWith: (next: Partial<typeof props>) =>
            view.rerender(<CardAcquisitionScreen {...props} {...overrides} {...next} />),
    }
}

const drawer = () => screen.getByTestId('card-add-money-drawer')
const drawerEvents = () =>
    mockCapture.mock.calls.filter(
        ([name]) =>
            typeof name === 'string' &&
            name.startsWith('card_gate_') &&
            name !== ANALYTICS_EVENTS.CARD_GATE_STEP_VIEWED &&
            name !== ANALYTICS_EVENTS.CARD_GATE_ADD_FUNDS_TAPPED
    )

describe('funding step', () => {
    it('names the gap when the balance is known, and keeps the plain body while it loads', () => {
        const { rerenderWith } = renderFunding()
        expect(screen.getByText('fundingBodyGap($10|$2.50|$7.50)')).toBeInTheDocument()
        rerenderWith({ spendableUsd: undefined })
        expect(screen.getByText('fundingBody')).toBeInTheDocument()
    })

    // kush on ui#4312: the note is a callout under the method rows, not text at the top or above the CTA
    it('shows the gap as one callout under the rows, and the transfer note takes its place', async () => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        renderFunding()
        const rows = () => screen.getByTestId('card-add-money-crypto')
        expect(screen.getByTestId('card-add-money-gap').previousElementSibling).toContainElement(rows())
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        fireEvent.click(within(drawer()).getByText('sentTransfer'))
        expect((await screen.findByTestId('card-add-money-bank-sent')).previousElementSibling).toContainElement(rows())
        expect(screen.queryByTestId('card-add-money-gap')).not.toBeInTheDocument()
    })

    it('shows a balance and a gap that add up to the minimum (0.29 * 100 is 28.999…)', () => {
        renderFunding({ spendableUsd: 0.29 })
        expect(screen.getByText('fundingBodyGap($10|$0.29|$9.71)')).toBeInTheDocument()
    })

    it.each([
        ['card-add-money-crypto', 'crypto', 'networks'],
        ['card-add-money-bank', 'bank', 'details'],
    ])('opens the drawer in place from %s, without leaving the page', (testId, method, view) => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        renderFunding()
        fireEvent.click(screen.getByTestId(testId))
        expect(drawer()).toBeInTheDocument()
        // crypto opens on the gap; the one held account opens on its own name, with the amount in the body
        expect(within(drawer()).getByText(method === 'crypto' ? 'title' : /^details\.heading\(USD/)).toBeInTheDocument()
        expect(mockPush).not.toHaveBeenCalled()
        expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.CARD_GATE_ADD_FUNDS_TAPPED, {
            step: 'funding',
            method,
            funded: false,
        })
        expect(drawerEvents()).toEqual([['card_gate_add_money_drawer_opened', { method, view }]])
    })

    it('goes straight to the one bank page with the gap and the way back', () => {
        readiness = {
            ...readiness,
            residenceIso2s: ['AR'],
            ready: { ...noneReady, ars: ['ARS'] },
            pickerMethods: ['ars', 'bank', 'crypto'],
        }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
        expect(mockPush).toHaveBeenCalledWith(
            '/add-money/argentina/manteca?step=inputAmount&amount=7.50&currency=USD&returnTo=%2Fcard%3Fcard_step%3Dfunding'
        )
        expect(drawerEvents()).toEqual([
            ['card_gate_add_money_rail_picked', { corridor: 'BANK_TRANSFER_AR', kind: 'page' }],
        ])
    })
})

// Release 171 journey (card-add-10-links-to-deposit): "Add money" on the step before the $10 step lands
// on the deposit details, not on a choice of methods
describe('"Add money" before the $10 step', () => {
    const tappedAddMoney = () => writeStoredValue(cardOpenBankKey(props.userId), '1', 'sessionStorage')

    it.each([
        ['pix_br', '/add-money/pix?'],
        ['bank_transfer_ar', '/add-money?country=argentina&view=manteca&step=inputAmount&amount=7.50&currency=USD&'],
        ['faster_payments_gb', '/add-money?country=united-kingdom&view=bank&'],
        ['sepa_eu', '/add-money?country=germany&view=bank&'],
        ['ach_us', '/add-money?country=usa&view=bank&amount=7.50&'],
        ['automatic Pix shortcut', '/add-money/pix?'],
    ])('commits the funding URL before navigating to the native %s page', async (rail, href) => {
        jest.mocked(isCapacitor).mockReturnValue(true)
        const shortcut = rail === 'automatic Pix shortcut'
        readiness = {
            ...readiness,
            ready: { ...noneReady, transfer: shortcut ? [] : ['USD', 'EUR', 'GBP'] },
            pickerMethods: shortcut ? ['pix', 'bank', 'crypto'] : ['pix', 'ars', 'bank', 'crypto'],
        }
        const { urlUpdates } = renderFunding({}, '?card_step=available')
        let origin: string | undefined
        mockPush.mockImplementationOnce(() => {
            origin = urlUpdates.at(-1)?.queryString
        })
        fireEvent.click(screen.getByText('addFunds'))
        if (!shortcut) {
            // Tap as soon as the row exists. Always awaiting findBy would let a pending history write win.
            const row = `card-add-money-rail-${rail}`
            fireEvent.click(screen.queryByTestId(row) ?? (await screen.findByTestId(row)))
        }
        await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1))
        expect(origin).toBe('?card_step=funding')
        expect(mockPush).toHaveBeenCalledWith(`${href}returnTo=%2Fcard%3Fcard_step%3Dfunding`)
    })

    it('opens the one held account details from the milestone tap, reported once', async () => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        renderFunding({}, '?card_step=available')
        fireEvent.click(screen.getByText('addFunds'))
        expect(await screen.findByTestId('card-add-money-bank-details')).toHaveTextContent('900123456789')
        expect(mockCapture.mock.calls.filter(([name]) => name === ANALYTICS_EVENTS.CARD_GATE_ADD_FUNDS_TAPPED)).toEqual(
            [[ANALYTICS_EVENTS.CARD_GATE_ADD_FUNDS_TAPPED, { step: 'available', funded: false, method: null }]]
        )
        expect(readStoredValue(cardOpenBankKey(props.userId), 'sessionStorage')).toBeNull()
    })

    it('goes straight to the one bank page with the gap', () => {
        readiness = {
            ...readiness,
            residenceIso2s: ['AR'],
            ready: { ...noneReady, ars: ['ARS'] },
            pickerMethods: ['ars', 'bank', 'crypto'],
        }
        tappedAddMoney()
        renderFunding()
        expect(mockPush).toHaveBeenCalledWith(
            '/add-money/argentina/manteca?step=inputAmount&amount=7.50&currency=USD&returnTo=%2Fcard%3Fcard_step%3Dfunding'
        )
    })

    it('opens once: coming back to the step shows the step itself', () => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        tappedAddMoney()
        const first = renderFunding()
        expect(drawer()).toBeInTheDocument()
        first.unmount()
        renderFunding()
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
        expect(screen.getByTestId('card-add-money-bank')).toBeInTheDocument()
    })

    it('waits for the bank plan, then opens it', () => {
        readiness = { ...readiness, isLoading: true, ready: { ...noneReady, account: ['USD'] } }
        tappedAddMoney()
        const { rerenderWith } = renderFunding()
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
        readiness = { ...readiness, isLoading: false }
        rerenderWith({})
        expect(within(drawer()).getByTestId('card-add-money-bank-details')).toBeInTheDocument()
    })

    // chip on ui#4359: a step left before the plan loads must not open the bank on a later visit
    it('drops the tap with a step left before the plan loads', () => {
        readiness = { ...readiness, isLoading: true, ready: { ...noneReady, account: ['USD'] } }
        tappedAddMoney()
        const first = renderFunding()
        expect(readStoredValue(cardOpenBankKey(props.userId), 'sessionStorage')).toBeNull()
        first.unmount()
        readiness = { ...readiness, isLoading: false }
        renderFunding()
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
    })

    it('leaves the step to show a bank the user cannot use yet', () => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'needs-identity' } }) }
        tappedAddMoney()
        renderFunding()
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
        expect(screen.getByTestId('card-add-money-gap')).toBeInTheDocument()
    })
})

describe('bank views', () => {
    it('shows the held account details at once when it is the only way', () => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        const details = within(drawer()).getByTestId('card-add-money-bank-details')
        // the drawer title already names the dollar gap, so a dollar account repeats no amount
        expect(within(details).queryByText(/amountToSend|sendAbout|sendInCurrency/)).not.toBeInTheDocument()
        expect(within(details).getByText('900123456789')).toBeInTheDocument()
        expect(within(details).getByText('101019644')).toBeInTheDocument()
        // arrival and fee read once, behind the same toggle as on the details screen
        expect(within(details).queryByText('fees.free')).not.toBeInTheDocument()
        fireEvent.click(within(details).getByText('details.termsToggle'))
        expect(within(details).getByText('fees.free')).toBeInTheDocument()
        expect(within(details).getByText('corridors.ACH_US.arrivalRow')).toBeInTheDocument()
        // the details are the root: no way back to a list of one
        expect(within(drawer()).queryByText('back')).not.toBeInTheDocument()

        fireEvent.click(within(details).getByText('moreWays'))
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fcard%3Fcard_step%3Dfunding')
    })

    it('lists two or more ways; an account opens its details, a page row leaves with the gap', () => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'], transfer: ['EUR'] } }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        expect(drawerEvents()).toEqual([['card_gate_add_money_drawer_opened', { method: 'bank', view: 'rows' }]])
        fireEvent.click(within(drawer()).getByTestId('card-add-money-rail-ach_us'))
        expect(within(drawer()).getByTestId('card-add-money-bank-details')).toBeInTheDocument()
        fireEvent.click(within(drawer()).getByText('back'))
        fireEvent.click(within(drawer()).getByTestId('card-add-money-rail-sepa_eu'))
        // a EUR transfer takes its amount in euros, so the dollar gap is not prefilled
        expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/add-money\/[a-z-]+\/bank\?returnTo=%2Fcard/))
        expect(drawerEvents()).toEqual([
            ['card_gate_add_money_drawer_opened', { method: 'bank', view: 'rows' }],
            ['card_gate_add_money_rail_picked', { corridor: 'ACH_US', kind: 'account' }],
            ['card_gate_add_money_rail_picked', { corridor: 'SEPA_EU', kind: 'page' }],
        ])
    })

    const SEPA_ACCOUNT = {
        railId: 'bridge:eur:sepa',
        status: 'active',
        matching: { nameOnAccount: 'user', sender: 'anyone' },
        instructions: { iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', paymentRails: ['sepa'] },
    }
    const openOnlyAccount = (currency: string) => {
        readiness = { ...readiness, ready: { ...noneReady, account: [currency] } }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        return within(drawer()).getByTestId('card-add-money-bank-details')
    }

    it('asks for about the gap in euros on a euro account, rounded up, at the client rate', async () => {
        readiness = { ...readiness, residenceIso2s: ['DE'] }
        depositAccounts = { SEPA_EU: SEPA_ACCOUNT }
        const details = openOnlyAccount('EUR')
        // $7.50 at 0.92 is €6.90, rounded up to a whole euro so a moving rate does not land short
        expect(await within(details).findByText('sendAbout(€8)')).toBeInTheDocument()
        expect(within(details).getByText('DE89370400440532013000')).toBeInTheDocument()
        // a deposit pays the buy side, never the withdrawal rate with its margin (TASK-25700)
        expect(mockRateArgs).toHaveBeenCalledWith(
            expect.objectContaining({ sourceCurrency: 'USD', destinationCurrency: 'EUR', side: 'buy' })
        )
    })

    it('names no euro amount when there is no rate', async () => {
        usdRate = 0
        readiness = { ...readiness, residenceIso2s: ['DE'] }
        depositAccounts = { SEPA_EU: SEPA_ACCOUNT }
        const details = openOnlyAccount('EUR')
        expect(await within(details).findByText('sendInCurrency(EUR)')).toBeInTheDocument()
        expect(within(details).queryByText(/\$7\.50|€/)).not.toBeInTheDocument()
    })

    it('says beside the numbers that only the holder can pay in', () => {
        depositAccounts = {
            ACH_US: { ...ACH_ACCOUNT, matching: { nameOnAccount: 'user', sender: 'own-name-only' } },
        }
        const details = openOnlyAccount('USD')
        expect(within(details).getByText(/^payers\.onlyYou\b/)).toBeInTheDocument()
    })

    it('shows the skeleton while the account opens, with no "sent" to tap yet', () => {
        depositAccounts = { ACH_US: { ...ACH_ACCOUNT, status: 'provisioning', instructions: undefined } }
        const details = openOnlyAccount('USD')
        expect(within(details).getByTestId('deposit-details-skeleton')).toBeInTheDocument()
        expect(within(details).getByText('details.provisioning')).toBeInTheDocument()
        expect(within(details).queryByText('sentTransfer')).not.toBeInTheDocument()
        expect(within(details).getByText('moreWays')).toBeInTheDocument()
    })

    it('says revoked details no longer work, and offers only the other ways', () => {
        depositAccounts = { ACH_US: { ...ACH_ACCOUNT, status: 'revoked' } }
        const details = openOnlyAccount('USD')
        expect(within(details).getByText('details.revokedTitle(USD)')).toBeInTheDocument()
        expect(within(details).getByText('details.revokedBody')).toBeInTheDocument()
        expect(within(details).queryByText('900123456789')).not.toBeInTheDocument()
        expect(within(details).queryByText('sentTransfer')).not.toBeInTheDocument()
        fireEvent.click(within(details).getByText('moreWays'))
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fcard%3Fcard_step%3Dfunding')
    })

    it('says the account could not open after the wait, and retries the claim', () => {
        depositAccounts = {
            ACH_US: { ...ACH_ACCOUNT, status: 'provisioning', instructions: undefined, timedOut: true },
        }
        const details = openOnlyAccount('USD')
        expect(within(details).getByText('details.timedOutTitle(USD)')).toBeInTheDocument()
        expect(within(details).getByText('details.timedOutBody')).toBeInTheDocument()
        expect(within(details).queryByTestId('deposit-details-skeleton')).not.toBeInTheDocument()
        fireEvent.click(within(details).getByText('details.timedOutRetry'))
        expect(mockClaim).toHaveBeenCalledWith('ACH_US')
        expect(within(details).getByText('moreWays')).toBeInTheDocument()
    })

    it('says the details are not ready when the account is missing, not a blank card', () => {
        depositAccounts = {}
        const details = openOnlyAccount('USD')
        expect(within(details).getByText('details.unavailableTitle(USD)')).toBeInTheDocument()
        expect(within(details).queryByText('sentTransfer')).not.toBeInTheDocument()
        expect(within(details).getByText('moreWays')).toBeInTheDocument()
    })

    // Kush (2026-11-26): a bank the user cannot use now is a disabled row with its badge, and no drawer
    it.each([
        ['being set up', { kind: 'pending' as const }, undefined, 'verification.status.gettingReady'],
        [
            'reviewed by the bank partner',
            { kind: 'waiting-on-provider' as const, userMessage: null },
            undefined,
            'depositAccounts.list.badgeUnderReview',
        ],
        [
            'waiting on the identity check',
            { kind: 'needs-identity' as const },
            'processing',
            'depositAccounts.list.badgeUnderReview',
        ],
    ])('disables a bank row %s: badge kept, no chevron, no drawer', (_label, gate, identity, badge) => {
        if (identity) identityStatus = identity
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: gate }) }
        renderFunding()
        const row = screen.getByTestId('card-add-money-bank')
        expect(row).toHaveAttribute('aria-disabled', 'true')
        expect(within(row).getByText(badge)).toBeInTheDocument()
        expect(row.querySelector('.lucide-chevron-right')).toBeNull()
        fireEvent.click(row)
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
        expect(mockPush).not.toHaveBeenCalled()
        // crypto stays the way to add money now
        expect(screen.getByTestId('card-add-money-crypto')).not.toHaveAttribute('aria-disabled')
    })

    it('sends an unverified user to verify, named as the card entry', () => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'needs-identity' } }) }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        const status = within(drawer()).getByTestId('card-add-money-status-not-verified')
        expect(within(status).getByText('notVerifiedTitle')).toBeInTheDocument()
        expect(within(status).getByTestId('card-add-money-use-crypto')).toBeInTheDocument()
        fireEvent.click(within(status).getByTestId('card-add-money-verify'))
        // the one ID-check start, not a straight /verify: outside its rollout /verify sends the user to /home
        expect(mockPush).not.toHaveBeenCalled()
        expect(idCheckOpened()?.source).toBe('card')
        // option B: the check ends back on this step
        expect(idCheckOpened()?.returnTo()).toBe('/card?card_step=funding')
        // the drawer closes, so the start modal never opens under it
        expect(drawerEvents()).toEqual([
            ['card_gate_add_money_drawer_opened', { method: 'bank', view: 'not_verified' }],
            ['card_gate_add_money_verify_tapped', {}],
            ['card_gate_add_money_drawer_closed', { method: 'bank', view: 'not_verified' }],
        ])
    })

    it('sends a user with one step left to the bank page, with the way back', () => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'needs-enrollment' } }) }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        const status = within(drawer()).getByTestId('card-add-money-status-finish-setup')
        fireEvent.click(within(status).getByText('continue'))
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fcard%3Fcard_step%3Dfunding')
    })
})

describe('crypto views', () => {
    async function openAddress(network: 'evm' | 'sol' | 'tron' = 'tron', overrides: Partial<typeof props> = {}) {
        mockLive = overrides.spendableUsd ?? props.spendableUsd
        const view = renderFunding(overrides)
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        expect(within(drawer()).getByText('pickNetwork')).toBeInTheDocument()
        fireEvent.click(within(drawer()).getByTestId(`choose-network-${network}`))
        await waitFor(() => expect(within(drawer()).getByTestId('card-add-money-address')).toBeInTheDocument())
        return view
    }

    it('shows the address for the picked network and asks for the gap', async () => {
        mockCreateDepositAddress.mockResolvedValue({
            depositAddress: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
            minDepositLimitUsd: 1,
        })
        await openAddress('tron')
        const address = within(drawer()).getByTestId('card-add-money-address')
        // the address card /add-money/crypto shows: Tron's own label, the whole address
        expect(within(address).getByText('depositAddress')).toBeInTheDocument()
        expect(within(address).getByTestId('deposit-address')).toHaveTextContent('TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE')
        expect(within(address).getByTestId('qr')).toHaveTextContent('TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE')
        expect(within(address).getByTestId('card-add-money-ask')).toHaveTextContent('sendAsk($7.50)')
        expect(within(address).queryByText(/raisedToMinimum/)).not.toBeInTheDocument()
        expect(within(address).getByText('waiting')).toBeInTheDocument()
        expect(mockCreateDepositAddress).toHaveBeenCalledWith('0xwallet', 'TRON', 'u1')
        expect(drawerEvents()).toEqual([
            ['card_gate_add_money_drawer_opened', { method: 'crypto', view: 'networks' }],
            ['card_gate_add_money_network_picked', { network: 'TRON' }],
        ])
    })

    it('raises the ask to the network minimum and says where the extra goes', async () => {
        await openAddress('evm', { spendableUsd: 8 })
        const ask = within(drawer()).getByTestId('card-add-money-ask')
        expect(ask).toHaveTextContent('sendAsk($5)')
        expect(ask).toHaveTextContent('raisedToMinimum(evmNetworks|$5|$3)')
    })

    it('goes back from the address to the network list', async () => {
        await openAddress('sol')
        fireEvent.click(within(drawer()).getByText('back'))
        expect(within(drawer()).getByTestId('choose-network-sol')).toBeInTheDocument()
    })

    it('holds a completed outcome found at open, and does not clear it before it lands', async () => {
        pollStatus = 'completed'
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        fireEvent.click(within(drawer()).getByTestId('choose-network-tron'))
        await waitFor(() => expect(within(drawer()).getByTestId('card-add-money-processing')).toBeInTheDocument())
        expect(within(drawer()).queryByTestId('qr')).not.toBeInTheDocument()
        expect(mockResetStatus).not.toHaveBeenCalled()
    })

    it('keeps a deposit already on its way and shows it processing', async () => {
        pollStatus = 'loading'
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        fireEvent.click(within(drawer()).getByTestId('choose-network-tron'))
        await waitFor(() => expect(within(drawer()).getByTestId('card-add-money-processing')).toBeInTheDocument())
        expect(within(drawer()).queryByTestId('qr')).not.toBeInTheDocument()
        expect(mockResetStatus).not.toHaveBeenCalled()
    })

    it('sends the deposit event the add-money crypto page sends', async () => {
        await openAddress('tron')
        await act(async () => pollOnSuccess?.(7.5))
        expect(mockCapture).toHaveBeenCalledWith(
            ANALYTICS_EVENTS.DEPOSIT_COMPLETED,
            expect.objectContaining({ amount: 7.5, chain_type: 'TRON', method_type: 'crypto' })
        )
    })

    it('lists the EVM chains the address works on', async () => {
        await openAddress('evm')
        expect(within(drawer()).getByText('supportedEvmNetworks')).toBeInTheDocument()
    })

    it('offers a retry when the market moved', async () => {
        const { rerenderWith } = await openAddress('evm')
        pollStatus = 'failed'
        rerenderWith({})
        expect(within(drawer()).getByText('marketMovedTitle')).toBeInTheDocument()
        fireEvent.click(within(drawer()).getByText('tryAgain'))
        expect(mockResetStatus).toHaveBeenCalled()
    })

    it('explains an address that could not be prepared and retries it', async () => {
        mockCreateDepositAddress.mockRejectedValueOnce(new Error('down'))
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        fireEvent.click(within(drawer()).getByTestId('choose-network-evm'))
        await waitFor(() => expect(within(drawer()).getByText('addressErrorTitle')).toBeInTheDocument())
        fireEvent.click(within(drawer()).getByText('retry'))
        await waitFor(() => expect(within(drawer()).getByTestId('card-add-money-address')).toBeInTheDocument())
    })
})

describe('funded while the drawer is open', () => {
    it('closes the drawer, moves to the application and reports the drawer as the path', async () => {
        const { rerenderWith, urlUpdates } = renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        expect(drawer()).toBeInTheDocument()
        rerenderWith({ funded: true, spendableUsd: 10 })
        await waitFor(() => expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument())
        expect(urlUpdates.at(-1)?.queryString).toBe('?card_step=entry')
        expect(drawerEvents()).toEqual([
            ['card_gate_add_money_drawer_opened', { method: 'crypto', view: 'networks' }],
            ['card_gate_came_back_funded', { in_drawer: true, method: 'crypto' }],
        ])
    })

    it('reports a funding that came another way once, with no drawer open', () => {
        const { rerenderWith, urlUpdates } = renderFunding()
        rerenderWith({ funded: true, spendableUsd: 12 })
        rerenderWith({ funded: true, spendableUsd: 13 })
        expect(urlUpdates).toEqual([])
        expect(drawerEvents()).toEqual([['card_gate_came_back_funded', { in_drawer: false, method: null }]])
    })

    it('keeps a funded user in the drawer they opened', () => {
        renderFunding({ funded: true, spendableUsd: 12 })
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        expect(drawer()).toBeInTheDocument()
    })

    it('reports a funding that came another way after the step remounts', () => {
        const first = renderFunding()
        first.unmount()
        renderFunding({ funded: true, spendableUsd: 12 })
        expect(drawerEvents()).toContainEqual(['card_gate_came_back_funded', { in_drawer: false, method: null }])
    })

    it('reports a dismissed drawer with the view it showed', () => {
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        fireEvent.keyDown(drawer(), { key: 'Escape' })
        expect(drawerEvents()).toEqual([
            ['card_gate_add_money_drawer_opened', { method: 'crypto', view: 'networks' }],
            ['card_gate_add_money_drawer_closed', { method: 'crypto', view: 'networks' }],
        ])
    })
})

// fix round 1 (laptop verification of #4279): one amount, one heading, no dead ends
let mockBankingRestricted = false
const mockOpenSupport = jest.fn()
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: mockBankingRestricted, card: false }),
}))
// whether the residence tier lists loaded: a residence rule is known only then (or from the server)
let mockSetsSettled = true
jest.mock('@/hooks/useResidenceRestrictionSets', () => ({
    useResidenceRestrictionSetsWithStatus: () => ({ sets: null, settled: mockSetsSettled }),
}))
jest.mock('@/context/ModalsContext', () => ({
    ...jest.requireActual('@/context/ModalsContext'),
    useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }),
}))

describe('one amount, one heading, no dead ends', () => {
    beforeEach(() => {
        mockBankingRestricted = false
        mockSetsSettled = true
    })

    it('keeps one title with no amount, so it never disagrees with a raised ask', async () => {
        mockCreateDepositAddress.mockResolvedValue({
            depositAddress: '0xdeposit',
            minDepositLimitUsd: 10,
            maxDepositLimitUsd: 10000,
        })
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        fireEvent.click(within(drawer()).getByTestId('choose-network-evm'))
        await within(drawer()).findByTestId('card-add-money-address')
        // the visible title and its screen-reader twin
        expect(within(drawer()).getAllByText('title').length).toBeGreaterThan(0)
        expect(within(drawer()).queryByText(/^title\(/)).not.toBeInTheDocument()
        expect(within(drawer()).getByTestId('card-add-money-ask')).toHaveTextContent('sendAsk($10)')
    })

    it('keeps the one drawer title over a status view, which names itself in body text', () => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'needs-identity' } }) }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        within(drawer()).getByTestId('card-add-money-status-not-verified')
        // the drawer's one title stays; the status is not a second heading
        expect(
            within(drawer())
                .getAllByText('title')
                .some((el) => !el.classList.contains('sr-only'))
        ).toBe(true)
        const status = within(drawer()).getByTestId('card-add-money-status-not-verified')
        expect(status.querySelector('[class*="text-heading"]')).toBeNull()
    })

    it('offers crypto as the tertiary link beside Verify identity, and comes back to the status', () => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'needs-identity' } }) }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        const crypto = within(drawer()).getByTestId('card-add-money-use-crypto')
        expect(crypto).toHaveTextContent('useCryptoInstead')
        fireEvent.click(crypto)
        expect(within(drawer()).getByTestId('choose-network-evm')).toBeInTheDocument()
        fireEvent.click(within(drawer()).getByText('back'))
        expect(within(drawer()).getByTestId('card-add-money-status-not-verified')).toBeInTheDocument()
    })

    it('keeps a bank row that is not offered, last and disabled, with its badge (Kush)', () => {
        mockBankingRestricted = true
        renderFunding()
        const rows = screen.getAllByTestId(/^card-add-money-(bank|crypto)$/)
        expect(rows.map((row) => row.dataset.testid)).toEqual(['card-add-money-crypto', 'card-add-money-bank'])
        const bank = screen.getByTestId('card-add-money-bank')
        expect(within(bank).getByText('depositAccounts.list.badgeNotOffered')).toBeInTheDocument()
        expect(bank).toHaveAttribute('aria-disabled', 'true')
        fireEvent.click(bank)
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
    })

    it('takes a not-offered answer with no residence rule as one step left, not "not available"', () => {
        renderFunding()
        // an ordinary row: no Not available badge, not sorted last
        const rows = screen.getAllByTestId(/^card-add-money-(bank|crypto)$/)
        expect(rows.map((row) => row.dataset.testid)).toEqual(['card-add-money-bank', 'card-add-money-crypto'])
        expect(within(rows[0]).queryByText('depositAccounts.list.badgeNotOffered')).not.toBeInTheDocument()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        const status = within(drawer()).getByTestId('card-add-money-status-not-offered')
        expect(within(status).getByText('finishSetupTitle')).toBeInTheDocument()
        expect(within(status).queryByText('bankOnlyNotAvailableNote')).not.toBeInTheDocument()
        fireEvent.click(within(status).getByText('continue'))
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fcard%3Fcard_step%3Dfunding')
    })

    it('GB: says bank is not available where the user lives only once the residence rule is known', () => {
        readiness = { ...readiness, residenceIso2s: ['GB'] }
        mockBankingRestricted = true
        // the tier lists have not loaded: refusal or a step left cannot be told apart yet, so the row
        // waits disabled with no badge, and no drawer can open on a guess (review of round 9)
        mockSetsSettled = false
        const view = renderFunding()
        const waiting = screen.getByTestId('card-add-money-bank')
        expect(waiting).toHaveAttribute('aria-disabled', 'true')
        expect(within(waiting).queryByText(/^list\.badge/)).not.toBeInTheDocument()
        fireEvent.click(waiting)
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
        view.unmount()
        // the lists loaded and refuse banking for GB: now Not available, and the row is disabled
        mockSetsSettled = true
        renderFunding()
        const bank = screen.getByTestId('card-add-money-bank')
        expect(within(bank).getByText('depositAccounts.list.badgeNotOffered')).toBeInTheDocument()
        expect(bank).toHaveAttribute('aria-disabled', 'true')
    })

    it('shows the transfer as on its way after "I\'ve sent the transfer", and tells the API', async () => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        const { rerenderWith } = renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        fireEvent.click(within(drawer()).getByText('sentTransfer'))
        expect(await screen.findByText('bankSentPending($7.50)')).toBeInTheDocument()
        // the push for the landing deposit then opens this step
        expect(mockMarkFundingPending).toHaveBeenCalledTimes(1)
        rerenderWith({ funded: true, spendableUsd: 10 })
        await waitFor(() => expect(screen.queryByText('bankSentPending($7.50)')).not.toBeInTheDocument())
    })

    it('keeps the step working when the API cannot be told, and reports it', async () => {
        mockMarkFundingPending.mockRejectedValueOnce(new Error('down'))
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        fireEvent.click(within(drawer()).getByText('sentTransfer'))
        expect(await screen.findByText('bankSentPending($7.50)')).toBeInTheDocument()
        await waitFor(() => expect(mockSentry).toHaveBeenCalled())
    })

    it('keeps the pending line through a smaller deposit and drops it once the gap is covered', async () => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        const { rerenderWith } = renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        fireEvent.click(within(drawer()).getByText('sentTransfer'))
        expect(await screen.findByText('bankSentPending($7.50)')).toBeInTheDocument()
        // another $1 lands meanwhile: the $7.50 transfer is still on its way
        rerenderWith({ spendableUsd: 3.5 })
        expect(screen.getByTestId('card-add-money-bank-sent')).toBeInTheDocument()
        rerenderWith({ funded: true, spendableUsd: 10 })
        await waitFor(() => expect(screen.queryByTestId('card-add-money-bank-sent')).not.toBeInTheDocument())
    })
})

// laptop verification round 2 of #4279
describe('round 2: badges, one heading on details, the residence fix, no back while settling', () => {
    beforeEach(() => {
        mockBankingRestricted = false
        rateLoading = false
    })

    it.each([
        ['needs-identity', 'verification.status.notSetUp'],
        ['waiting-on-provider', 'depositAccounts.list.badgeUnderReview'],
    ] as const)('badges a bank row blocked by %s', (kind, badge) => {
        readiness = {
            ...readiness,
            topUpGates: gates('blocked-rejection', {
                ACH_US: kind === 'needs-identity' ? { kind } : { kind, userMessage: null },
            }),
        }
        renderFunding()
        expect(within(screen.getByTestId('card-add-money-bank')).getByText(badge)).toBeInTheDocument()
    })

    it.each([
        ['being set up', { kind: 'pending' as const }, 'verification.status.gettingReady'],
        ['one step left', { kind: 'accept-tos' as const, userMessage: null }, 'kyc.actionNeeded'],
    ])('badges a bank row %s', (_label, gate, badge) => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: gate }) }
        renderFunding()
        expect(within(screen.getByTestId('card-add-money-bank')).getByText(badge)).toBeInTheDocument()
    })

    it('keeps the bank row disabled while readiness loads, so no drawer opens on a guess', () => {
        readiness = { ...readiness, isLoading: true }
        renderFunding()
        const row = screen.getByTestId('card-add-money-bank')
        expect(row).toHaveAttribute('aria-disabled', 'true')
        fireEvent.click(row)
        expect(screen.queryByTestId('card-add-money-drawer')).not.toBeInTheDocument()
    })

    it('closes the bank drawer when the bank becomes one the user cannot use while it is open', async () => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'needs-enrollment' } }) }
        const { rerenderWith } = renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        expect(within(drawer()).getByTestId('card-add-money-status-finish-setup')).toBeInTheDocument()
        readiness = {
            ...readiness,
            topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'waiting-on-provider', userMessage: null } }),
        }
        rerenderWith({})
        await waitFor(() => expect(screen.queryByTestId('card-add-money-status-finish-setup')).not.toBeInTheDocument())
        expect(screen.getByTestId('card-add-money-bank')).toHaveAttribute('aria-disabled', 'true')
        // closed once: more renders while blocked do not close (and report) again
        rerenderWith({})
        rerenderWith({})
        const closed = mockCapture.mock.calls.filter(
            ([name]) => name === ANALYTICS_EVENTS.CARD_GATE_ADD_MONEY_DRAWER_CLOSED
        )
        expect(closed).toHaveLength(1)
    })

    it('keeps a crypto view open when the bank becomes blocked meanwhile', async () => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'needs-identity' } }) }
        const { rerenderWith } = renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        fireEvent.click(within(drawer()).getByTestId('card-add-money-use-crypto'))
        expect(within(drawer()).getByTestId('choose-network-evm')).toBeInTheDocument()
        identityStatus = 'processing'
        rerenderWith({})
        await new Promise((done) => setTimeout(done, 50))
        expect(within(drawer()).getByTestId('choose-network-evm')).toBeInTheDocument()
    })

    it('keeps a bank row the user can act on tappable, with its chevron', () => {
        readiness = { ...readiness, topUpGates: gates('blocked-rejection', { ACH_US: { kind: 'needs-identity' } }) }
        renderFunding()
        const row = screen.getByTestId('card-add-money-bank')
        expect(row).not.toHaveAttribute('aria-disabled')
        expect(row.querySelector('.lucide-chevron-right')).not.toBeNull()
    })

    it('badges nothing on a bank row the user can use', () => {
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        renderFunding()
        expect(within(screen.getByTestId('card-add-money-bank')).queryByText(/^list\.badge/)).not.toBeInTheDocument()
    })

    it('names the account once on its details and says the dollar amount in the body', async () => {
        depositAccounts = { ACH_US: ACH_ACCOUNT }
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        expect(within(drawer()).getAllByText(/^details\.heading\(USD/)).toHaveLength(1)
        expect(within(drawer()).queryByText('title($7.50)')).not.toBeInTheDocument()
        expect(await within(drawer()).findByTestId('card-add-money-bank-amount')).toHaveTextContent('sendAsk($7.50)')
    })

    it("asks for the gap from a fresh balance read, not the step's cached balance", async () => {
        depositAccounts = { ACH_US: ACH_ACCOUNT }
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        mockLive = 4 // the cached balance (props) still leaves $7.50
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        expect(within(drawer()).getByTestId('card-add-money-bank-amount-loading')).toBeInTheDocument()
        expect(await within(drawer()).findByTestId('card-add-money-bank-amount')).toHaveTextContent('sendAsk($6)')
    })

    it('holds the skeleton, not "no amount", until the wallet address is known', async () => {
        depositAccounts = { ACH_US: ACH_ACCOUNT }
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        mockWalletAddress = undefined
        const { rerenderWith } = renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        await act(async () => undefined)
        expect(within(drawer()).getByTestId('card-add-money-bank-amount-loading')).toBeInTheDocument()
        expect(within(drawer()).queryByTestId('card-add-money-bank-amount')).not.toBeInTheDocument()
        expect(mockLiveReads).not.toHaveBeenCalled()
        // the address arrives: the read runs and the amount shows
        mockWalletAddress = '0xwallet'
        rerenderWith({})
        expect(await within(drawer()).findByTestId('card-add-money-bank-amount')).toHaveTextContent('sendAsk($7.50)')
    })

    it('drops the amount for the skeleton when the address is lost, and reads again for a new one', async () => {
        depositAccounts = { ACH_US: ACH_ACCOUNT }
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        const { rerenderWith } = renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        expect(await within(drawer()).findByTestId('card-add-money-bank-amount')).toHaveTextContent('sendAsk($7.50)')
        // the wallet re-initialises its credentials: the address is unreadable for a moment
        mockWalletAddress = undefined
        mockLive = 4
        rerenderWith({})
        expect(within(drawer()).getByTestId('card-add-money-bank-amount-loading')).toBeInTheDocument()
        expect(within(drawer()).queryByTestId('card-add-money-bank-amount')).not.toBeInTheDocument()
        // another address: the skeleton first, then the fresh read's amount, never the old one
        mockLiveReads.mockClear()
        mockWalletAddress = '0xother'
        rerenderWith({})
        expect(within(drawer()).getByTestId('card-add-money-bank-amount-loading')).toBeInTheDocument()
        expect(within(drawer()).queryByText('sendAsk($7.50)')).not.toBeInTheDocument()
        expect(await within(drawer()).findByTestId('card-add-money-bank-amount')).toHaveTextContent('sendAsk($6)')
        expect(mockLiveReads).toHaveBeenCalledTimes(1)
    })

    it('never shows the old amount when the SAME address comes back after an outage', async () => {
        depositAccounts = { ACH_US: ACH_ACCOUNT }
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        const { rerenderWith } = renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        expect(await within(drawer()).findByTestId('card-add-money-bank-amount')).toHaveTextContent('sendAsk($7.50)')
        mockWalletAddress = undefined
        rerenderWith({})
        expect(within(drawer()).getByTestId('card-add-money-bank-amount-loading')).toBeInTheDocument()
        // the same address returns; the balance moved meanwhile
        mockLive = 4
        mockLiveReads.mockClear()
        mockWalletAddress = '0xwallet'
        rerenderWith({})
        // until the new read resolves: the skeleton, never the read from before the outage
        expect(within(drawer()).getByTestId('card-add-money-bank-amount-loading')).toBeInTheDocument()
        expect(within(drawer()).queryByText('sendAsk($7.50)')).not.toBeInTheDocument()
        expect(await within(drawer()).findByTestId('card-add-money-bank-amount')).toHaveTextContent('sendAsk($6)')
        expect(mockLiveReads).toHaveBeenCalledTimes(1)
    })

    it('promises no amount when the fresh balance read fails', async () => {
        depositAccounts = { ACH_US: ACH_ACCOUNT }
        readiness = { ...readiness, ready: { ...noneReady, account: ['USD'] } }
        mockLiveFails = true
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        await waitFor(() =>
            expect(within(drawer()).queryByTestId('card-add-money-bank-amount-loading')).not.toBeInTheDocument()
        )
        expect(within(drawer()).queryByTestId('card-add-money-bank-amount')).not.toBeInTheDocument()
        expect(within(drawer()).getByText('sentTransfer')).toBeInTheDocument()
    })

    it('puts no dollar amount on a euro transfer and holds the euro line while the rate loads', () => {
        rateLoading = true
        depositAccounts = {
            SEPA_EU: {
                railId: 'bridge:eur:sepa',
                status: 'active',
                matching: { nameOnAccount: 'user', sender: 'anyone' },
                instructions: { iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', paymentRails: ['sepa'] },
            },
        }
        readiness = { ...readiness, residenceIso2s: ['DE'], ready: { ...noneReady, account: ['EUR'] } }
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-bank'))
        expect(within(drawer()).queryByText(/\$7\.50/)).not.toBeInTheDocument()
        expect(within(drawer()).getByTestId('card-add-money-bank-amount-loading')).toBeInTheDocument()
        expect(within(drawer()).queryByTestId('card-add-money-bank-amount')).not.toBeInTheDocument()
    })

    it('hides the back while a deposit settles', async () => {
        renderFunding()
        fireEvent.click(screen.getByTestId('card-add-money-crypto'))
        fireEvent.click(within(drawer()).getByTestId('choose-network-tron'))
        await within(drawer()).findByTestId('card-add-money-address')
        expect(within(drawer()).getByText('back')).toBeInTheDocument()
        await act(async () => pollOnSuccess?.(7.5))
        expect(within(drawer()).getByTestId('card-add-money-processing')).toBeInTheDocument()
        expect(within(drawer()).queryByText('back')).not.toBeInTheDocument()
    })
})
