/** @jest-environment jsdom */
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import { renderWithIntl } from '@/test-utils/intl'
import type { AddMoneyPickerMethod, AddMoneyRowStates, BankRowState, LocalRowState } from '../addMoneyMethods'
import { AddMoneyMethodList } from '../AddMoneyMethodList'
import type { WorkingRouteKind } from '../workingRoute'

// What each Add row says and opens in each state (TASK-25133, spec 6.5). A row keeps its title and subtitle in
// every state; only the pill changes (Aleks, 29 Nov). Which state a report gives is addMoneyRowStates.test.ts.

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }), usePathname: () => '/add-money' }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
// Kushagra's titles and subtitles, the same in every state (design.md standing strings)
const BANK = 'Bank transferFrom your bank account'
const ARS = 'ARSMercado Pago or your bank'
const AVAILABLE: LocalRowState = { word: 'available', beforeIdCheck: false }
let mockPickerMethods: AddMoneyPickerMethod[]
let mockRows: AddMoneyRowStates
let mockResidence: string[]
let mockPixPaused: boolean
let mockArsRefused: boolean
let mockPixRefused: boolean
let mockIsLoading: boolean
jest.mock('../useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({
        pickerMethods: mockPickerMethods,
        pixPaused: mockPixPaused,
        arsRefused: mockArsRefused,
        pixRefused: mockPixRefused,
        isLoading: mockIsLoading,
        residenceIso2s: mockResidence,
        rows: mockRows,
    }),
}))

// TASK-25694: a bank row not set up mounts the launcher, which sets bank up or opens Bridge's terms
jest.mock('@/features/paperwork-verification/components/BankSetupLauncher', () => ({
    BankSetupLauncher: ({
        nested,
        openPage,
        onDone,
    }: {
        nested?: boolean
        openPage: () => void
        onDone?: () => void
    }) => (
        <div>
            <button data-testid="bank-setup-launcher" data-nested={String(!!nested)} onClick={openPage} />
            <button data-testid="bank-setup-launcher-done" onClick={onDone} />
        </div>
    ),
}))

let urlUpdates: UrlUpdateEvent[]
beforeEach(() => {
    mockPush.mockClear()
    mockCapture.mockClear()
    urlUpdates = []
    mockPickerMethods = ['ars', 'bank', 'crypto']
    mockRows = { bank: { kind: 'not-asked' }, ars: AVAILABLE, pix: AVAILABLE }
    mockResidence = []
    mockPixPaused = false
    mockArsRefused = false
    mockPixRefused = false
    mockIsLoading = false
})

const render = (returnTo = '/add-money', bankReturnTo?: string | null) =>
    renderWithIntl(
        <NuqsTestingAdapter onUrlUpdate={(event) => urlUpdates.push(event)}>
            <AddMoneyMethodList returnTo={returnTo} bankReturnTo={bankReturnTo} />
        </NuqsTestingAdapter>
    )
const row = (key: string) => screen.getByTestId(`add-money-method-${key}`)
const lastDrawer = () => {
    const params = urlUpdates.at(-1)?.searchParams
    return params ? [params.get('verification'), params.get('verificationFor')] : null
}

describe('the chosen method in the funnel', () => {
    it('counts a crypto tap once, as crypto', () => {
        render()
        fireEvent.click(row('crypto'))
        expect(mockCapture.mock.calls).toEqual([['deposit_method_selected', { method_type: 'crypto' }]])
    })

    // bank is counted on the country pick, with the country
    it('counts nothing on a bank tap', () => {
        render()
        fireEvent.click(row('bank'))
        expect(mockCapture).not.toHaveBeenCalled()
    })
})

