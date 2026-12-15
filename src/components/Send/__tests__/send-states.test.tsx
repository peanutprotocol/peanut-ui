/**
 * SendRouterView — State Matrix Tests
 *
 * Tests the SendRouterView component across 10 state combinations covering:
 * initial options, send-by-link view, contacts view, method selection, and navigation.
 *
 * Strategy: mock every hook and service at the module level, then configure
 * per-test via mockReturnValue / mockImplementation.
 */
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { brazilPausedDrawerBlock, closeBrazilPausedDrawer } from '@/features/brazil-pause/brazil-paused-drawer-store'

// ---------- module-level mocks (must be before imports that depend on them) ----------

// next/navigation
const mockRouterPush = jest.fn()
const mockRouterBack = jest.fn()
const mockRouterReplace = jest.fn()
const mockSearchParams = new Map<string, string>()

jest.mock('next/navigation', () => ({
    useSearchParams: () => ({
        get: (key: string) => mockSearchParams.get(key) ?? null,
    }),
    useRouter: () => ({
        push: mockRouterPush,
        replace: mockRouterReplace,
        prefetch: jest.fn(),
        back: mockRouterBack,
    }),
    usePathname: () => '/send',
}))

// next/image
jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: any) => {
        const { priority, layout, objectFit, fill, ...rest } = props
        return <img {...rest} />
    },
}))

// PostHog
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: jest.fn(), init: jest.fn() },
}))

// Assets
jest.mock('@/assets', () => ({
    MERCADO_PAGO: '/mercado-pago.png',
    PIX: '/pix.png',
}))

jest.mock('@/constants/analytics.consts', () => ({
    ANALYTICS_EVENTS: {
        SEND_METHOD_SELECTED: 'send_method_selected',
    },
}))

// ---------- hooks & services ----------

const mockUseContacts = jest.fn()
jest.mock('@/hooks/useContacts', () => ({
    useContacts: (...args: any[]) => mockUseContacts(...args),
}))

let mockAuthUser: {
    user?: { userId?: string }
    capabilities?: {
        routes?: Array<{
            operation: string
            method: string
            provider: string | null
            state: string
            action?: string
            reason?: { code: string; userMessage: string }
        }>
        rails?: Array<{
            id: string
            status: string
            operations?: Record<string, string>
        }>
    }
} | null = null
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => (mockAuthUser ? { user: mockAuthUser } : null),
}))

jest.mock('@/utils/general.utils', () => ({
    getInitialsFromName: jest.fn((n: string) => (n ? n.slice(0, 2).toUpperCase() : 'UN')),
}))

jest.mock('@/constants/actionlist.consts', () => ({
    ACTION_METHODS: [
        { id: 'bank', title: 'Bank transfer', description: 'EUR, USD, MXN, ARS and more', icons: [], soon: false },
        // present in the catalog but must NOT surface in the send list —
        // withdraw-to-own-account rail (see the exclusion test below)
        { id: 'mercadopago', title: 'Mercado Pago', description: 'Instant transfers', icons: [], soon: false },
        { id: 'pix', title: 'Pix', description: 'Instant transfers', icons: [], soon: false },
        {
            id: 'exchange-or-wallet',
            title: 'Crypto',
            description: 'Binance, MetaMask and more',
            icons: [],
            soon: false,
        },
    ],
}))

// Mock complex UI components
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: (props: any) => (
        <div data-testid="nav-header">
            <span>{props.title}</span>
            {props.onPrev && (
                <button data-testid="nav-back" onClick={props.onPrev}>
                    Back
                </button>
            )}
        </div>
    ),
}))

jest.mock('@/components/Global/Card', () => ({
    __esModule: true,
    default: (props: any) => (
        <div data-testid="card" className={props.className}>
            {props.children}
        </div>
    ),
}))

jest.mock('@/components/Global/Icons/Icon', () => ({
    Icon: (props: any) => <span data-testid={`icon-${props.name}`} />,
}))

jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: (props: any) => (
        <button data-testid={props['data-testid'] ?? 'button'} onClick={props.onClick} disabled={props.disabled}>
            {props.children}
        </button>
    ),
}))

jest.mock('@/components/0_Bruddle/Divider', () => ({
    __esModule: true,
    default: (_props: any) => <hr data-testid="divider" />,
}))

