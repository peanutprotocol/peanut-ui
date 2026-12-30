import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { withNuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import type { ContextType, ReactNode } from 'react'
import { USER } from '@/constants/query.consts'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import type { AddMoneyPickerMethod, AddMoneyRowStates } from '@/features/add-money/addMoneyMethods'
import { saveLastDepositMethod } from '@/features/add-money/lastUsedAddMethod'
import { isCapacitor } from '@/utils/capacitor'
import { AuthContext } from '@/context/authContext'
import { HomeActionDrawers } from '../components/HomeActionDrawers'
import { resetBottomNavVisibilityForTests, useBottomNavHidden } from '@/utils/bottom-nav-visibility'
import { brazilPausedDrawerBlock, closeBrazilPausedDrawer } from '@/features/brazil-pause/brazil-paused-drawer-store'

let lastTosProps: { visible: boolean; onAccepted?: () => void; onComplete: () => void; actionKey?: string } | null =
    null
jest.mock('@/components/Kyc/BridgeTosStep', () => ({
    BridgeTosStep: (props: {
        visible: boolean
        onAccepted?: () => void
        onComplete: () => void
        actionKey?: string
    }) => {
        lastTosProps = props
        return props.visible ? <div data-testid="bridge-tos-step" /> : null
    },
}))

const NavProbe = () => <span data-testid="nav-hidden">{String(useBottomNavHidden())}</span>

// F-28: the real nuqs pipeline runs (parser, enum validation, url writes) via
// the official testing adapter — the old suite mocked all of nuqs, so the
// ?drawer= URL contract was asserted nowhere.

const mockPush = jest.fn()
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
}))

jest.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}))

jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isCapacitor: jest.fn(() => false),
}))

jest.mock('@/hooks/useAppHaptic', () => ({
    useAppHaptic: () => ({ triggerHaptic: jest.fn() }),
}))

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))

// Get-paid is dark until Bridge grants the Virtual Accounts SKU, so the bank
// row has two truths and both have to hold.
let depositAccountsEnabled = true
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({
    useDepositAccountsEnabled: () => depositAccountsEnabled,
}))

// Home's Add drawer renders the Add picker's rows (TASK-25133); which rows resolve is
// useAddMoneyReadiness.test.ts, what each row says is AddMoneyPicker.test.tsx
const AVAILABLE = { word: 'available', beforeIdCheck: false } as const
let mockPickerMethods: AddMoneyPickerMethod[] = ['bank', 'crypto']
let mockRows: AddMoneyRowStates
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({
        pickerMethods: mockPickerMethods,
        rows: mockRows,
        isLoading: false,
        residenceIso2s: [],
        standingEnabled: true,
    }),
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

let queryClient: QueryClient
const makeWrapper = (options: Parameters<typeof withNuqsTestingAdapter>[0]) => {
    const NuqsWrapper = withNuqsTestingAdapter(options)
    return function Wrapper({ children }: { children: ReactNode }) {
        return (
            <QueryClientProvider client={queryClient}>
                <NuqsWrapper>{children}</NuqsWrapper>
            </QueryClientProvider>
        )
    }
}

beforeEach(() => {
    queryClient = new QueryClient()
    lastTosProps = null
    jest.clearAllMocks()
    resetBottomNavVisibilityForTests()
    closeBrazilPausedDrawer()
    depositAccountsEnabled = true
    jest.mocked(isCapacitor).mockReturnValue(false)
    mockPickerMethods = ['bank', 'crypto']
    mockRows = { bank: { kind: 'works' }, ars: AVAILABLE, pix: AVAILABLE }
    localStorage.clear()
})

const returning: { entry: 'drawer' | 'picker' } = { entry: 'drawer' }
const firstTime: { entry: 'drawer' | 'picker' } = { entry: 'picker' }
const renderWithUrl = (search: string, onUrlUpdate?: (e: UrlUpdateEvent) => void, addMoney = returning) =>
    render(<HomeActionDrawers addMoney={{ ...addMoney, isLoading: false }} />, {
        wrapper: makeWrapper({ searchParams: search, onUrlUpdate }),
    })

