/**
 * LinkSendInitialView — error-state ownership tests
 *
 * The balance-gate useEffect and submit-time failures (Rain cooldown 425,
 * settling copy) share one errorState slot. Regression suite for the
 * "error message disappears" bug: right after a collateral spend the polled
 * spendable balance oscillates around the typed amount, and the gate was
 * overwriting the submit-time error with en.errors.notEnoughBalanceAddFunds on the
 * dip, then clearing it on the recovery — silently swallowing the real error.
 * (PostHog session 019f8f8c-d4d5-775c-97ab-3e47c532a694, 2026-07-23.)
 */
import React from 'react'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import { IntlWrapper } from '@/test-utils/intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LinkSendFlowProvider, useLinkSendFlow } from '@/context/LinkSendFlowContext'
import en from '@/i18n/app/messages/en.json'
import { CLAIM_RAIL_MINIMUMS } from '@/constants/payment.consts'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'

const COOLDOWN_MESSAGE = 'A previous withdrawal signature is still active. Try again in about 2 min.'

// ---------- module mocks ----------

jest.mock('@/context/loadingStates.context', () => {
    const ReactActual = jest.requireActual('react')
    return {
        loadingStateContext: ReactActual.createContext({
            loadingState: 'Idle',
            setLoadingState: jest.fn(),
            isLoading: false,
        }),
    }
})

const mockCreateLink = jest.fn()
const mockSendLinkFromFoundDeposit = jest.fn()
jest.mock('@/components/Create/useCreateLink', () => ({
    useCreateLink: () => ({ createLink: mockCreateLink }),
    sendLinkFromFoundDeposit: (...args: unknown[]) => mockSendLinkFromFoundDeposit(...args),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
// where the link's deposit stands on chain, as the double-send recovery reads it
const mockReadUserOpOutcome = jest.fn()
jest.mock('@/utils/userop-outcome', () => ({
    readUserOpOutcome: (...args: unknown[]) => mockReadUserOpOutcome(...args),
}))

const mockUseWallet = jest.fn()
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => mockUseWallet(),
}))

jest.mock('@/hooks/wallet/usePendingTransactions', () => ({
    usePendingTransactions: () => ({ hasPendingTransactions: false, pendingCount: 0 }),
}))

jest.mock('@/services/sendLinks', () => ({
    sendLinksApi: { create: jest.fn().mockResolvedValue({}) },
}))

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ isFetchingUser: false, user: { user: { userId: 'u1' } } }),
}))
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
// the drawer's own views have their own tests; these check what the link hands it and gets back
type DrawerProps = {
    open: boolean
    targetUsd: number
    gapUsd?: number
    funded: boolean
    returnTo: () => string
    place: string
    onShow: (method: 'bank' | 'crypto' | null, view: string) => void
    onBankSent: (inDollars: boolean) => void
}
let drawerProps: DrawerProps | undefined
jest.mock('@/features/add-money/drawer/AddMoneyDrawer', () => ({
    AddMoneyDrawer: (props: DrawerProps) => {
        drawerProps = props
        return props.open ? <div data-testid="drawer" /> : null
    },
}))

jest.mock('@sentry/nextjs', () => ({
    captureException: jest.fn(),
}))

jest.mock('@/components/Global/PeanutActionCard', () => ({
    __esModule: true,
    default: () => <div data-testid="action-card" />,
}))

jest.mock('@/components/Global/AmountInput', () => ({
    __esModule: true,
    default: ({
        setPrimaryAmount,
        onSubmit,
        walletBalance,
        balanceFillAmount,
    }: {
        setPrimaryAmount: (value: string) => void
        onSubmit?: () => void
        walletBalance?: string
        balanceFillAmount?: number
    }) => (
        <input
            data-testid="amount-input"
            data-wallet-balance={walletBalance}
            data-balance-fill={balanceFillAmount}
            onChange={(e) => setPrimaryAmount(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSubmit?.()}
        />
    ),
}))

jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({
        children,
        onClick,
        disabled,
    }: {
        children?: React.ReactNode
        onClick?: () => void
        disabled?: boolean
    }) => (
        <button onClick={onClick} disabled={disabled}>
            {children}
        </button>
    ),
}))

