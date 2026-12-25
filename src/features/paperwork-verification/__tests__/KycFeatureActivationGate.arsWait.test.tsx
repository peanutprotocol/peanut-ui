/**
 * TASK-26181: the peso account wait showed a loader for 2 minutes and then a screen whose only button went
 * back. After 30 seconds the user now gets a way on, while the account is read exactly as before.
 * The activation hook, the gate and the wait are real; only the API, the user and the router are not.
 */
import { act, fireEvent, screen } from '@testing-library/react'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import type { FeatureReportEntry, RailOperation } from '@/types/capabilities'
import { KycFeatureActivationGate } from '../KycFeatureActivationGate'
import { ARS_SETUP_LOADER_MS } from '../useArsSetupWait'
import { KYC_ACTIVATION_SETTLE_MS, KYC_ACTIVATION_SETTLE_POLL_MS } from '../useKycFeatureActivation'

const mockAuth = jest.fn()
const mockBack = jest.fn()
const mockDegraded = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn() }),
    usePathname: () => '/add-money/argentina/manteca',
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/app/actions/kyc-feature-activation', () => ({ activateKycFeature: jest.fn() }))
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth(), useOptionalAuth: () => mockAuth() }))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => mockDegraded() }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => mockBack }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))

const { activation, addLater } = messages.kyc.paperworkVerification
const TITLE = 'Setting up ARS account'
const LONG_BODY = 'This is taking longer than usual. We’ll let you know when local transfers are ready.'
const CRYPTO = 'Add money with crypto'
const HOME = messages.common.goToHome
const READY: FeatureReportEntry = { state: 'ready', action: 'activate' }
const PENDING: FeatureReportEntry = { state: 'setting_up' }

const fetchUser = jest.fn()
const user = (accounts: Record<string, FeatureReportEntry>, userId = 'a') =>
    mockAuth.mockReturnValue({
        user: {
            user: { userId },
            identityVerification: { oneShot: true, status: 'verified' },
            capabilities: {
                rails: [],
                nextActions: [],
                restrictions: [],
                features: {
                    qr: READY,
                    card: READY,
                    bank: { ...READY, accounts: {} },
                    local: { ...READY, accounts: { ARS: READY, BRL: READY, ...accounts } },
                },
            },
        },
        fetchUser,
    })
const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))

const gate = (operation: RailOperation, currency = 'ARS') => (
    <KycFeatureActivationGate
        feature="local"
        operation={operation}
        // as MantecaAddMoney and the Manteca withdraw page mount it
        selectedCurrency={operation === 'deposit' ? currency : undefined}
        startOnArrival={operation === 'deposit' && currency === 'ARS'}
        scope={{ channel: 'bank', country: currency === 'ARS' ? 'AR' : 'BR' }}
    >
        <div>amount screen</div>
    </KycFeatureActivationGate>
)
const loader = () => screen.queryByTestId('feature-setting-up')
const controls = () =>
    jest
        .mocked(posthog.capture)
        .mock.calls.filter(([event]) => event === 'control_used')
        .map(([, props]) => props)

beforeEach(() => {
    jest.useFakeTimers()
    jest.clearAllMocks()
    localStorage.clear()
    fetchUser.mockResolvedValue(undefined)
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'report', report: { state: 'pending' } } as never)
    mockDegraded.mockReturnValue(false)
    user({ ARS: PENDING })
})
afterEach(() => jest.useRealTimers())

it.each(['deposit', 'withdraw'] as const)(
    '%s: the loader stays until 30 seconds, then gives way',
    async (operation) => {
        renderWithIntl(gate(operation))
        await advance(ARS_SETUP_LOADER_MS - 1)
        expect(loader()).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: HOME })).toBeNull()
        await advance(1)
        expect(loader()).toBeNull()
        expect(screen.getByRole('heading', { name: TITLE })).toBeVisible()
        expect(screen.getAllByText(LONG_BODY).length).toBeGreaterThan(0)
        expect(screen.queryByText(messages.common.gotIt)).toBeNull()
    }
)