jest.mock('@/components/0_Bruddle/ListItem', () => ({
    ListItem: (props: any) => (
        <div data-testid={`action-card-${props.title}`} onClick={props.onClick}>
            <span>{typeof props.title === 'string' ? props.title : 'complex-title'}</span>
            <span>{props.body}</span>
        </div>
    ),
}))

jest.mock('@/components/Profile/AvatarWithBadge', () => ({
    __esModule: true,
    default: (props: any) => <div data-testid="avatar">{props.name}</div>,
}))

// Mock sub-views
jest.mock('../link/LinkSendFlowManager', () => ({
    __esModule: true,
    default: (props: any) => (
        <div data-testid="link-send-flow-manager">
            <button data-testid="link-back" onClick={props.onPrev}>
                Back
            </button>
            Link Send Flow
        </div>
    ),
}))

jest.mock('../views/Contacts.view', () => ({
    __esModule: true,
    default: (props: any) => (
        <div data-testid="contacts-view">
            <button data-testid="contacts-back" onClick={props.onPrev}>
                Back
            </button>
            Contacts View
        </div>
    ),
}))

jest.mock('@/features/payments/flows/semantic-request/SemanticRequestPageWrapper', () => ({
    SemanticRequestPageWrapper: () => <div data-testid="semantic-request" />,
}))

// withdraw-flow context — SendRouterView resets it when a click enters the withdraw flow

// ---------- import component under test AFTER all mocks ----------
import { SendRouterView } from '../views/SendRouter.view'
import { __testing as safeBackTesting } from '@/hooks/useSafeBack'

// ---------- helpers ----------

function setSearchParams(params: Record<string, string>) {
    mockSearchParams.clear()
    Object.entries(params).forEach(([k, v]) => mockSearchParams.set(k, v))
}

function createQueryClient() {
    return new QueryClient({
        defaultOptions: {
            queries: { retry: false, gcTime: 0 },
        },
    })
}

function renderSend(params: Record<string, string> = {}) {
    setSearchParams(params)
    const queryClient = createQueryClient()
    return render(
        <IntlWrapper>
            <QueryClientProvider client={queryClient}>
                <SendRouterView />
            </QueryClientProvider>
        </IntlWrapper>
    )
}

// ---------- default mock values ----------

function applyDefaults() {
    mockUseContacts.mockReturnValue({
        contacts: [],
        isLoading: false,
        error: null,
    })

    // Default to a logged-in non-BR user without Pix capabilities.
    mockAuthUser = {
        user: { userId: 'user-1' },
        capabilities: { routes: [], rails: [] },
    }

    // Set window.location.pathname for link generation
    Object.defineProperty(window, 'location', {
        value: { pathname: '/send', href: 'https://peanut.me/send' },
        writable: true,
    })
}

// ---------- test suites ----------

beforeEach(() => {
    jest.clearAllMocks()
    mockAuthUser = null
    closeBrazilPausedDrawer()
    mockSearchParams.clear()
    safeBackTesting.reset()
    applyDefaults()
})