// ds: no ErrorAlert/InfoCard mocks — the view renders the real 0_Bruddle
// Callout with data-testid="error-alert" / "info-card"
import LinkSendInitialView from '../Initial.link.send.view'
import { SpendRecoveryAbortedError } from '@/hooks/wallet/signSpendRetry'
import { markSpendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'
import { sendLinksApi } from '@/services/sendLinks'

// ---------- helpers ----------

const usdc = (dollars: number) => BigInt(Math.round(dollars * 1e6))

// the displayed total (held while a refetch settles, or the persisted cache before the first read) and
// the raw live sum the gates read: the same unless a test splits them, null while the live one is not
// read yet. `settled` false is a refetch in flight.
const walletState = (spendableDollars: number | undefined, live?: number | null, settled = true) => {
    const liveDollars = live === undefined ? spendableDollars : (live ?? undefined)
    return {
        address: '0x2222222222222222222222222222222222222222',
        fetchBalance: jest.fn(),
        spendableBalance: spendableDollars === undefined ? undefined : usdc(spendableDollars),
        formattedSpendableBalance: spendableDollars === undefined ? '0.00' : spendableDollars.toFixed(2),
        spendableBalanceDecimal: spendableDollars,
        availableSpendableBalance: liveDollars === undefined ? undefined : usdc(liveDollars),
        isSpendableBalanceReady: liveDollars !== undefined,
        isSpendableBalanceSettled: liveDollars !== undefined && settled,
    }
}

/** Drives the flow context from inside the provider (AmountInput is mocked out). */
const SetAmount = ({ amount }: { amount: string }) => {
    const { setTokenValue } = useLinkSendFlow()
    return (
        <button data-testid="set-amount" onClick={() => setTokenValue(amount)}>
            set
        </button>
    )
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

// the URL the flow reads at mount, and every write it makes to it
let searchParams = '?view=link'
let urlUpdates: UrlUpdateEvent[] = []

const viewTree = (amount: string) => (
    <IntlWrapper>
        <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={(e) => urlUpdates.push(e)}>
            <QueryClientProvider client={queryClient}>
                <LinkSendFlowProvider>
                    <SetAmount amount={amount} />
                    <LinkSendInitialView />
                </LinkSendFlowProvider>
            </QueryClientProvider>
        </NuqsTestingAdapter>
    </IntlWrapper>
)

const renderView = (amount: string) => {
    const utils = render(viewTree(amount))
    fireEvent.click(screen.getByTestId('set-amount'))
    return utils
}

const rerenderView = (utils: ReturnType<typeof render>, amount: string) => {
    utils.rerender(viewTree(amount))
}

beforeEach(() => {
    jest.clearAllMocks()
    sessionStorage.clear()
    drawerProps = undefined
    searchParams = '?view=link'
    urlUpdates = []
    window.history.replaceState({}, '', '/send?view=link&amount=20')
    window.localStorage.clear()
    mockReadUserOpOutcome.mockReset().mockResolvedValue('unknown')
})

// ---------- tests ----------

describe('LinkSendInitialView error ownership', () => {
    test('submit-time error survives a balance dip below the amount (gate must not overwrite it)', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        mockCreateLink.mockRejectedValue(new Error(COOLDOWN_MESSAGE))

        const utils = renderView('20')
        fireEvent.click(screen.getByText('Create link'))
        await waitFor(() => expect(screen.getByTestId('error-alert')).toHaveTextContent(COOLDOWN_MESSAGE))

        // balance poll settles below the amount — the cooldown copy must stay
        mockUseWallet.mockReturnValue(walletState(10))
        rerenderView(utils, '20')
        expect(screen.getByTestId('error-alert')).toHaveTextContent(COOLDOWN_MESSAGE)

        // next poll recovers above the amount — still must not be cleared
        mockUseWallet.mockReturnValue(walletState(100))
        rerenderView(utils, '20')
        expect(screen.getByTestId('error-alert')).toHaveTextContent(COOLDOWN_MESSAGE)
    })

    test('submit-time error survives the balance briefly reading as unavailable', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        mockCreateLink.mockRejectedValue(new Error(COOLDOWN_MESSAGE))

        const utils = renderView('20')
        fireEvent.click(screen.getByText('Create link'))
        await waitFor(() => expect(screen.getByTestId('error-alert')).toHaveTextContent(COOLDOWN_MESSAGE))

        // balance query momentarily has no data — not a user action, must not clear
        mockUseWallet.mockReturnValue(walletState(undefined))
        rerenderView(utils, '20')
        expect(screen.getByTestId('error-alert')).toHaveTextContent(COOLDOWN_MESSAGE)
    })

    test('editing the amount releases a submit-time error back to the balance gate', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        mockCreateLink.mockRejectedValue(new Error(COOLDOWN_MESSAGE))

        renderView('20')
        fireEvent.click(screen.getByText('Create link'))
        await waitFor(() => expect(screen.getByTestId('error-alert')).toHaveTextContent(COOLDOWN_MESSAGE))

        // user types a new amount — the stale failure clears...
        fireEvent.change(screen.getByTestId('amount-input'), { target: { value: '30' } })
        await waitFor(() => expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument())

        // ...and the gate immediately re-flags a genuine shortfall on the new amount
        fireEvent.change(screen.getByTestId('amount-input'), { target: { value: '200' } })
        await waitFor(() =>
            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.errors.notEnoughBalanceAddFunds)
        )
    })

    test('balance-gate error appears on shortfall and clears on recovery when no submit error is showing', async () => {
        mockUseWallet.mockReturnValue(walletState(10))

        const utils = renderView('20')
        await waitFor(() =>
            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.errors.notEnoughBalanceAddFunds)
        )

        mockUseWallet.mockReturnValue(walletState(100))
        rerenderView(utils, '20')
        await waitFor(() => expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument())
    })
})