describe('the bank row', () => {
    const withBank = (bank: BankRowState) => {
        mockRows = { ...mockRows, bank }
        render()
        return row('bank')
    }

    // Release 171 review round 2: a claim screen opened from here had no list behind it, so Back left Add money and
    // no other currency was reachable; Colombia landed on the paused COP account. The hub lists the home account first.
    it.each([
        ['Spain', ['ES']],
        ['Mexico', ['MX']],
        ['the US', ['US']],
        ['Colombia, whose COP account can be paused', ['CO']],
        ['Argentina, whose peso way in is a transfer, not an account', ['AR']],
        ['Brazil, whose Pix is a transfer, not an account', ['BR']],
        ['no residence on file', []],
    ])('shows no pill when none is asked, and sets bank up in place in %s', (_, residence) => {
        mockResidence = residence
        const bank = withBank({ kind: 'not-asked' })
        expect(bank.textContent).toBe(BANK)
        expect(screen.queryByTestId('bank-setup-launcher')).toBeNull()
        fireEvent.click(bank)
        // no page: the row reads "Getting ready" next, or Bridge's terms open first (Aleks, 2026-12-04)
        expect(screen.getByTestId('bank-setup-launcher')).toHaveAttribute('data-nested', 'false')
        expect(mockPush).not.toHaveBeenCalled()
        // an identity of the older flow sets nothing up here: the launcher opens the hub, as the row did before
        fireEvent.click(screen.getByTestId('bank-setup-launcher'))
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fadd-money')
        expect(mockPush).not.toHaveBeenCalledWith(expect.stringContaining('step=claim'))
    })

    it("opens Bridge's terms as a nested drawer from inside a drawer", () => {
        mockRows = { ...mockRows, bank: { kind: 'not-asked' } }
        renderWithIntl(
            <NuqsTestingAdapter>
                <AddMoneyMethodList returnTo="/home" inDrawer />
            </NuqsTestingAdapter>
        )
        fireEvent.click(row('bank'))
        expect(screen.getByTestId('bank-setup-launcher')).toHaveAttribute('data-nested', 'true')
    })

    it('unmounts BankSetupLauncher when setup finishes or closes so polling does not leak', () => {
        const bank = withBank({ kind: 'not-asked' })
        fireEvent.click(bank)
        expect(screen.getByTestId('bank-setup-launcher')).toBeInTheDocument()

        fireEvent.click(screen.getByTestId('bank-setup-launcher-done'))
        expect(screen.queryByTestId('bank-setup-launcher')).toBeNull()
    })

    it.each([
        ['getting_ready', 'Getting ready'],
        ['under_review', 'Under review'],
        ['action_needed', 'Action needed'],
        ['not_approved', 'Not approved'],
    ] as const)(
        'keeps its title and subtitle, shows %s as a pill, and opens the Accounts drawer',
        async (word, pill) => {
            const bank = withBank({ kind: 'status', word })
            expect(bank.textContent).toBe(`${BANK}${pill}`)
            fireEvent.click(bank)
            await waitFor(() => expect(lastDrawer()).toEqual(['accounts', null]))
            expect(mockPush).not.toHaveBeenCalled()
        }
    )

    it('keeps row order per design.md and hides the navigation chevron on under_review and not_approved rows', () => {
        for (const word of ['under_review', 'not_approved'] as const) {
            mockPickerMethods = ['bank', 'crypto']
            mockRows = { ...mockRows, bank: { kind: 'status', word } }
            const { unmount } = render()
            const keys = screen.getAllByTestId(/^add-money-method-/).map((node) => node.dataset.testid)
            expect(keys).toEqual(['add-money-method-bank', 'add-money-method-crypto'])
            expect(row('bank').querySelector('svg[data-icon="chevron-right"], .lucide-chevron-right')).toBeNull()
            unmount()
        }
    })

    it('routes an accept-tos action_needed bank row straight to Bridge terms in one tap', () => {
        const onAcceptTerms = jest.fn()
        mockRows = {
            ...mockRows,
            bank: {
                kind: 'status',
                word: 'action_needed',
                actionSummary: 'acceptTerms',
                actionCurrency: 'EUR',
                actionKey: 'accept-tos:sepa',
            },
        }
        renderWithIntl(
            <NuqsTestingAdapter onUrlUpdate={(event) => urlUpdates.push(event)}>
                <AddMoneyMethodList returnTo="/add-money" onAcceptTerms={onAcceptTerms} />
            </NuqsTestingAdapter>
        )
        expect(row('bank').textContent).toBe(`${BANK}Action needed`)
        fireEvent.click(row('bank'))
        expect(onAcceptTerms).toHaveBeenCalledWith({ currency: 'EUR', actionKey: 'accept-tos:sepa' })
        expect(urlUpdates).toEqual([])
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('shows no pill once one works, and opens the bank hub', () => {
        const bank = withBank({ kind: 'works' })
        expect(bank.textContent).toBe(BANK)
        fireEvent.click(bank)
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fadd-money')
    })

    it('opens after the ID check before it, through its drawer', async () => {
        const bank = withBank({ kind: 'before-id-check' })
        expect(bank.textContent).toBe(BANK)
        fireEvent.click(bank)
        await waitFor(() => expect(lastDrawer()).toEqual(['after-id-check', 'bank']))
    })
})

describe('a local transfer row', () => {
    const withArs = (ars: LocalRowState) => {
        mockRows = { ...mockRows, ars }
        render()
        return row('ars')
    }

    it('says nothing more when it works, and opens the deposit', () => {
        const ars = withArs(AVAILABLE)
        expect(ars.textContent).toBe(ARS)
        fireEvent.click(ars)
        expect(mockPush).toHaveBeenCalledWith('/add-money/argentina/manteca?returnTo=%2Fadd-money')
    })

    it('shows no pill while not set up, and opens today’s flow, which sets it up', () => {
        const ars = withArs({ word: 'not_set_up', beforeIdCheck: false })
        expect(ars.textContent).toBe(ARS)
        fireEvent.click(ars)
        expect(mockPush).toHaveBeenCalledWith('/add-money/argentina/manteca?returnTo=%2Fadd-money')
    })

    it.each([
        ['getting_ready', 'Getting ready'],
        ['under_review', 'Under review'],
        ['action_needed', 'Action needed'],
        ['not_approved', 'Not approved'],
    ] as const)('keeps its title and subtitle, shows %s as a pill and opens its account drawer', async (word, pill) => {
        const ars = withArs({ word, beforeIdCheck: false })
        expect(ars.textContent).toBe(`${ARS}${pill}`)
        fireEvent.click(ars)
        await waitFor(() => expect(lastDrawer()).toEqual(['account', 'ARS']))
    })

    it('opens after the ID check before it', async () => {
        const ars = withArs({ word: 'not_set_up', beforeIdCheck: true })
        expect(ars.textContent).toBe(ARS)
        fireEvent.click(ars)
        await waitFor(() => expect(lastDrawer()).toEqual(['after-id-check', 'ARS']))
    })

    it('reads the Pix row the same way, by its BRL state', async () => {
        mockPickerMethods = ['pix', 'bank', 'crypto']
        mockRows = { ...mockRows, pix: { word: 'action_needed', beforeIdCheck: false } }
        render()
        expect(row('pix').textContent).toBe('PixScan or copy codeAction needed')
        fireEvent.click(row('pix'))
        await waitFor(() => expect(lastDrawer()).toEqual(['account', 'BRL']))
    })
})

// the page after the ID check: an "Action needed" row starts its step at once, not the drawer before it
it('starts the step of an "Action needed" row when the caller takes it, and opens nothing else', () => {
    const onStep = jest.fn()
    mockRows = {
        bank: { kind: 'status', word: 'action_needed' },
        ars: { word: 'action_needed', beforeIdCheck: false },
        pix: AVAILABLE,
    }
    renderWithIntl(
        <NuqsTestingAdapter onUrlUpdate={(event) => urlUpdates.push(event)}>
            <AddMoneyMethodList returnTo="/verified" onStep={onStep} />
        </NuqsTestingAdapter>
    )
    fireEvent.click(row('bank'))
    fireEvent.click(row('ars'))
    expect(onStep.mock.calls).toEqual([['bank'], ['ARS']])
    expect(urlUpdates).toEqual([])
    expect(mockPush).not.toHaveBeenCalled()
})

// blind QA, release 171: under the Brazil pause the Pix row vanished; a paused COP showed as Paused
it('keeps a paused Pix row after the bank row, Paused, and opens the Pix page that says why', () => {
    mockPickerMethods = ['bank', 'crypto']
    mockPixPaused = true
    render()
    const keys = screen.getAllByTestId(/^add-money-method-/).map((node) => node.dataset.testid)
    expect(keys).toEqual(['add-money-method-bank', 'add-money-method-pix', 'add-money-method-crypto'])
    expect(row('pix').textContent).toBe('PixScan or copy codePaused')
    fireEvent.click(row('pix'))
    expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/add-money\/pix\?/))
})