describe('HomeActionDrawers', () => {
    it('renders nothing when no drawer param is set', () => {
        renderWithUrl('')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('URL contract: the key is `drawer` and values outside the enum read as closed', () => {
        renderWithUrl('?drawer=nonsense')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('opens the send drawer from ?drawer=send with 2 rows when Pix is ineligible and routes on click after clearing the param', async () => {
        const urlUpdates: UrlUpdateEvent[] = []
        renderWithUrl('?drawer=send', (e) => urlUpdates.push(e))

        const rows = screen.getAllByTestId(/^home-drawer-send-/)
        expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
            'home-drawer-send-send-friends',
            'home-drawer-send-withdraw',
        ])
        expect(screen.queryByTestId('home-drawer-send-pix')).not.toBeInTheDocument()
        expect(screen.getByText('sendToFriends')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('home-drawer-send-withdraw'))
        // push must wait for the queued url reset (coderabbit #2780)
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/withdraw'))
        // the drawer param was cleared from the URL before routing
        expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBeNull()
    })

    describe('Send drawer Pix row (TASK-25988)', () => {
        type AuthValue = NonNullable<ContextType<typeof AuthContext>>
        const renderSendWithUser = (
            user: AuthValue['user'],
            search = '?drawer=send',
            onUrlUpdate?: (e: UrlUpdateEvent) => void
        ) =>
            render(
                <AuthContext.Provider value={{ user } as AuthValue}>
                    <HomeActionDrawers addMoney={{ ...returning, isLoading: false }} />
                </AuthContext.Provider>,
                { wrapper: makeWrapper({ searchParams: search, onUrlUpdate }) }
            )

        it('prepends Pix first for an Avenia user and routes to /withdraw/pix?sendMethod=bank after clearing drawer', async () => {
            const urlUpdates: UrlUpdateEvent[] = []
            renderSendWithUser(
                {
                    user: { userId: 'br-avenia' },
                    capabilities: {
                        routes: [
                            {
                                operation: 'deposit',
                                method: 'PIX_BR',
                                provider: 'avenia',
                                state: 'ready',
                                candidates: [],
                            },
                            {
                                operation: 'withdraw',
                                method: 'PIX_BR',
                                provider: 'avenia',
                                state: 'ready',
                                candidates: [],
                            },
                        ],
                        rails: [],
                        nextActions: [],
                        restrictions: [],
                    },
                } as unknown as AuthValue['user'],
                '?drawer=send',
                (e) => urlUpdates.push(e)
            )

            const rows = screen.getAllByTestId(/^home-drawer-send-/)
            expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
                'home-drawer-send-pix',
                'home-drawer-send-send-friends',
                'home-drawer-send-withdraw',
            ])
            expect(rows[0]).toHaveTextContent('pix')
            expect(rows[0]).toHaveTextContent('pixKeyDescription')

            fireEvent.click(rows[0])
            await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/withdraw/pix?sendMethod=bank'))
            expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBeNull()
        })

        it('prepends Pix first for an active full Manteca BR user and routes to Manteca Pix-key flow', async () => {
            const urlUpdates: UrlUpdateEvent[] = []
            renderSendWithUser(
                {
                    user: { userId: 'br-manteca-full' },
                    capabilities: {
                        routes: [
                            {
                                operation: 'withdraw',
                                method: 'PIX_BR',
                                provider: 'manteca',
                                state: 'ready',
                                candidates: [],
                            },
                        ],
                        rails: [
                            {
                                id: 'manteca.pix_br',
                                provider: 'manteca',
                                method: 'PIX_BR',
                                channel: 'bank',
                                country: 'BR',
                                currency: 'BRL',
                                status: 'enabled',
                                operations: { deposit: 'enabled', withdraw: 'enabled' },
                            },
                        ],
                        nextActions: [],
                        restrictions: [],
                    },
                } as unknown as AuthValue['user'],
                '?drawer=send',
                (e) => urlUpdates.push(e)
            )

            const rows = screen.getAllByTestId(/^home-drawer-send-/)
            expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
                'home-drawer-send-pix',
                'home-drawer-send-send-friends',
                'home-drawer-send-withdraw',
            ])

            fireEvent.click(rows[0])
            await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/withdraw/manteca?method=pix&country=brazil'))
            expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBeNull()
        })

        it('opens the Brazil paused drawer instead of pushing when Manteca pay route is blocked', async () => {
            renderSendWithUser({
                user: { userId: 'br-manteca-blocked' },
                capabilities: {
                    routes: [
                        {
                            operation: 'withdraw',
                            method: 'PIX_BR',
                            provider: 'manteca',
                            state: 'ready',
                            candidates: [],
                        },
                        {
                            operation: 'pay',
                            method: 'PIX_BR',
                            provider: 'manteca',
                            state: 'paused',
                            reason: { code: 'residence_paused', userMessage: '' },
                            candidates: [],
                        },
                    ],
                    rails: [
                        {
                            id: 'manteca.pix_br',
                            provider: 'manteca',
                            method: 'PIX_BR',
                            channel: 'bank',
                            country: 'BR',
                            currency: 'BRL',
                            status: 'enabled',
                            operations: { deposit: 'enabled', withdraw: 'enabled' },
                        },
                    ],
                    nextActions: [],
                    restrictions: [],
                },
            } as unknown as AuthValue['user'])

            fireEvent.click(screen.getByTestId('home-drawer-send-pix'))
            await waitFor(() => expect(brazilPausedDrawerBlock()).toBe('paused'))
            expect(mockPush).not.toHaveBeenCalled()
        })
    })

    it('shows the Add picker rows and opens the bank hub after clearing the drawer', async () => {
        const urlUpdates: UrlUpdateEvent[] = []
        renderWithUrl('?drawer=add', (event) => urlUpdates.push(event))

        const rows = screen.getAllByTestId(/^home-drawer-add-/)
        expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
            'home-drawer-add-bank',
            'home-drawer-add-crypto',
        ])
        expect(rows[0]).toHaveTextContent('bankTransfer')
        expect(rows[0]).toHaveTextContent('bankDetails')

        fireEvent.click(rows[0])
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank'))
        expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBeNull()
        expect(mockCapture).not.toHaveBeenCalled()
    })

    it("opens the Accounts drawer in place of Home's drawer for an account under review", async () => {
        const urlUpdates: UrlUpdateEvent[] = []
        mockRows = { ...mockRows, bank: { kind: 'status', word: 'under_review' } }
        // with memory, as the app's URL: the drawer change and the Accounts drawer write one after the other
        render(<HomeActionDrawers addMoney={{ ...returning, isLoading: false }} />, {
            wrapper: makeWrapper({
                searchParams: '?drawer=add',
                hasMemory: true,
                onUrlUpdate: (event) => urlUpdates.push(event),
            }),
        })

        fireEvent.click(screen.getByTestId('home-drawer-add-bank'))
        await waitFor(() => expect(urlUpdates.at(-1)?.searchParams.get('verification')).toBe('accounts'))
        expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBeNull()
        expect(mockPush).not.toHaveBeenCalled()
    })

    describe('the last used method', () => {
        const ids = () => screen.getAllByTestId(/^home-drawer-add-/).map((row) => row.getAttribute('data-testid'))

        it('shows no Last used pill before any deposit completed', () => {
            renderWithUrl('?drawer=add')
            expect(screen.queryByText('lastUsed')).not.toBeInTheDocument()
        })

        // Kush, 27 Nov: "last used" is the last completed deposit, never a tap
        it('does not remember a tap alone', async () => {
            const first = renderWithUrl('?drawer=add')
            fireEvent.click(screen.getByTestId('home-drawer-add-crypto'))
            await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/add-money/crypto?returnTo=%2Fhome'))
            first.unmount()

            renderWithUrl('?drawer=add')
            expect(screen.queryByText('lastUsed')).not.toBeInTheDocument()
            expect(ids()).toEqual(['home-drawer-add-bank', 'home-drawer-add-crypto'])
        })

        // Hugo, via Kush 28 Nov: one list, the Last used pill on its row instead of a section
        it('leads with the method of the last completed deposit and marks only that row Last used', () => {
            saveLastDepositMethod('crypto')
            renderWithUrl('?drawer=add')
            expect(ids()).toEqual(['home-drawer-add-crypto', 'home-drawer-add-bank'])
            expect(screen.getAllByText('lastUsed')).toHaveLength(1)
            expect(screen.getByTestId('home-drawer-add-crypto')).toHaveTextContent('lastUsed')
            expect(screen.queryByRole('heading', { name: 'lastUsed' })).not.toBeInTheDocument()
        })

        // one pill per row: a row's state outranks Last used
        it('keeps the state pill on a last used row that waits, never stacking Last used beside it', () => {
            saveLastDepositMethod('bank')
            mockRows = { ...mockRows, bank: { kind: 'status', word: 'under_review' } }
            renderWithUrl('?drawer=add')
            expect(ids()).toEqual(['home-drawer-add-bank', 'home-drawer-add-crypto'])
            expect(screen.queryByText('lastUsed')).not.toBeInTheDocument()
            expect(screen.getByTestId('home-drawer-add-bank')).toHaveTextContent('badgeUnderReview')
        })

        it('ignores a stored method this user no longer has, and keeps every row', () => {
            localStorage.setItem('peanut-last-add-method', JSON.stringify('ars'))
            renderWithUrl('?drawer=add')
            expect(screen.queryByText('lastUsed')).not.toBeInTheDocument()
            expect(ids()).toEqual(['home-drawer-add-bank', 'home-drawer-add-crypto'])
        })
    })

    it('opens the Pix deposit directly (Aleks, 2026-11-16)', async () => {
        mockPickerMethods = ['pix', 'bank', 'crypto']
        renderWithUrl('?drawer=add')

        fireEvent.click(screen.getByTestId('home-drawer-add-pix'))
        // Pix has one currency: no chooser of one BRL row in between (TASK-25033)
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/add-money/pix?returnTo=%2Fhome'))
    })

    // The owner, 24 Nov (TASK-25350). Which peso gates offer the row: useAddMoneyReadiness.test.ts
    describe('the ARS row', () => {
        beforeEach(() => {
            mockPickerMethods = ['ars', 'bank', 'crypto']
        })

        it('leads the drawer with the AR flag and opens the peso top-up directly', async () => {
            const urlUpdates: UrlUpdateEvent[] = []
            renderWithUrl('?drawer=add', (event) => urlUpdates.push(event))

            const rows = screen.getAllByTestId(/^home-drawer-add-/)
            expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
                'home-drawer-add-ars',
                'home-drawer-add-bank',
                'home-drawer-add-crypto',
            ])
            expect(rows[0]).toHaveTextContent('ARS')
            expect(decodeURIComponent(rows[0].querySelector('img')?.getAttribute('src') ?? '')).toContain(
                '/flags/ar.svg'
            )

            fireEvent.click(rows[0])
            // one currency: no chooser of one ARS row in between
            await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/add-money/argentina/manteca?returnTo=%2Fhome'))
            expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBeNull()
        })

        it('carries returnTo onto the peso top-up', async () => {
            const origin = '/profile/exchange-rate?from=USD&to=ARS'
            renderWithUrl(`?drawer=add&returnTo=${encodeURIComponent(origin)}`)
            fireEvent.click(screen.getByTestId('home-drawer-add-ars'))
            await waitFor(() =>
                expect(mockPush).toHaveBeenCalledWith(
                    `/add-money/argentina/manteca?returnTo=${encodeURIComponent(origin)}`
                )
            )
        })

        it('opens the native form of the top-up in the app, which has no country route', async () => {
            jest.mocked(isCapacitor).mockReturnValue(true)
            renderWithUrl('?drawer=add')
            fireEvent.click(screen.getByTestId('home-drawer-add-ars'))
            await waitFor(() =>
                expect(mockPush).toHaveBeenCalledWith('/add-money?country=argentina&view=manteca&returnTo=%2Fhome')
            )
        })
    })

    it('does not redirect or show stale rows while an old Add link checks readiness', () => {
        render(<HomeActionDrawers addMoney={{ ...firstTime, isLoading: true }} />, {
            wrapper: makeWrapper({ searchParams: '?drawer=add' }),
        })
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(mockReplace).not.toHaveBeenCalled()
    })

    it('routes an old Add drawer link to the full picker for a first-time user', async () => {
        const origin = '/profile/exchange-rate?from=USD&to=EUR'
        renderWithUrl(`?drawer=add&returnTo=${encodeURIComponent(origin)}`, undefined, firstTime)
        await waitFor(() =>
            expect(mockReplace).toHaveBeenCalledWith(`/add-money?returnTo=${encodeURIComponent(origin)}`)
        )
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('carries returnTo onto the crypto destination and clears it from home', async () => {
        const urlUpdates: UrlUpdateEvent[] = []
        const origin = '/profile/exchange-rate?from=USD&to=EUR'
        renderWithUrl(`?drawer=add&returnTo=${encodeURIComponent(origin)}`, (e) => urlUpdates.push(e))

        fireEvent.click(screen.getByTestId('home-drawer-add-crypto'))
        await waitFor(() =>
            expect(mockPush).toHaveBeenCalledWith(`/add-money/crypto?returnTo=${encodeURIComponent(origin)}`)
        )
        const last = urlUpdates[urlUpdates.length - 1]
        expect(last.searchParams.get('drawer')).toBeNull()
        expect(last.searchParams.get('returnTo')).toBeNull()
    })

    it.each([
        ['link', '/request', 'bank'],
        ['bank', '/add-money?method=bank', 'link'],
    ])('routes the first request action (%s) and ignores the other during dismissal', async (first, path, other) => {
        const urlUpdates: UrlUpdateEvent[] = []
        renderWithUrl('?drawer=request', (e) => urlUpdates.push(e))

        // both ways to be paid are offered on one screen
        expect(screen.getByText('shareRequestLink')).toBeInTheDocument()
        expect(screen.getByText('shareBankDetails')).toBeInTheDocument()
        // A description is a sentence. Cut to one line it lost half of itself in
        // pt-BR and es-419, so it wraps.
        expect(screen.getByText('shareBankDetailsDescription')).toHaveClass('whitespace-normal')
        expect(screen.getByText('shareBankDetailsDescription')).not.toHaveClass('truncate')

        const second = screen.getByTestId(`home-drawer-request-share-${other}`)
        fireEvent.click(screen.getByTestId(`home-drawer-request-share-${first}`))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith(path))
        // The closed sheet can remain mounted during its exit. Back must land on Home.
        expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBeNull()
        expect(second.closest('[inert]')).not.toBeNull()
        fireEvent.click(second)
        expect(mockPush).toHaveBeenCalledTimes(1)
    })

    it('drops the bank-details row from the request drawer while get-paid is off', () => {
        depositAccountsEnabled = false
        renderWithUrl('?drawer=request')

        expect(screen.getByTestId('home-drawer-request-share-link')).toBeInTheDocument()
        expect(screen.queryByTestId('home-drawer-request-share-bank')).not.toBeInTheDocument()
    })

    it('carries a query-bearing returnTo onto the bank hub', async () => {
        // The origin holds its own query string, so the value has to survive
        // encoding whole — an unencoded `&to=EUR` would arrive as a separate
        // param and the back button would land on half a URL.
        const origin = '/profile/exchange-rate?from=USD&to=EUR'
        renderWithUrl(`?drawer=add&returnTo=${encodeURIComponent(origin)}`)

        fireEvent.click(screen.getByTestId('home-drawer-add-bank'))
        await waitFor(() =>
            expect(mockPush).toHaveBeenCalledWith(`/add-money?method=bank&returnTo=${encodeURIComponent(origin)}`)
        )
    })

    it('hides the bottom nav while open and releases the hold once closed', async () => {
        render(
            <>
                <NavProbe />
                <HomeActionDrawers addMoney={{ ...returning, isLoading: false }} />
            </>,
            { wrapper: makeWrapper({ searchParams: '?drawer=send' }) }
        )

        expect(screen.getByTestId('nav-hidden')).toHaveTextContent('true')

        fireEvent.click(screen.getByTestId('home-drawer-send-withdraw'))
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/withdraw'))
        await waitFor(() => expect(screen.getByTestId('nav-hidden')).toHaveTextContent('false'))
    })

    it('leaves the bottom nav alone when no drawer is open', () => {
        render(
            <>
                <NavProbe />
                <HomeActionDrawers addMoney={{ ...returning, isLoading: false }} />
            </>,
            { wrapper: makeWrapper({ searchParams: '' }) }
        )
        expect(screen.getByTestId('nav-hidden')).toHaveTextContent('false')
    })

    it('invalidates user and deposit-accounts queries when one-tap Bridge terms are accepted', async () => {
        const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries')
        mockRows = {
            ...mockRows,
            bank: {
                kind: 'status',
                word: 'action_needed',
                actionSummary: 'acceptTerms',
                actionCurrency: 'USD',
                actionKey: 'accept-tos',
            },
        }
        renderWithUrl('?drawer=add')
        fireEvent.click(screen.getByTestId('home-drawer-add-bank'))
        await waitFor(() => expect(screen.getByTestId('bridge-tos-step')).toBeInTheDocument())
        expect(lastTosProps?.actionKey).toBe('accept-tos')
        lastTosProps?.onAccepted?.()
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [USER] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
    })
})