it('adding money: crypto leads and Home is second; each says so to analytics', async () => {
    renderWithIntl(gate('deposit'))
    await advance(ARS_SETUP_LOADER_MS)
    const [crypto, home] = screen.getAllByRole('link')
    expect(crypto).toHaveTextContent(CRYPTO)
    expect(crypto).toHaveAttribute('href', '/add-money/crypto')
    expect(home).toHaveTextContent(HOME)
    expect(home).toHaveAttribute('href', '/home')
    fireEvent.click(crypto)
    fireEvent.click(home)
    expect(controls()).toEqual([
        { flow: 'kyc_status', screen_id: 'feature-ready', control: 'other_ways', action: 'tap' },
        { flow: 'kyc_status', screen_id: 'feature-ready', control: 'home', action: 'tap' },
    ])
    // Home is Home, not one screen back
    expect(mockBack).not.toHaveBeenCalled()
})

it('not adding money: Home is the only button', async () => {
    renderWithIntl(gate('withdraw'))
    await advance(ARS_SETUP_LOADER_MS)
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([HOME])
    expect(screen.queryByText(CRYPTO)).toBeNull()
})

it('the account opening behind the screen lets the flow through by itself', async () => {
    const { rerender } = renderWithIntl(gate('deposit'))
    await advance(ARS_SETUP_LOADER_MS)
    user({ ARS: { state: 'on' } })
    rerender(gate('deposit'))
    expect(screen.getByText('amount screen')).toBeInTheDocument()
    expect(screen.queryByText(TITLE)).toBeNull()
})

it('leaving and coming back continues the same 30 seconds', async () => {
    const first = renderWithIntl(gate('deposit'))
    await advance(20_000)
    first.unmount()
    await advance(5_000)
    const second = renderWithIntl(gate('deposit'))
    expect(loader()).toBeInTheDocument()
    await advance(5_000)
    expect(loader()).toBeNull()
    second.unmount()
    // past 30 seconds the loader does not come back at all, not even for one frame
    renderWithIntl(gate('deposit'))
    expect(loader()).toBeNull()
    expect(screen.getByRole('heading', { name: TITLE })).toBeVisible()
})

it('the 30 seconds belong to one user and end with the wait', async () => {
    const first = renderWithIntl(gate('deposit'))
    await advance(ARS_SETUP_LOADER_MS)
    first.unmount()
    user({ ARS: PENDING }, 'b')
    const other = renderWithIntl(gate('deposit'))
    expect(loader()).toBeInTheDocument()
    other.unmount()
    // the account opened: a later wait of the first user counts from its own start
    user({ ARS: { state: 'on' } })
    renderWithIntl(gate('deposit')).unmount()
    user({ ARS: PENDING })
    renderWithIntl(gate('deposit'))
    expect(loader()).toBeInTheDocument()
})

it('a screen reader hears the change from a region that was there before it', async () => {
    const { container } = renderWithIntl(gate('deposit'))
    const region = container.querySelector('span.sr-only[role="status"]')
    expect(region).toBeEmptyDOMElement()
    await advance(ARS_SETUP_LOADER_MS)
    expect(container.contains(region)).toBe(true)
    expect(region).toHaveTextContent(LONG_BODY)
})

it('the new screen does not change how the account is read: every 5 s to 2 minutes, then every 15 s', async () => {
    renderWithIntl(gate('deposit'))
    await advance(KYC_ACTIVATION_SETTLE_MS)
    const fast = KYC_ACTIVATION_SETTLE_MS / KYC_ACTIVATION_SETTLE_POLL_MS
    expect(fetchUser.mock.calls.length).toBeGreaterThanOrEqual(fast - 1)
    fetchUser.mockClear()
    await advance(60_000)
    expect(fetchUser).toHaveBeenCalledTimes(4)
    // and the wait funnel still ends at 2 minutes
    const ended = jest.mocked(posthog.capture).mock.calls.filter(([event]) => event === 'local_account_wait_ended')
    expect(ended).toEqual([
        ['local_account_wait_ended', { currency: 'ARS', outcome: 'timed_out', wait_ms: KYC_ACTIVATION_SETTLE_MS }],
    ])
})

it('an outage does not start the 30 seconds: nothing was requested behind it', async () => {
    user({})
    mockDegraded.mockReturnValue(true)
    const { rerender } = renderWithIntl(gate('deposit'))
    await advance(ARS_SETUP_LOADER_MS * 2)
    expect(activateKycFeature).not.toHaveBeenCalled()
    mockDegraded.mockReturnValue(false)
    rerender(gate('deposit'))
    await advance(ARS_SETUP_LOADER_MS - 1)
    expect(loader()).toBeInTheDocument()
    await advance(1)
    expect(loader()).toBeNull()
})