// TASK-21724: a $3 link leaves the recipient with no bank / Pix / Mercado Pago
// claim route (all three minimums are $5) and nothing told the sender. The
// warning is informational — small links stay sendable.
describe('LinkSendInitialView sub-minimum fiat-claim warning', () => {
    test('amount below the fiat minimum shows the warning without blocking Create link', async () => {
        mockUseWallet.mockReturnValue(walletState(100))

        renderView('3')
        await waitFor(() =>
            expect(screen.getByTestId('info-card')).toHaveTextContent(
                "Amounts under $5 can't be claimed to a bank, Pix or Mercado Pago"
            )
        )
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        expect(screen.getByText('Create link')).toBeEnabled()
    })

    test('amount at the fiat minimum shows no warning', async () => {
        mockUseWallet.mockReturnValue(walletState(100))

        renderView('5')
        await waitFor(() => expect(screen.getByText('Create link')).toBeEnabled())
        expect(screen.queryByTestId('info-card')).not.toBeInTheDocument()
    })

    test('the per-rail minimums agree — the warning copy depends on it', () => {
        // The warning names bank, Pix and Mercado Pago as one class ("can't be
        // claimed to a bank, Pix or Mercado Pago"), which is only true while
        // the three minimums are equal. If this fails, a per-rail minimum
        // diverged: revisit the warning copy (and its Math.min gate) before
        // shipping the constant change.
        expect(new Set(Object.values(CLAIM_RAIL_MINIMUMS)).size).toBe(1)
    })
})

// TASK-22121 #26: validation errors are field-level — they must render under
// the amount input and leave the primary CTA intact. Only submit-time (flow)
// failures may flip the CTA to Retry.
describe('LinkSendInitialView validation errors keep the primary CTA', () => {
    // TASK-25467: the shortfall's primary button is "Add $X", never Retry
    test('balance shortfall shows the field error without flipping the CTA to Retry', async () => {
        mockUseWallet.mockReturnValue(walletState(10))

        renderView('20')
        await waitFor(() =>
            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.errors.notEnoughBalanceAddFunds)
        )
        expect(screen.getByText('Add $10')).toBeInTheDocument()
        expect(screen.queryByText('Retry')).not.toBeInTheDocument()
    })

    test('a submit-time failure still flips the CTA to Retry', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        mockCreateLink.mockRejectedValue(new Error(COOLDOWN_MESSAGE))

        renderView('20')
        fireEvent.click(screen.getByText('Create link'))
        await waitFor(() => expect(screen.getByTestId('error-alert')).toHaveTextContent(COOLDOWN_MESSAGE))
        expect(screen.getByText('Retry')).toBeInTheDocument()
        expect(screen.queryByText('Create link')).not.toBeInTheDocument()
    })
})