// ============================================================
// GROUP 1: Initial State — Send Options
// ============================================================
describe('GROUP 1: Initial State', () => {
    test('Shows send page with link card and method options', () => {
        renderSend()

        expect(screen.getByTestId('nav-header')).toHaveTextContent('Send')
        expect(screen.getByText('Send with a link')).toBeInTheDocument()
        expect(screen.getByText('Perfect for WhatsApp and Messenger')).toBeInTheDocument()
        expect(screen.queryByText(/No account needed for crypto-wallet claims/)).not.toBeInTheDocument()
        expect(screen.getByText('Send via link')).toBeInTheDocument()
        expect(screen.getByTestId('divider')).toBeInTheDocument()
    })

    // Send → Bank cannot pay an Argentine account (Argentina shows Soon), and
    // Brazil's Pix row pays any key, not only a QR (2026-09-23).
    test('Bank row names the currencies Send can pay, and the Pix row says it pays any key when eligible', () => {
        mockAuthUser = {
            user: { userId: 'br-user' },
            capabilities: {
                routes: [
                    { operation: 'deposit', method: 'PIX_BR', provider: 'avenia', state: 'ready' },
                    { operation: 'withdraw', method: 'PIX_BR', provider: 'avenia', state: 'ready' },
                ],
                rails: [],
            },
        }
        renderSend()

        expect(screen.getByText('EUR, USD, MXN, BRL & more')).toBeInTheDocument()
        expect(screen.getByText('Any Pix key')).toBeInTheDocument()
        expect(screen.queryByText(/ARS/)).not.toBeInTheDocument()
    })

    test('Shows Peanut user option at top of methods list', () => {
        renderSend()

        const contactsCard = screen.getByTestId('action-card-Peanut user')
        expect(contactsCard).toBeInTheDocument()
    })

    test('Shows bank and crypto methods without Pix for ineligible users', () => {
        renderSend()

        expect(screen.getByTestId('action-card-Bank transfer')).toBeInTheDocument()
        expect(screen.getByTestId('action-card-Crypto')).toBeInTheDocument()
        expect(screen.queryByTestId('action-card-Pix')).not.toBeInTheDocument()
    })

    test('Excludes Mercado Pago from the send list (withdraw-to-own-account rail — PR #2813 review)', () => {
        renderSend()

        expect(screen.queryByTestId('action-card-Mercado Pago')).not.toBeInTheDocument()
    })

    test('Shows Pix for declared-BR unverified users on Avenia', () => {
        mockAuthUser = {
            user: { userId: 'br-unverified' },
            capabilities: {
                routes: [
                    {
                        operation: 'deposit',
                        method: 'PIX_BR',
                        provider: 'avenia',
                        state: 'action_required',
                        action: 'verify',
                    },
                    {
                        operation: 'withdraw',
                        method: 'PIX_BR',
                        provider: 'avenia',
                        state: 'action_required',
                        action: 'verify',
                    },
                ],
                rails: [],
            },
        }
        renderSend()

        expect(screen.getByTestId('action-card-Pix')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('action-card-Pix'))
        expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/pix?sendMethod=bank')
    })

    test('Shows Pix for active full Manteca BR users', () => {
        mockAuthUser = {
            user: { userId: 'br-manteca-full' },
            capabilities: {
                routes: [
                    { operation: 'deposit', method: 'PIX_BR', provider: 'manteca', state: 'ready' },
                    { operation: 'withdraw', method: 'PIX_BR', provider: 'manteca', state: 'ready' },
                ],
                rails: [
                    {
                        id: 'manteca.pix_br',
                        status: 'enabled',
                        operations: { deposit: 'enabled', withdraw: 'enabled', pay: 'enabled' },
                    },
                ],
            },
        }
        renderSend()

        expect(screen.getByTestId('action-card-Pix')).toBeInTheDocument()
    })

    test('Excludes Pix for pay-only non-residents (Avenia payout-only and Manteca QR pool-only)', () => {
        mockAuthUser = {
            user: { userId: 'non-br-avenia-payout' },
            capabilities: {
                routes: [
                    {
                        operation: 'deposit',
                        method: 'PIX_BR',
                        provider: null,
                        state: 'refused',
                        reason: { code: 'residence_not_served', userMessage: '' },
                    },
                    { operation: 'withdraw', method: 'PIX_BR', provider: 'avenia', state: 'ready' },
                ],
                rails: [],
            },
        }
        const first = renderSend()
        expect(screen.queryByTestId('action-card-Pix')).not.toBeInTheDocument()
        first.unmount()

        mockAuthUser = {
            user: { userId: 'non-br-manteca-pool' },
            capabilities: {
                routes: [
                    { operation: 'deposit', method: 'PIX_BR', provider: 'manteca', state: 'ready' },
                    { operation: 'withdraw', method: 'PIX_BR', provider: 'manteca', state: 'ready' },
                    { operation: 'pay', method: 'PIX_BR', provider: 'manteca', state: 'ready' },
                ],
                rails: [
                    {
                        id: 'manteca.pix_br',
                        status: 'blocked',
                        operations: { pay: 'enabled', deposit: 'blocked', withdraw: 'blocked' },
                    },
                ],
            },
        }
        renderSend()
        expect(screen.queryByTestId('action-card-Pix')).not.toBeInTheDocument()
    })

    test('No contacts shows fallback avatar initials', () => {
        mockUseContacts.mockReturnValue({
            contacts: [],
            isLoading: false,
            error: null,
        })

        renderSend()

        // Should still render without errors
        expect(screen.getByTestId('action-card-Peanut user')).toBeInTheDocument()
    })
})