it('shows Crypto with its subtitle and no pill', () => {
    render()
    expect(row('crypto').textContent).toBe('CryptoFrom wallets or exchanges')
})

it('opens the bank hub with no returnTo when the caller has no origin (Home)', () => {
    mockRows = { ...mockRows, bank: { kind: 'works' } }
    render('/home', null)
    fireEvent.click(row('bank'))
    expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank')
})

it('runs onNavigate only before route navigation, never when opening a verification drawer', async () => {
    const onNavigate = jest.fn(() => Promise.resolve())
    mockRows = { ...mockRows, bank: { kind: 'status', word: 'getting_ready' } }
    renderWithIntl(
        <NuqsTestingAdapter onUrlUpdate={(event) => urlUpdates.push(event)}>
            <AddMoneyMethodList returnTo="/verified" onNavigate={onNavigate} />
        </NuqsTestingAdapter>
    )
    fireEvent.click(row('bank'))
    await waitFor(() => expect(lastDrawer()).toEqual(['accounts', null]))
    expect(onNavigate).not.toHaveBeenCalled()

    fireEvent.click(row('crypto'))
    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/add-money/crypto?returnTo=%2Fverified'))
})

it('switches a preparing ARS row to tappable deposit once enabled', async () => {
    mockRows = { ...mockRows, ars: { word: 'getting_ready', beforeIdCheck: false } }
    const view = render('/verified')
    expect(row('ars').textContent).toBe(`${ARS}Getting ready`)
    fireEvent.click(row('ars'))
    await waitFor(() => expect(lastDrawer()).toEqual(['account', 'ARS']))
    expect(mockPush).not.toHaveBeenCalled()

    mockRows = { ...mockRows, ars: AVAILABLE }
    view.rerender(
        <NuqsTestingAdapter onUrlUpdate={(event) => urlUpdates.push(event)}>
            <AddMoneyMethodList returnTo="/verified" />
        </NuqsTestingAdapter>
    )
    expect(row('ars').textContent).toBe(ARS)
    fireEvent.click(row('ars'))
    expect(mockPush).toHaveBeenCalledWith('/add-money/argentina/manteca?returnTo=%2Fverified')
})