// the link success view owns the success buzz; a buzz from the create view too would double it
describe('LinkSendInitialView success haptic', () => {
    const vibrate = jest.fn()
    beforeEach(() => Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true }))

    test('a created link does not buzz from the create view', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        mockCreateLink.mockResolvedValue({ link: 'https://peanut.me/claim#x', amount: '20000000' })

        renderView('20')
        fireEvent.click(screen.getByText('Create link'))

        // the success view takes over once the created link drops the amount from the URL
        await waitFor(() => expect(urlUpdates.at(-1)?.searchParams.has('amount')).toBe(false))
        expect(vibrate).not.toHaveBeenCalled()
    })

    test('a failed link does not buzz success', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        mockCreateLink.mockRejectedValue(new Error(COOLDOWN_MESSAGE))

        renderView('20')
        fireEvent.click(screen.getByText('Create link'))

        await waitFor(() => expect(screen.getByTestId('error-alert')).toHaveTextContent(COOLDOWN_MESSAGE))
        expect(vibrate).not.toHaveBeenCalled()
    })
})

/**
 * The spend engine checks the card controller before preparing or signing the
 * link's deposit, and that check can end the attempt: the re-approval prompt
 * was dismissed, or the screen was left. No link exists and nothing was spent,
 * so the view must stay as it was rather than showing a failed creation.
 */
describe('LinkSendInitialView — card re-approval cancelled before the deposit', () => {
    test('shows no error and keeps the primary CTA', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        mockCreateLink.mockRejectedValue(new SpendRecoveryAbortedError(new Error('grant dismissed')))

        renderView('20')
        fireEvent.click(screen.getByText('Create link'))

        await waitFor(() => expect(mockCreateLink).toHaveBeenCalled())
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        expect(screen.getByText('Create link')).toBeInTheDocument()
        expect(screen.queryByText('Retry')).not.toBeInTheDocument()
    })
})

// TASK-21669: "0"/"0.00" are truthy strings — they used to pass the string-
// truthiness guard and create a real zero-value on-chain link.
describe('LinkSendInitialView zero-amount gate', () => {
    test.each(['0', '0.00'])('amount %s disables Create link and submit is blocked with the error', async (amount) => {
        mockUseWallet.mockReturnValue(walletState(100))

        renderView(amount)
        await waitFor(() => expect(screen.getByText('Create link')).toBeDisabled())

        // Enter in the amount input still reaches handleOnNext — the guard must hold
        fireEvent.keyDown(screen.getByTestId('amount-input'), { key: 'Enter' })
        await waitFor(() =>
            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.withdraw.errors.invalidAmount)
        )
        expect(mockCreateLink).not.toHaveBeenCalled()
    })

    test('a positive amount keeps Create link enabled', async () => {
        mockUseWallet.mockReturnValue(walletState(100))

        renderView('20')
        await waitFor(() => expect(screen.getByText('Create link')).toBeEnabled())
    })
})

// TASK-22452: send-via-link and withdraw-to-crypto used to disagree — withdraw's
// balance row filled the amount, send's rendered the same text and did nothing.
// The spendable total is the ceiling on both, so both fill it.
describe('LinkSendInitialView balance fill', () => {
    test('the balance row can fill the whole spendable balance', async () => {
        mockUseWallet.mockReturnValue(walletState(100))

        renderView('')

        const input = await screen.findByTestId('amount-input')
        expect(input).toHaveAttribute('data-wallet-balance', '100.00')
        expect(input).toHaveAttribute('data-balance-fill', '100')
    })

    test('nothing to fill while the balance is still loading', async () => {
        mockUseWallet.mockReturnValue(walletState(undefined))

        renderView('')

        const input = await screen.findByTestId('amount-input')
        expect(input).not.toHaveAttribute('data-balance-fill')
    })
})

