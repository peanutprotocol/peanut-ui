/**
 * @jest-environment jsdom
 *
 * guest-invite-offer-badge and guest-invite-no-offer (TASK-25478, TASK-25435) reach the invite page states they
 * name: the page reads the fixture's route query, its invite lookup and inviter profile through the real fixture
 * responder, the visitor country the capture serves for /api/geo-country, and the clock at the fixture's `now`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, screen, waitFor } from '@testing-library/react'
import InvitesPage from '@/components/Invites/InvitesPage'
import { FIXTURES } from '@/dev/fixtures/registry'
import { SCREENS } from '@/dev/screens/catalogue'
import { renderWithIntl } from '@/test-utils/intl'

let mockSearch = ''
let mockVisitorCountry: string | null = null
let mockCountryReads = 0

jest.mock('@/constants/dev-tools.consts', () => ({ DEV_TOOLS_ENABLED: true }))
jest.mock('@/utils/api-fetch', () => {
    const respond = (path: string, options?: RequestInit) =>
        jest.requireActual('@/dev/fixtures/respond').fixtureRespond(path, options)
    return { apiFetch: respond, serverFetch: respond }
})
// the capture answers /api/geo-country with the fixture's country; this stands in for that answer
jest.mock('@/features/setup/country-signals', () => ({
    ...jest.requireActual('@/features/setup/country-signals'),
    fetchEdgeCountry: async () => {
        mockCountryReads++
        return mockVisitorCountry
    },
}))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
    useSearchParams: () => new URLSearchParams(mockSearch),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: null, isFetchingUser: false, fetchUser: jest.fn() }),
}))
jest.mock('@/hooks/useLogin', () => ({ useLogin: () => ({ handleLoginClick: jest.fn(), isLoggingIn: false }) }))
jest.mock('@/hooks/useGuestStoreHandoff', () => ({
    useGuestStoreHandoff: () => ({ interceptGuestCta: () => false, storeHandoffModal: null, handoffActive: false }),
}))
jest.mock('@/components/0_Bruddle/Toast', () => ({
    ...jest.requireActual('@/components/0_Bruddle/Toast'),
    useToast: () => ({ error: jest.fn(), success: jest.fn() }),
}))
jest.mock('@/components/Setup/Views/LoginRecoveryDrawer', () => ({ LoginRecoveryDrawer: () => null }))
jest.mock('@/components/Global/UnsupportedBrowserModal', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Invites/InvitesPageLayout', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() }, capture: jest.fn() }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))

// jsdom has no fetch Response; the fixture responder and the demo api build theirs with this one
class TestResponse {
    status: number
    constructor(
        private body: unknown,
        init?: { status?: number }
    ) {
        this.status = init?.status ?? 200
    }
    headers = { get: () => 'application/json' }
    get ok() {
        return this.status >= 200 && this.status < 300
    }
    json() {
        return Promise.resolve(typeof this.body === 'string' ? JSON.parse(this.body) : this.body)
    }
    text() {
        return Promise.resolve(typeof this.body === 'string' ? this.body : JSON.stringify(this.body))
    }
    clone() {
        return this
    }
}

const OFFER = 'Get $10 back on your first $100 spent with the Peanut Card or QR. Offer ends 7 Jan.'
const PLAIN = 'Create your wallet through this link and start sending and receiving money globally.'
const originalResponse = global.Response

beforeAll(() => {
    global.Response = TestResponse as unknown as typeof Response
})
afterAll(() => {
    global.Response = originalResponse
})
afterEach(() => {
    jest.useRealTimers()
    sessionStorage.clear()
    localStorage.clear()
    window.history.replaceState({}, '', '/')
})

function openFixture(name: string) {
    const fixture = FIXTURES[name]
    const route = new URL(fixture.route, 'http://fixture.local')
    mockSearch = route.search
    mockVisitorCountry = fixture.geoCountry ?? null
    mockCountryReads = 0
    window.history.replaceState({}, '', `${fixture.route}&__fixture=${name}`)
    // only Date is faked, so the offer window is the fixture's while waits keep real timers
    jest.useFakeTimers({
        now: new Date(fixture.now!),
        doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setInterval', 'setTimeout', 'clearTimeout'],
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithIntl(
        <QueryClientProvider client={client}>
            <InvitesPage />
        </QueryClientProvider>
    )
}

describe('guest invite fixtures', () => {
    it.each(['guest-invite-offer-badge', 'guest-invite-no-offer'])('%s is captured at its own instant', (name) => {
        expect(SCREENS.find((entry) => entry.id === `fixture-${name}`)?.now).toBe(FIXTURES[name].now)
    })

    it('guest-invite-offer-badge: the shared badge row above the title and the friend offer line', async () => {
        openFixture('guest-invite-offer-badge')
        const row = await screen.findByTestId('shared-badge-row')
        expect(row).toHaveTextContent('alice earned Beta Tester')
        expect(row).toHaveTextContent("They're in the lab with us. Early enough to be part of the experiment.")
        const title = screen.getByRole('heading', { name: 'alice invited you to Peanut' })
        expect(row.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        await waitFor(() => expect(screen.getByText(OFFER)).toBeInTheDocument())
        expect(screen.queryByText(PLAIN)).not.toBeInTheDocument()
    })

    it('guest-invite-no-offer: a visitor outside Latin America sees the usual line and no offer', async () => {
        openFixture('guest-invite-no-offer')
        expect(await screen.findByRole('heading', { name: 'alice invited you to Peanut' })).toBeInTheDocument()
        // the page asked where the visitor is and got Germany, not a missing answer
        await waitFor(() => expect(mockCountryReads).toBe(1))
        await act(async () => {})
        expect(screen.getByText(PLAIN)).toBeInTheDocument()
        expect(screen.queryByText(OFFER)).not.toBeInTheDocument()
        expect(screen.queryByTestId('shared-badge-row')).not.toBeInTheDocument()
    })
})