it('an outage does not erase a wait that already runs', async () => {
    const { rerender } = renderWithIntl(gate('deposit'))
    await advance(20_000)
    mockDegraded.mockReturnValue(true)
    rerender(gate('deposit'))
    await advance(10_000)
    mockDegraded.mockReturnValue(false)
    rerender(gate('deposit'))
    expect(loader()).toBeNull()
    expect(screen.getByRole('heading', { name: TITLE })).toBeVisible()
})

it('keeps nothing on the device before the user is known', async () => {
    mockAuth.mockReturnValue({ user: null, fetchUser })
    renderWithIntl(gate('deposit'))
    await advance(1_000)
    expect(localStorage).toHaveLength(0)
})

it('a start older than a day is forgotten: a new request gets its own loader', async () => {
    const day = 24 * 60 * 60_000
    renderWithIntl(gate('deposit')).unmount()
    await advance(day - 1_000)
    const sameDay = renderWithIntl(gate('deposit'))
    expect(loader()).toBeNull()
    sameDay.unmount()
    await advance(2_000)
    renderWithIntl(gate('deposit'))
    expect(loader()).toBeInTheDocument()
})

it('a browser that blocks storage still gets the buttons after 30 seconds', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get: () => {
            throw new DOMException('denied', 'SecurityError')
        },
    })
    try {
        renderWithIntl(gate('deposit'))
        await advance(ARS_SETUP_LOADER_MS - 1)
        expect(loader()).toBeInTheDocument()
        await advance(1)
        expect(screen.getByTestId('ars-setup-wait-crypto')).toBeVisible()
        expect(screen.getByTestId('ars-setup-wait-home')).toBeVisible()
    } finally {
        Object.defineProperty(globalThis, 'localStorage', original)
    }
})

it('the end of the wait leaves nothing on the device', async () => {
    const { rerender } = renderWithIntl(gate('deposit'))
    await advance(1_000)
    expect(localStorage.length).toBeGreaterThan(0)
    user({ ARS: { state: 'on' } })
    rerender(gate('deposit'))
    expect(localStorage).toHaveLength(0)
})

it('a refusal that answers the request while the new screen shows replaces it', async () => {
    user({})
    let answer!: (reply: never) => void
    jest.mocked(activateKycFeature).mockReturnValue(new Promise((resolve) => (answer = resolve as never)))
    renderWithIntl(gate('deposit'))
    await advance(ARS_SETUP_LOADER_MS)
    expect(screen.getByRole('heading', { name: TITLE })).toBeVisible()
    await act(async () =>
        answer({ kind: 'report', report: { state: 'refused', reason: 'local_residence_unsupported' } } as never)
    )
    expect(screen.getByText('ARS accounts are not available for residents of your country.')).toBeInTheDocument()
    expect(screen.queryByText(TITLE)).toBeNull()
    expect(localStorage).toHaveLength(0)
})

it('a refusal read from the profile while the new screen shows opens the flow, which owns that refusal', async () => {
    const { rerender } = renderWithIntl(gate('deposit'))
    await advance(ARS_SETUP_LOADER_MS)
    expect(screen.getByRole('heading', { name: TITLE })).toBeVisible()
    user({ ARS: { state: 'refused', reason: 'local_residence_unsupported' } })
    rerender(gate('deposit'))
    expect(screen.getByText('amount screen')).toBeInTheDocument()
    expect(screen.queryByText(TITLE)).toBeNull()
})

it('a failed start shows its retry, however long ago the wait began', async () => {
    user({})
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'failed' })
    renderWithIntl(gate('deposit'))
    await advance(ARS_SETUP_LOADER_MS)
    expect(
        screen.getByRole('button', { name: messages.kyc.paperworkVerification.loadFailed.retry })
    ).toBeInTheDocument()
    expect(screen.queryByText(TITLE)).toBeNull()
})

it('a Brazil account being set up keeps its words and its Got it', async () => {
    user({ BRL: PENDING })
    renderWithIntl(gate('deposit', 'BRL'))
    await advance(ARS_SETUP_LOADER_MS)
    expect(screen.getByText(activation.settingUpAccount.replace('{currency}', 'BRL'))).toBeInTheDocument()
    expect(screen.getByText(addLater.doneDescription.local)).toBeInTheDocument()
    expect(screen.queryByText(CRYPTO)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: messages.common.gotIt }))
    expect(mockBack).toHaveBeenCalledTimes(1)
})