// TASK-25467: a short balance adds the gap in place, as on Send, and never creates the link by itself
describe('LinkSendInitialView add money', () => {
    test('a shortfall keeps the error and offers "Add $X" for the gap; it opens the drawer with a way back here', async () => {
        mockUseWallet.mockReturnValue(walletState(10))

        renderView('20')
        fireEvent.click(await screen.findByText('Add $10'))
        expect(screen.getByTestId('error-alert')).toHaveTextContent(en.errors.notEnoughBalanceAddFunds)
        expect(screen.queryByText('Create link')).not.toBeInTheDocument()
        expect(screen.getByTestId('drawer')).toBeInTheDocument()
        expect(drawerProps).toMatchObject({ place: 'send_link', targetUsd: 20, gapUsd: 10 })
        expect(drawerProps!.returnTo()).toBe('/send?view=link&amount=20')
    })

    // Chip on ui#4320: an amount edited after the tap must be the one a bank page or /verify comes back to
    test('the way back carries the form amount, even before its URL write lands', async () => {
        mockUseWallet.mockReturnValue(walletState(10))
        renderView('20')
        fireEvent.click(await screen.findByText('Add $10'))

        // the route opens before nuqs writes the edit: the URL still says 20
        fireEvent.change(screen.getByTestId('amount-input'), { target: { value: '30' } })
        expect(window.location.search).toBe('?view=link&amount=20')
        expect(drawerProps!.returnTo()).toBe('/send?view=link&amount=30')
    })

    // the display cache can read high while the live total is short or not read yet
    test('a cached balance that covers the amount never reads as funded in the drawer', async () => {
        mockUseWallet.mockReturnValue(walletState(10))
        const utils = renderView('20')
        fireEvent.click(await screen.findByText('Add $10'))
        act(() => drawerProps!.onShow('crypto', 'address'))

        // the persisted display cache while the live total is not read yet
        mockUseWallet.mockReturnValue(walletState(100, null))
        rerenderView(utils, '20')
        expect(screen.getByTestId('drawer')).toBeInTheDocument()
        expect(drawerProps!.gapUsd).toBeUndefined()
        // Chip on ui#4320: money moving from Rain to the wallet can count twice for a moment in the raw
        // sum; nothing reads as funded until both reads settle
        mockUseWallet.mockReturnValue(walletState(10, 20, false))
        rerenderView(utils, '20')
        expect(screen.getByTestId('drawer')).toBeInTheDocument()
        expect(drawerProps!.funded).toBe(false)
        expect(mockCapture).not.toHaveBeenCalledWith(
            ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_CAME_BACK_FUNDED,
            expect.anything()
        )
    })

    // Kush, 2026-11-28: the gate follows the live balance as the user types, not the display cache
    test('a live shortfall shows "Add $X" as the user types, even when the cached total covers it', async () => {
        mockUseWallet.mockReturnValue(walletState(100, 10))
        renderView('20')
        expect(await screen.findByText('Add $10')).toBeInTheDocument()
        expect(screen.getByTestId('error-alert')).toHaveTextContent(en.errors.notEnoughBalanceAddFunds)
    })

    test('no shortfall is shown before the live balance reads', async () => {
        mockUseWallet.mockReturnValue(walletState(5, null))
        renderView('20')
        await waitFor(() => expect(screen.getByText('Create link')).toBeInTheDocument())
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
    })

    test('rounds the gap up to the cent', async () => {
        mockUseWallet.mockReturnValue(walletState(3.205))

        renderView('10')
        expect(await screen.findByText('Add $6.80')).toBeInTheDocument()
    })

    test('once funded, the drawer closes and Create link turns on without creating the link', async () => {
        mockUseWallet.mockReturnValue(walletState(10))
        const utils = renderView('20')
        fireEvent.click(await screen.findByText('Add $10'))
        act(() => drawerProps!.onShow('crypto', 'address'))

        mockUseWallet.mockReturnValue(walletState(25))
        rerenderView(utils, '20')
        await waitFor(() => expect(screen.getByText('Create link')).toBeEnabled())
        expect(screen.queryByTestId('drawer')).not.toBeInTheDocument()
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        expect(mockCreateLink).not.toHaveBeenCalled()
        expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_CAME_BACK_FUNDED, {
            in_drawer: true,
            method: 'crypto',
        })
    })

    test('"I\'ve sent the transfer": the note and a waiting Create link replace the error and "Add $X" until it lands', async () => {
        mockUseWallet.mockReturnValue(walletState(10))
        const utils = renderView('20')
        fireEvent.click(await screen.findByText('Add $10'))
        act(() => drawerProps!.onBankSent(true))

        expect(screen.queryByTestId('drawer')).not.toBeInTheDocument()
        expect(screen.getByTestId('send-link-add-money-bank-sent')).toHaveTextContent('$10 transfer')
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        expect(screen.queryByText('Add $10')).not.toBeInTheDocument()
        expect(screen.getByText('Create link')).toBeDisabled()

        // another way reopens the drawer on this step
        fireEvent.click(screen.getByText('Add money another way'))
        expect(screen.getByTestId('drawer')).toBeInTheDocument()

        mockUseWallet.mockReturnValue(walletState(25))
        rerenderView(utils, '20')
        await waitFor(() => expect(screen.getByText('Create link')).toBeEnabled())
        expect(screen.queryByTestId('send-link-add-money-bank-sent')).not.toBeInTheDocument()
    })

    // review on ui#4320: `5e3` is not an amount the field holds; parseFloat would read 5000
    test.each(['5e3', 'abc'])('a URL amount the field would not hold is ignored: %s', async (bad) => {
        searchParams = `?view=link&amount=${bad}`
        mockUseWallet.mockReturnValue(walletState(10))
        render(viewTree(''))
        await waitFor(() => expect(screen.getByText('Create link')).toBeInTheDocument())
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        expect(screen.queryByTestId('send-link-add-money')).not.toBeInTheDocument()
    })

    test('the amount comes back from the URL, and the URL drops it once the link is created', async () => {
        searchParams = '?view=link&amount=20'
        mockUseWallet.mockReturnValue(walletState(10))
        const utils = render(viewTree('20'))
        // no amount typed: the shortfall on $20 comes from the URL alone
        expect(await screen.findByText('Add $10')).toBeInTheDocument()

        fireEvent.change(screen.getByTestId('amount-input'), { target: { value: '5' } })
        await waitFor(() => expect(urlUpdates.at(-1)?.queryString).toBe('?view=link&amount=5'))

        mockCreateLink.mockResolvedValue({ link: 'https://peanut.me/claim#x', amount: '5000000' })
        rerenderView(utils, '5')
        fireEvent.click(await screen.findByText('Create link'))
        await waitFor(() => expect(urlUpdates.at(-1)?.searchParams.has('amount')).toBe(false))
        expect(urlUpdates.at(-1)?.searchParams.get('view')).toBe('link')
    })
})

