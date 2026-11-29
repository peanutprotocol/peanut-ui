/** @jest-environment jsdom */
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import { renderWithIntl } from '@/test-utils/intl'
import type { AddMoneyPickerMethod, AddMoneyRowStates, BankRowState, LocalRowState } from '../addMoneyMethods'
import { AddMoneyMethodList } from '../AddMoneyMethodList'

// What each Add row says and opens in each state (TASK-25133, spec 6.5). Which state a report gives is
// addMoneyRowStates.test.ts.

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }), usePathname: () => '/add-money' }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
const AVAILABLE: LocalRowState = { word: 'available', beforeIdCheck: false }
let mockPickerMethods: AddMoneyPickerMethod[]
let mockRows: AddMoneyRowStates
let mockStandingEnabled: boolean
jest.mock('../useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({
        pickerMethods: mockPickerMethods,
        isLoading: false,
        residenceIso2s: [],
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

    it('offers a US dollar account when none is asked, and opens today’s claim screen', () => {
        const bank = withBank({ kind: 'not-asked' })
        // no pill
        expect(bank.textContent).toBe('Open a US dollar accountYour own bank details, in USD or EUR')
        fireEvent.click(bank)
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&step=claim&corridor=ACH_US&returnTo=%2Fadd-money')
    })

    it('opens the bank hub when standing accounts are off, so there is nothing to claim', () => {
        mockStandingEnabled = false
        fireEvent.click(withBank({ kind: 'not-asked' }))
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fadd-money')
    })

    it('says Getting ready with a notice and does nothing on a tap', () => {
        const bank = withBank({ kind: 'status', word: 'getting_ready', usd: true })
        expect(bank).toHaveTextContent('US dollar account')
        expect(bank).toHaveTextContent('We’ll notify you.')
        expect(bank).toHaveTextContent('Getting ready')
        fireEvent.click(bank)
        expect(mockPush).not.toHaveBeenCalled()
        expect(urlUpdates).toHaveLength(0)
    })

    it.each([
        ['under_review', 'Under review'],
        ['action_needed', 'Action needed'],
        ['not_approved', 'Not approved'],
    ] as const)('shows %s as a pill with no second line, and opens the Accounts drawer', async (word, pill) => {
        const bank = withBank({ kind: 'status', word, usd: true })
        expect(bank).toHaveTextContent(`US dollar account${pill}`)
        fireEvent.click(bank)
        await waitFor(() => expect(lastDrawer()).toEqual(['accounts', null]))
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('names a bank account by its kind when the accounts asked for are not in US dollars', () => {
        expect(withBank({ kind: 'status', word: 'under_review', usd: false })).toHaveTextContent(
            'Bank accountUnder review'
        )
    })

    it('is the bank transfer with the working currencies once one works, and opens the bank hub', () => {
        const bank = withBank({ kind: 'works', currencies: ['USD', 'EUR'] })
        expect(bank).toHaveTextContent('Bank transfer')
        expect(bank).toHaveTextContent('USD, EUR')
        fireEvent.click(bank)
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&returnTo=%2Fadd-money')
    })

    it('opens after the ID check before it, through its drawer', async () => {
        const bank = withBank({ kind: 'before-id-check' })
        expect(bank).toHaveTextContent('Open a US dollar account')
        expect(bank).toHaveTextContent('After the ID check')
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
        expect(ars.textContent).toBe('ARS')
        fireEvent.click(ars)
        expect(mockPush).toHaveBeenCalledWith('/add-money/argentina/manteca?returnTo=%2Fadd-money')
    })

    it('says Not set up as its line and opens today’s flow, which sets it up', () => {
        const ars = withArs({ word: 'not_set_up', beforeIdCheck: false })
        expect(ars.textContent).toBe('ARSNot set up')
        fireEvent.click(ars)
        expect(mockPush).toHaveBeenCalledWith('/add-money/argentina/manteca?returnTo=%2Fadd-money')
    })

    it('says Getting ready with a notice and does nothing on a tap', () => {
        const ars = withArs({ word: 'getting_ready', beforeIdCheck: false })
        expect(ars).toHaveTextContent('We’ll notify you.')
        expect(ars).toHaveTextContent('Getting ready')
        fireEvent.click(ars)
        expect(mockPush).not.toHaveBeenCalled()
    })

    it.each([
        ['under_review', 'Under review'],
        ['action_needed', 'Action needed'],
        ['not_approved', 'Not approved'],
    ] as const)('shows %s as a pill and opens its account drawer', async (word, pill) => {
        const ars = withArs({ word, beforeIdCheck: false })
        expect(ars.textContent).toBe(`ARS${pill}`)
        fireEvent.click(ars)
        await waitFor(() => expect(lastDrawer()).toEqual(['account', 'ARS']))
    })

    it('opens after the ID check before it', async () => {
        const ars = withArs({ word: 'not_set_up', beforeIdCheck: true })
        expect(ars.textContent).toBe('ARSAfter the ID check')
        fireEvent.click(ars)
        await waitFor(() => expect(lastDrawer()).toEqual(['after-id-check', 'ARS']))
    })

    it('reads the Pix row the same way, by its BRL state', async () => {
        mockPickerMethods = ['pix', 'bank', 'crypto']
        mockRows = { ...mockRows, pix: { word: 'action_needed', beforeIdCheck: false } }
        render()
        expect(row('pix').textContent).toBe('PixAction needed')
        fireEvent.click(row('pix'))
        await waitFor(() => expect(lastDrawer()).toEqual(['account', 'BRL']))
    })
})

// the page after the ID check: an "Action needed" row starts its step at once, not the drawer before it
it('starts the step of an "Action needed" row when the caller takes it, and opens nothing else', () => {
    const onStep = jest.fn()
    mockRows = {
        bank: { kind: 'status', word: 'action_needed', usd: true },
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

it('shows Crypto with no second line and no pill', () => {
    render()
    expect(row('crypto').textContent).toBe('Crypto')
})

it('opens the bank hub with no returnTo when the caller has no origin (Home)', () => {
    mockRows = { ...mockRows, bank: { kind: 'works', currencies: ['USD'] } }
    render('/home', null)
    fireEvent.click(row('bank'))
    expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank')
})