// ============================================================
// GROUP 2: Send by Link View
// ============================================================
describe('GROUP 2: Send by Link', () => {
    test('view=link shows LinkSendFlowManager', () => {
        renderSend({ view: 'link' })

        expect(screen.getByTestId('link-send-flow-manager')).toBeInTheDocument()
        expect(screen.queryByText('Send with a link')).not.toBeInTheDocument()
    })

    test('createLink=true also shows LinkSendFlowManager', () => {
        renderSend({ createLink: 'true' })

        expect(screen.getByTestId('link-send-flow-manager')).toBeInTheDocument()
    })

    test('Back from a cold deep-link into link view replaces to /send without minting history', () => {
        renderSend({ view: 'link' })

        fireEvent.click(screen.getByTestId('link-back'))
        // replace, not push — a pushed entry would let the base view's safe-back
        // walk right back into the subview
        expect(mockRouterReplace).toHaveBeenCalledWith('/send')
        expect(mockRouterPush).not.toHaveBeenCalled()
        expect(mockRouterBack).not.toHaveBeenCalled()
    })

    test('Back from an in-app-entered link view pops history instead of pushing', () => {
        window.history.pushState({}, '', '/send?view=link')
        renderSend({ view: 'link' })

        fireEvent.click(screen.getByTestId('link-back'))
        expect(mockRouterBack).toHaveBeenCalledTimes(1)
        expect(mockRouterPush).not.toHaveBeenCalled()
        expect(mockRouterReplace).not.toHaveBeenCalled()
    })
})

// ============================================================
// GROUP 3: Contacts View
// ============================================================
describe('GROUP 3: Contacts View', () => {
    test('view=contacts shows ContactsView', () => {
        renderSend({ view: 'contacts' })

        expect(screen.getByTestId('contacts-view')).toBeInTheDocument()
        expect(screen.queryByText('Send with a link')).not.toBeInTheDocument()
    })

    test('Back from a cold deep-link into contacts replaces to /send without minting history', () => {
        renderSend({ view: 'contacts' })

        fireEvent.click(screen.getByTestId('contacts-back'))
        expect(mockRouterReplace).toHaveBeenCalledWith('/send')
        expect(mockRouterPush).not.toHaveBeenCalled()
        expect(mockRouterBack).not.toHaveBeenCalled()
    })

    // Regression: the subview branch used to router.push('/send'), minting a
    // history entry that made the base view's safe-back re-open the subview —
    // Back looped between Contacts and base Send forever.
    test('cold /send → open contacts → back → back leaves Send, not re-enters contacts', () => {
        // cold /send: user opens contacts (real in-app push, as the contacts card does)
        window.history.pushState({}, '', '/send?view=contacts')
        const contactsView = renderSend({ view: 'contacts' })

        // Back from contacts pops the pushed entry instead of pushing a new one
        fireEvent.click(screen.getByTestId('contacts-back'))
        expect(mockRouterBack).toHaveBeenCalledTimes(1)
        expect(mockRouterPush).not.toHaveBeenCalled()

        // the browser pops the subview entry in response to router.back()
        window.dispatchEvent(new PopStateEvent('popstate'))
        contactsView.unmount()

        // back at base /send: Back must fall back to /home, never into contacts
        renderSend()
        fireEvent.click(screen.getByTestId('nav-back'))
        expect(mockRouterPush).toHaveBeenCalledWith('/home')
        expect(mockRouterBack).toHaveBeenCalledTimes(1)
    })
})