/**
 * Replays the ChargeSendFlow.tla counterexamples on the send link
 * (verification/tla/ChargeSendFlow.tla). Before the shared guard,
 * a failure after the deposit left showed Retry, and Retry deposited again.
 */
describe('LinkSendInitialView — a lost answer is read back, never deposited again', () => {
    const OP = { userOpHash: `0x${'ab'.repeat(32)}`, nonce: '7' }
    const FOUND_LINK = {
        link: 'https://peanut.test/claim?c=42161&v=v4.4&i=12#p=secret',
        pubKey: '0xlinkkey',
        chainId: '42161',
        contractVersion: 'v4.4',
        depositIdx: 12,
        txHash: '0xfound',
        amount: usdc(20),
        tokenAddress: '0xusdc',
    }
    const depositLosesItsAnswer = () =>
        mockCreateLink.mockImplementation(
            async (_amount: bigint, opts: { onBegin: (pubKey: string) => void; onBroadcast: (b: unknown) => void }) => {
                opts.onBegin('0xlinkkey')
                opts.onBroadcast({ via: 'wallet', userOp: OP })
                throw markSpendMayHaveBroadcast(new Error('bundler request timed out'))
            }
        )

    test('a deposit whose answer was lost is found on chain and its link shown: one deposit', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        depositLosesItsAnswer()
        mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
        mockSendLinkFromFoundDeposit.mockResolvedValue(FOUND_LINK)

        renderView('20')
        fireEvent.click(screen.getByText('Create link'))

        await waitFor(() =>
            expect(mockSendLinkFromFoundDeposit).toHaveBeenCalledWith(
                expect.objectContaining({ pubKey: '0xlinkkey', txHash: '0xfound' })
            )
        )
        await waitFor(() =>
            expect(sendLinksApi.create).toHaveBeenCalledWith(
                expect.objectContaining({ pubKey: '0xlinkkey', depositIdx: 12, txHash: '0xfound' })
            )
        )
        expect(screen.queryByText('Retry')).toBeNull()
        expect(mockCreateLink).toHaveBeenCalledTimes(1)
    })

    test('while the deposit may still land, Retry stays off and deposits nothing', async () => {
        jest.useFakeTimers()
        try {
            mockUseWallet.mockReturnValue(walletState(100))
            depositLosesItsAnswer()
            renderView('20')
            fireEvent.click(screen.getByText('Create link'))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(65_000)
            })

            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.payment.confirmingPayment.description)
            const retry = screen.getByText('Retry')
            expect(retry).toBeDisabled()
            fireEvent.click(retry)
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })
            expect(mockCreateLink).toHaveBeenCalledTimes(1)
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    // Release 171 review (ui-money#8): the found link was shown and POSTed to
    // /send-links even when the screen was left while its receipt was read; the
    // marker stayed, so the next visit registered the same link again.
    test('a screen left while the deposit is read back registers nothing; the next visit registers it once', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        depositLosesItsAnswer()
        mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
        let resolveFound: (link: typeof FOUND_LINK) => void = () => {}
        mockSendLinkFromFoundDeposit.mockImplementationOnce(() => new Promise((resolve) => (resolveFound = resolve)))

        const view = renderView('20')
        fireEvent.click(screen.getByText('Create link'))
        await waitFor(() => expect(mockSendLinkFromFoundDeposit).toHaveBeenCalledTimes(1))
        view.unmount()
        await act(async () => {
            resolveFound(FOUND_LINK)
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
        expect(sendLinksApi.create).not.toHaveBeenCalled()

        // the next visit reads the kept marker back and registers the link once
        mockSendLinkFromFoundDeposit.mockResolvedValue(FOUND_LINK)
        render(viewTree('20'))
        await waitFor(() => expect(sendLinksApi.create).toHaveBeenCalledTimes(1))
        expect(mockCreateLink).toHaveBeenCalledTimes(1)
    })

    // Release 171 review (ui-money#9): with no ?amount to read back, the
    // balance gate wiped the confirming message and left a dead Create link.
    test('a reload with no amount keeps the confirming message while the deposit is read back', async () => {
        jest.useFakeTimers()
        try {
            mockUseWallet.mockReturnValue(walletState(100))
            window.localStorage.setItem(
                'peanut:pendingChargeSend:u1:send-link',
                JSON.stringify({ chargeId: '0xlinkkey', startedAt: Date.now(), userOps: [OP], backendBroadcast: false })
            )
            const view = render(viewTree(''))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })

            expect(mockReadUserOpOutcome).toHaveBeenCalled()
            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.payment.confirmingPayment.description)
            expect(screen.getByText('Retry')).toBeDisabled()
            view.unmount()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    // Release 171 (ui#4325): a known deposit is never released with the
    // warning, but a new link is a new deposit: one stuck link must not block
    // every later one.
    test('after a day, a known deposit whose link never registers shows as sent, and a new link can start', async () => {
        jest.useFakeTimers()
        try {
            mockUseWallet.mockReturnValue(walletState(100))
            window.localStorage.setItem(
                'peanut:pendingChargeSend:u1:send-link',
                JSON.stringify({
                    chargeId: '0xlinkkey',
                    startedAt: Date.now() - 25 * 3600_000,
                    userOps: [OP],
                    backendBroadcast: false,
                    txHash: '0xfound',
                })
            )
            mockSendLinkFromFoundDeposit.mockRejectedValue(new Error('Internal Server Error'))
            const view = renderView('20')
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })

            expect(mockSendLinkFromFoundDeposit).toHaveBeenCalledWith(
                expect.objectContaining({ pubKey: '0xlinkkey', txHash: '0xfound' })
            )
            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.payment.confirmingPayment.description)
            expect(window.localStorage.getItem('peanut:pendingChargeSend:u1:send-link')).toBeNull()
            const retry = screen.getByText('Retry')
            expect(retry).not.toBeDisabled()
            // the new deposit ends before it sends, so no attempt outlives the test
            mockCreateLink.mockRejectedValue(new Error(COOLDOWN_MESSAGE))
            fireEvent.click(retry)
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })
            expect(mockCreateLink).toHaveBeenCalledTimes(1)
            view.unmount()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    // Chip on ui#4384: the released deposit keeps its record and its notice.
    // With no amount, the balance gate cleared the notice; the record was gone.
    test('with no amount, a released deposit keeps its notice and its record, and a later visit registers its link', async () => {
        jest.useFakeTimers()
        try {
            mockUseWallet.mockReturnValue(walletState(100))
            window.localStorage.setItem(
                'peanut:pendingChargeSend:u1:send-link',
                JSON.stringify({
                    chargeId: '0xlinkkey',
                    startedAt: Date.now() - 25 * 3600_000,
                    userOps: [OP],
                    backendBroadcast: false,
                    txHash: '0xfound',
                })
            )
            mockSendLinkFromFoundDeposit.mockRejectedValue(new Error('Internal Server Error'))
            const view = render(viewTree(''))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })

            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.payment.confirmingPayment.description)
            expect(window.localStorage.getItem('peanut:pendingChargeSend:u1:send-link')).toBeNull()
            expect(window.localStorage.getItem('peanut:pendingChargeSend:u1:send-link:kept:0xlinkkey')).not.toBeNull()
            view.unmount()

            // the next visit books the kept deposit once the rebuild works
            mockSendLinkFromFoundDeposit.mockReset().mockResolvedValue(FOUND_LINK)
            const next = render(viewTree(''))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })
            expect(mockSendLinkFromFoundDeposit).toHaveBeenCalledWith(
                expect.objectContaining({ pubKey: '0xlinkkey', txHash: '0xfound' })
            )
            expect(sendLinksApi.create).toHaveBeenCalledWith(expect.objectContaining({ pubKey: '0xlinkkey' }))
            expect(window.localStorage.getItem('peanut:pendingChargeSend:u1:send-link:kept:0xlinkkey')).toBeNull()
            expect(mockCreateLink).not.toHaveBeenCalled()
            next.unmount()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    // Chip on ui#4384: a kept deposit that keeps failing must not stop the next one.
    test('a kept deposit that still fails does not stop the next kept deposit from registering', async () => {
        jest.useFakeTimers()
        try {
            mockUseWallet.mockReturnValue(walletState(100))
            const kept = (pubKey: string, txHash: string) =>
                window.localStorage.setItem(
                    `peanut:pendingChargeSend:u1:send-link:kept:${pubKey}`,
                    JSON.stringify({
                        chargeId: pubKey,
                        startedAt: Date.now() - 25 * 3600_000,
                        userOps: [OP],
                        backendBroadcast: false,
                        txHash,
                    })
                )
            kept('0xaaa', '0xfirst')
            kept('0xbbb', '0xsecond')
            mockSendLinkFromFoundDeposit.mockImplementation(async ({ pubKey }: { pubKey: string }) => {
                if (pubKey === '0xaaa') throw new Error('Internal Server Error')
                return { ...FOUND_LINK, pubKey, txHash: '0xsecond' }
            })
            const view = render(viewTree(''))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })

            expect(mockSendLinkFromFoundDeposit).toHaveBeenCalledTimes(2)
            expect(sendLinksApi.create).toHaveBeenCalledWith(expect.objectContaining({ pubKey: '0xbbb' }))
            expect(window.localStorage.getItem('peanut:pendingChargeSend:u1:send-link:kept:0xaaa')).not.toBeNull()
            expect(window.localStorage.getItem('peanut:pendingChargeSend:u1:send-link:kept:0xbbb')).toBeNull()
            view.unmount()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    test('two taps in one tick make one deposit', async () => {
        mockUseWallet.mockReturnValue(walletState(100))
        mockCreateLink.mockImplementation(() => new Promise(() => {}))
        renderView('20')

        act(() => {
            fireEvent.click(screen.getByText('Create link'))
            fireEvent.click(screen.getByText('Create link'))
        })

        expect(mockCreateLink).toHaveBeenCalledTimes(1)
    })
})
