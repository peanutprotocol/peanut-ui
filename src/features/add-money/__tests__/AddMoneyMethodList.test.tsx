/** @jest-environment jsdom */
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import { renderWithIntl } from '@/test-utils/intl'
import type { AddMoneyPickerMethod, AddMoneyRowStates, BankRowState, LocalRowState } from '../addMoneyMethods'
import { AddMoneyMethodList } from '../AddMoneyMethodList'

// What each Add row says and opens in each state (TASK-25133, spec 6.5). A row keeps its title and subtitle in
// every state; only the pill changes (Aleks, 29 Nov). Which state a report gives is addMoneyRowStates.test.ts.

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }), usePathname: () => '/add-money' }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
// Kushagra's titles and subtitles, the same in every state
const BANK = 'Bank transferFrom your bank account'
const BANK_UNDER_REVIEW = 'Bank transferUnder review by our provider — usually a few minutes, or longer'
const BANK_NOT_APPROVED = 'Bank transferOur provider did not approve this'
const ARS = 'ARSMercado Pago or your bank'
const ARS_UNDER_REVIEW = 'ARSUnder review by our provider — usually a few minutes, or longer'
const ARS_NOT_APPROVED = 'ARSOur provider did not approve this'
const AVAILABLE: LocalRowState = { word: 'available', beforeIdCheck: false }
let mockPickerMethods: AddMoneyPickerMethod[]
let mockRows: AddMoneyRowStates
let mockResidence: string[]
let mockPixPaused: boolean
jest.mock('../useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({
        pickerMethods: mockPickerMethods,
        pixPaused: mockPixPaused,
        isLoading: false,
        residenceIso2s: mockResidence,
        rows: mockRows,
    }),
}))

let urlUpdates: UrlUpdateEvent[]
beforeEach(() => {
    mockPush.mockClear()
    urlUpdates = []
    mockPickerMethods = ['ars', 'bank', 'crypto']
    mockRows = { bank: { kind: 'not-asked' }, ars: AVAILABLE, pix: AVAILABLE }
    mockResidence = []
    mockPixPaused = false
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
    ])('shows no pill when none is asked, and opens the bank hub in %s', (_, residence) => {
        mockResidence = residence
        const bank = withBank({ kind: 'not-asked' })
        expect(bank.textContent).toBe(BANK)
        fireEvent.click(bank)
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fadd-money')
        expect(mockPush).not.toHaveBeenCalledWith(expect.stringContaining('step=claim'))
    })

    it.each([
        ['getting_ready', BANK, 'Getting ready'],
        ['under_review', BANK_UNDER_REVIEW, 'Under review'],
        ['action_needed', 'Bank transferOne more step needed', 'Action needed'],
        ['not_approved', BANK_NOT_APPROVED, 'Not approved'],
    ] as const)(
        'shows %s as a pill with its state copy, and opens the Accounts drawer',
        async (word, expectedBody, pill) => {
            const bank = withBank({ kind: 'status', word })
            expect(bank.textContent).toBe(`${expectedBody}${pill}`)
            fireEvent.click(bank)
            await waitFor(() => expect(lastDrawer()).toEqual(['accounts', null]))
            expect(mockPush).not.toHaveBeenCalled()
        }
    )

    it('sorts under_review and not_approved bank rows after working rows and hides the navigation chevron', () => {
        for (const word of ['under_review', 'not_approved'] as const) {
            mockPickerMethods = ['bank', 'crypto']
            mockRows = { ...mockRows, bank: { kind: 'status', word } }
            const { unmount } = render()
            const keys = screen.getAllByTestId(/^add-money-method-/).map((node) => node.dataset.testid)
            expect(keys).toEqual(['add-money-method-crypto', 'add-money-method-bank'])
            expect(row('bank').querySelector('svg[data-icon="chevron-right"], .lucide-chevron-right')).toBeNull()
            unmount()
        }
    })

    it('shows the specific one-line action summary on an action_needed bank row and routes accept-tos directly', () => {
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
        expect(row('bank').textContent).toBe('Bank transferReview provider termsAction needed')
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
        ['getting_ready', ARS, 'Getting ready'],
        ['under_review', ARS_UNDER_REVIEW, 'Under review'],
        ['action_needed', 'ARSOne more step needed', 'Action needed'],
        ['not_approved', ARS_NOT_APPROVED, 'Not approved'],
    ] as const)(
        'shows %s as a pill with its state copy and opens its account drawer',
        async (word, expectedBody, pill) => {
            const ars = withArs({ word, beforeIdCheck: false })
            expect(ars.textContent).toBe(`${expectedBody}${pill}`)
            fireEvent.click(ars)
            await waitFor(() => expect(lastDrawer()).toEqual(['account', 'ARS']))
        }
    )

    it('opens after the ID check before it', async () => {
        const ars = withArs({ word: 'not_set_up', beforeIdCheck: true })
        expect(ars.textContent).toBe(ARS)
        fireEvent.click(ars)
        await waitFor(() => expect(lastDrawer()).toEqual(['after-id-check', 'ARS']))
    })

    it('reads the Pix row the same way, by its BRL state', async () => {
        mockPickerMethods = ['pix', 'bank', 'crypto']
        mockRows = { ...mockRows, pix: { word: 'action_needed', beforeIdCheck: false, actionSummary: 'addTaxId' } }
        render()
        expect(row('pix').textContent).toBe('PixAdd tax IDAction needed')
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