it('keeps a failed ARS row visible as Not approved (never Getting ready) and opens its account drawer', async () => {
    mockPickerMethods = ['bank', 'crypto']
    mockArsRefused = true
    // Even if a stale row word were getting_ready, arsRefused must render Not approved.
    mockRows = { ...mockRows, ars: { word: 'getting_ready', beforeIdCheck: false } }
    render('/verified')
    const keys = screen.getAllByTestId(/^add-money-method-/).map((node) => node.dataset.testid)
    expect(keys).toEqual(['add-money-method-ars', 'add-money-method-bank', 'add-money-method-crypto'])
    expect(row('ars').textContent).toBe(`${ARS}Not approved`)
    expect(row('ars').textContent).not.toContain('Getting ready')
    fireEvent.click(row('ars'))
    await waitFor(() => expect(lastDrawer()).toEqual(['account', 'ARS']))
})

it('keeps a failed Pix row visible before bank as Not approved (never Getting ready) and opens its account drawer', async () => {
    mockPickerMethods = ['bank', 'crypto']
    mockPixRefused = true
    mockRows = { ...mockRows, pix: { word: 'getting_ready', beforeIdCheck: false } }
    render('/verified')
    const keys = screen.getAllByTestId(/^add-money-method-/).map((node) => node.dataset.testid)
    expect(keys).toEqual(['add-money-method-pix', 'add-money-method-bank', 'add-money-method-crypto'])
    expect(row('pix').textContent).toBe('PixScan or copy codeNot approved')
    expect(row('pix').textContent).not.toContain('Getting ready')
    fireEvent.click(row('pix'))
    await waitFor(() => expect(lastDrawer()).toEqual(['account', 'BRL']))
})

