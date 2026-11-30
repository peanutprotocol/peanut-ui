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
const ARS = 'ARSMercado Pago or your bank'
const AVAILABLE: LocalRowState = { word: 'available', beforeIdCheck: false }
let mockPickerMethods: AddMoneyPickerMethod[]
let mockRows: AddMoneyRowStates
let mockStandingEnabled: boolean
let mockResidence: string[]
jest.mock('../useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({
        pickerMethods: mockPickerMethods,
        isLoading: false,
        residenceIso2s: mockResidence,
        rows: mockRows,
        standingEnabled: mockStandingEnabled,
    }),
}))

let urlUpdates: UrlUpdateEvent[]
beforeEach(() => {
    mockPush.mockClear()
    urlUpdates = []
    mockPickerMethods = ['ars', 'bank', 'crypto']
    mockRows = { bank: { kind: 'not-asked' }, ars: AVAILABLE, pix: AVAILABLE }
    mockStandingEnabled = true
    mockResidence = []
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

    // Release 171 UX audit F5: the US dollar claim screen was the answer for every residence
    it.each([
        ['Spain', 'ES', 'SEPA_EU'],
        ['Mexico', 'MX', 'SPEI_MX'],
        ['the US', 'US', 'ACH_US'],
    ])('shows no pill when none is asked; in %s it opens the claim screen of the home account', (_, iso2, corridor) => {
        mockResidence = [iso2]
        const bank = withBank({ kind: 'not-asked' })
        expect(bank.textContent).toBe(BANK)
        fireEvent.click(bank)
        expect(mockPush).toHaveBeenCalledWith(
            `/add-money?method=bank&step=claim&corridor=${corridor}&returnTo=%2Fadd-money`
        )
    })

    it.each([
        ['Argentina, whose peso way in is a transfer, not an account', ['AR']],
        ['Brazil, whose Pix is a transfer, not an account', ['BR']],
        ['no residence on file', []],
        ['a residence with no account of its own', ['NG']],
    ])('opens the bank hub, with every currency, for %s', (_, residence) => {
        mockResidence = residence
        fireEvent.click(withBank({ kind: 'not-asked' }))
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fadd-money')
    })

    it('opens the bank hub when standing accounts are off, so there is nothing to claim', () => {
        mockStandingEnabled = false
        mockResidence = ['ES']
        fireEvent.click(withBank({ kind: 'not-asked' }))
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fadd-money')
    })

    it('says Getting ready as a pill and does nothing on a tap', () => {
        const bank = withBank({ kind: 'status', word: 'getting_ready' })
        expect(bank.textContent).toBe(`${BANK}Getting ready`)
        fireEvent.click(bank)
        expect(mockPush).not.toHaveBeenCalled()
        expect(urlUpdates).toHaveLength(0)
    })

    it.each([
        ['under_review', 'Under review'],
        ['action_needed', 'Action needed'],
        ['not_approved', 'Not approved'],
    ] as const)('shows %s as a pill under the same subtitle, and opens the Accounts drawer', async (word, pill) => {
        const bank = withBank({ kind: 'status', word })
        expect(bank.textContent).toBe(`${BANK}${pill}`)
        fireEvent.click(bank)
        await waitFor(() => expect(lastDrawer()).toEqual(['accounts', null]))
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

    it('says Getting ready as a pill and does nothing on a tap', () => {
        const ars = withArs({ word: 'getting_ready', beforeIdCheck: false })
        expect(ars.textContent).toBe(`${ARS}Getting ready`)
        fireEvent.click(ars)
        expect(mockPush).not.toHaveBeenCalled()
    })

    it.each([
        ['under_review', 'Under review'],
        ['action_needed', 'Action needed'],
        ['not_approved', 'Not approved'],
    ] as const)('shows %s as a pill and opens its account drawer', async (word, pill) => {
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