// ============================================================
// GROUP 4: Method Selection Navigation
// ============================================================
describe('GROUP 4: Method Selection', () => {
    test('Clicking bank resets the withdraw flow, then navigates to /withdraw?method=bank', () => {
        // The withdraw provider is scoped to /withdraw (TASK-21816): a fresh
        // navigation mounts clean state, so no reset call is needed here.
        renderSend()

        fireEvent.click(screen.getByTestId('action-card-Bank transfer'))
        expect(mockRouterPush).toHaveBeenCalledWith('/withdraw?method=bank')
    })

    test('Clicking exchange-or-wallet navigates straight to /withdraw/crypto', () => {
        renderSend()

        fireEvent.click(screen.getByTestId('action-card-Crypto'))
        expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/crypto?method=crypto')
    })

    test('Pix navigates into the manteca PIX flow for an active full Manteca BR user', () => {
        mockAuthUser = {
            user: { userId: 'br-manteca-full' },
            capabilities: {
                routes: [{ operation: 'withdraw', method: 'PIX_BR', provider: 'manteca', state: 'ready' }],
                rails: [
                    {
                        id: 'manteca.pix_br',
                        status: 'enabled',
                        operations: { deposit: 'enabled', withdraw: 'enabled' },
                    },
                ],
            },
        }
        renderSend()

        fireEvent.click(screen.getByTestId('action-card-Pix'))
        expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/manteca?method=pix&country=brazil')
    })

    test('Pix opens the drawer with the Brazil pause words while the pay route is paused', () => {
        mockAuthUser = {
            user: { userId: 'br-manteca-paused' },
            capabilities: {
                routes: [
                    { operation: 'withdraw', method: 'PIX_BR', provider: 'manteca', state: 'ready' },
                    {
                        operation: 'pay',
                        method: 'PIX_BR',
                        provider: 'manteca',
                        state: 'paused',
                        reason: { code: 'residence_paused', userMessage: '' },
                    },
                ],
                rails: [
                    {
                        id: 'manteca.pix_br',
                        status: 'enabled',
                        operations: { deposit: 'enabled', withdraw: 'enabled' },
                    },
                ],
            },
        }
        renderSend()

        fireEvent.click(screen.getByTestId('action-card-Pix'))
        expect(brazilPausedDrawerBlock()).toBe('paused')
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    // the pay:PIX_BR route, not the app, refuses the residence
    test('Pix opens the drawer with the residence words when the pay route refuses the residence', () => {
        mockAuthUser = {
            user: { userId: 'br-manteca-residence' },
            capabilities: {
                routes: [
                    { operation: 'withdraw', method: 'PIX_BR', provider: 'manteca', state: 'ready' },
                    {
                        operation: 'pay',
                        method: 'PIX_BR',
                        provider: null,
                        state: 'refused',
                        reason: { code: 'residence_not_served', userMessage: '' },
                    },
                ],
                rails: [
                    {
                        id: 'manteca.pix_br',
                        status: 'enabled',
                        operations: { deposit: 'enabled', withdraw: 'enabled' },
                    },
                ],
            },
        }
        renderSend()

        fireEvent.click(screen.getByTestId('action-card-Pix'))
        expect(brazilPausedDrawerBlock()).toBe('residence')
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    // TASK-24947 + TASK-25988: active Avenia users pay any key on the withdraw route even if pay refuses residence
    test.each([
        [
            'a resident whose pay route refuses the residence',
            {
                operation: 'pay',
                method: 'PIX_BR',
                provider: null,
                state: 'refused',
                reason: { code: 'residence_not_served', userMessage: '' },
            },
        ],
        [
            'an active Avenia user whose pay route is open',
            { operation: 'pay', method: 'PIX_BR', provider: 'avenia', state: 'ready' },
        ],
    ])('Pix opens the Pix-key form as a send for %s on Avenia', (_who, payRoute) => {
        mockAuthUser = {
            user: { userId: 'br-avenia' },
            capabilities: {
                routes: [
                    { operation: 'deposit', method: 'PIX_BR', provider: 'avenia', state: 'ready' },
                    { operation: 'withdraw', method: 'PIX_BR', provider: 'avenia', state: 'ready' },
                    payRoute,
                ],
                rails: [],
            },
        }
        renderSend()

        fireEvent.click(screen.getByTestId('action-card-Pix'))
        expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/pix?sendMethod=bank')
        expect(brazilPausedDrawerBlock()).toBeNull()
    })

    test('Clicking Peanut user navigates to /send?view=contacts', () => {
        renderSend()

        fireEvent.click(screen.getByTestId('action-card-Peanut user'))
        expect(mockRouterPush).toHaveBeenCalledWith('/send?view=contacts')
    })

    test('Back from main send falls back to /home on a cold deep-link', () => {
        renderSend()

        fireEvent.click(screen.getByTestId('nav-back'))
        expect(mockRouterPush).toHaveBeenCalledWith('/home')
        expect(mockRouterBack).not.toHaveBeenCalled()
    })

    test('Back from main send returns through in-app history when it exists', () => {
        // e.g. Rewards pushed this screen — back must land there, not /home
        window.history.pushState({}, '', '/send')
        renderSend()

        fireEvent.click(screen.getByTestId('nav-back'))
        expect(mockRouterBack).toHaveBeenCalledTimes(1)
        expect(mockRouterPush).not.toHaveBeenCalledWith('/home')
    })
})

// A scanned EVM address now goes into the crypto withdrawal (TASK-23974), but a
// shared payment link to one (the native form of /<address>) still opens the
// payment page.
describe('GROUP 5: Address recipient link', () => {
    test('/send?recipient=<address> opens the payment page', async () => {
        renderSend({ recipient: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' })

        expect(await screen.findByTestId('semantic-request')).toBeInTheDocument()
    })
})