// TASK-26181: on the page after the ID check a route that works comes before a refused bank
describe('workingRoute', () => {
    const REFUSED: BankRowState = { kind: 'status', word: 'not_approved' }
    const list = (workingRoute?: WorkingRouteKind) => (
        <NuqsTestingAdapter>
            <AddMoneyMethodList returnTo="/verified" workingRoute={workingRoute} />
        </NuqsTestingAdapter>
    )
    const order = () =>
        screen.getAllByTestId(/^add-money-method-/).map((node) => node.dataset.testid!.replace('add-money-method-', ''))

    it('leads, and a refused bank row goes last with the same title and subtitle', () => {
        mockPickerMethods = ['bank', 'pix', 'crypto']
        mockRows = { ...mockRows, bank: REFUSED }
        renderWithIntl(list('pix'))
        expect(order()).toEqual(['pix', 'crypto', 'bank'])
        expect(row('bank').textContent).toBe(`${BANK}Not approved`)
    })

    // Chip, ui#4818: a local row that waits, is paused or was refused is no way to add money either
    it.each([
        ['a paused Pix', () => (mockPixPaused = true), ['crypto', 'pix', 'bank']],
        ['a refused Pix', () => (mockPixRefused = true), ['crypto', 'pix', 'bank']],
        ['a refused ARS', () => (mockArsRefused = true), ['crypto', 'ars', 'bank']],
        ['a Pix outage', () => (mockPickerMethods = ['pix', 'bank', 'crypto']), ['crypto', 'pix', 'bank']],
        [
            'an ARS under review',
            () => {
                mockPickerMethods = ['ars', 'bank', 'crypto']
                mockRows = { ...mockRows, ars: { word: 'under_review', beforeIdCheck: false } }
            },
            ['crypto', 'ars', 'bank'],
        ],
    ])('%s does not come before crypto, which works', (_case, set, expected) => {
        mockPickerMethods = ['bank', 'crypto']
        mockRows = { ...mockRows, bank: REFUSED }
        set()
        renderWithIntl(list('crypto'))
        expect(order()).toEqual(expected)
    })

    it('keeps the order everywhere else, and for a bank row that is not refused', () => {
        mockRows = { ...mockRows, bank: REFUSED }
        const other = renderWithIntl(list())
        expect(order()).toEqual(['ars', 'bank', 'crypto'])
        other.unmount()
        mockRows = { ...mockRows, bank: { kind: 'status', word: 'under_review' } }
        renderWithIntl(list('crypto'))
        expect(order()).toEqual(['ars', 'bank', 'crypto'])
    })

    it.each([
        ['a refusal that arrives later', { kind: 'status', word: 'getting_ready' }, REFUSED, ['ars', 'bank', 'crypto']],
        ['a refusal that is lifted', REFUSED, { kind: 'works' }, ['ars', 'crypto', 'bank']],
    ] as [string, BankRowState, BankRowState, string[]][])('%s moves no row', (_case, first, then, expected) => {
        mockRows = { ...mockRows, bank: first }
        const view = renderWithIntl(list('ars'))
        expect(order()).toEqual(expected)
        mockRows = { ...mockRows, bank: then }
        view.rerender(list('ars'))
        expect(order()).toEqual(expected)
    })

    it('a local row that stops working later moves no row', () => {
        mockPickerMethods = ['pix', 'bank', 'crypto']
        mockRows = { ...mockRows, bank: REFUSED }
        const view = renderWithIntl(list('pix'))
        mockPickerMethods = ['bank', 'crypto']
        mockPixPaused = true
        view.rerender(list('crypto'))
        expect(order()).toEqual(['pix', 'crypto', 'bank'])
    })

    it('waits for the first loaded rows before it sets the order', () => {
        mockIsLoading = true
        const view = renderWithIntl(list('ars'))
        mockIsLoading = false
        mockRows = { ...mockRows, bank: REFUSED }
        view.rerender(list('ars'))
        expect(order()).toEqual(['ars', 'crypto', 'bank'])
    })
})
