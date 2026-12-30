import { act, render } from '@testing-library/react'
import { useAddMoneyAction } from '../useAddMoneyAction'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
let onBankSent: ((inDollars: boolean) => void) | undefined
let returnTo: (() => string) | undefined
let lastDrawerProps: { open: boolean; nested?: boolean } | undefined
jest.mock('../AddMoneyDrawer', () => ({
    AddMoneyDrawer: (props: {
        open: boolean
        nested?: boolean
        onBankSent: (inDollars: boolean) => void
        returnTo: () => string
    }) => {
        onBankSent = props.onBankSent
        returnTo = props.returnTo
        lastDrawerProps = { open: props.open, nested: props.nested }
        return null
    },
}))

import posthog from 'posthog-js'

type Props = {
    targetUsd: number
    spendableUsd: number | undefined
    balanceSettled: boolean
    step: string
    urlState: Record<string, string | undefined>
    nested?: boolean
}
let result: ReturnType<typeof useAddMoneyAction>
function Place(props: Props) {
    result = useAddMoneyAction({ place: 'send', ...props })
    return result.drawer
}
const short = { targetUsd: 50, spendableUsd: 10, balanceSettled: true, step: 'ana:50', urlState: { amount: '50' } }

beforeEach(() => {
    jest.clearAllMocks()
    sessionStorage.clear()
    onBankSent = undefined
    lastDrawerProps = undefined
})

function sendTransfer() {
    const view = render(<Place {...short} />)
    act(() => result.openAddMoney())
    act(() => onBankSent!(true))
    return view
}

it('keeps "on its way" through a remount of the same step', () => {
    sendTransfer().unmount()
    render(<Place {...short} />)
    expect(result.bankSent).toEqual({ usd: 40 })
})

it('keeps a non-dollar transfer unnamed', () => {
    render(<Place {...short} />)
    act(() => result.openAddMoney())
    act(() => onBankSent!(false))
    expect(result.bankSent).toEqual({ usd: null })
})

it.each([undefined, 60, 20])(
    'keeps a transfer confirmed during a recheck without naming the unsettled amount (%s)',
    (spendableUsd) => {
        const view = render(<Place {...short} />)
        act(() => result.openAddMoney())
        view.rerender(<Place {...short} spendableUsd={spendableUsd} balanceSettled={false} />)
        act(() => onBankSent!(true))
        expect(result.isOpen).toBe(false)
        expect(result.bankSent).toEqual({ usd: null })
        view.unmount()

        const back = render(<Place {...short} />)
        expect(result.gapUsd).toBe(40)
        expect(result.bankSent).toEqual({ usd: null })
        expect(posthog.capture).not.toHaveBeenCalledWith('send_add_money_came_back_funded', expect.anything())
        back.rerender(<Place {...short} spendableUsd={50} />)
        expect(result.bankSent).toBeUndefined()
    }
)

it('drops it once the balance covers the step, also after a remount', () => {
    const view = sendTransfer()
    view.rerender(<Place {...short} spendableUsd={60} />)
    expect(result.bankSent).toBeUndefined()
    view.unmount()
    render(<Place {...short} />)
    expect(result.bankSent).toBeUndefined()
})

// chip on ui#4316/#4320: mid-refetch the raw smart+rain sum can count a move twice; the gap follows
// it, as the place's gate does, but "funded" waits until both reads settle
it('a covering balance mid-refetch keeps the note and the drawer until both reads settle', () => {
    const view = sendTransfer()
    view.rerender(<Place {...short} spendableUsd={60} balanceSettled={false} />)
    expect(result.gapUsd).toBe(0)
    expect(result.bankSent).toEqual({ usd: 40 })
    view.rerender(<Place {...short} spendableUsd={60} />)
    expect(result.bankSent).toBeUndefined()
})

it('drops it when the step changes: another amount or recipient', () => {
    const view = sendTransfer()
    view.rerender(<Place {...short} targetUsd={80} step="ana:80" />)
    expect(result.bankSent).toBeUndefined()
    // and going back to the first amount does not bring it back
    view.rerender(<Place {...short} />)
    expect(result.bankSent).toBeUndefined()
})

it('the way back is the URL when a route opens, with the form amount on top', () => {
    window.history.replaceState({}, '', '/send/ana?amount=50')
    render(<Place {...short} />)
    act(() => result.openAddMoney())
    window.history.replaceState({}, '', '/send/ana?amount=50&ref=x')
    expect(returnTo!()).toBe('/send/ana?amount=50&ref=x')
})

// chip on ui#4320: nuqs queues its URL write, so a route opened right after an edit still reads the old amount
it('the way back carries the form amount when the URL write is still queued', () => {
    window.history.replaceState({}, '', '/send/ana?amount=25')
    const view = render(<Place {...short} />)
    act(() => result.openAddMoney())
    view.rerender(<Place {...short} targetUsd={30} step="ana:30" urlState={{ amount: '30' }} />)
    expect(returnTo!()).toBe('/send/ana?amount=30')
})

it('forwards nested=true to AddMoneyDrawer when rendered inside another drawer', () => {
    render(<Place {...short} nested />)
    act(() => result.openAddMoney())
    expect(lastDrawerProps).toEqual({ open: true, nested: true })
})

it('stays open and records no came-back-funded event when opened with balance already covering target', () => {
    render(<Place {...short} spendableUsd={80} />)
    act(() => result.openAddMoney())
    expect(result.isOpen).toBe(true)
    expect(lastDrawerProps?.open).toBe(true)
    expect(posthog.capture).not.toHaveBeenCalled()
})

it('still closes and records came-back-funded when transitioning from short to covered while open', () => {
    const view = render(<Place {...short} />)
    act(() => result.openAddMoney())
    expect(result.isOpen).toBe(true)
    view.rerender(<Place {...short} spendableUsd={60} />)
    expect(result.isOpen).toBe(false)
    expect(posthog.capture).toHaveBeenCalledWith(
        'send_add_money_came_back_funded',
        expect.objectContaining({ in_drawer: true })
    )
})

it('stays open without false funded event when opened while balance is loading and settles already covered', () => {
    const view = render(<Place {...short} spendableUsd={undefined} balanceSettled={false} />)
    act(() => result.openAddMoney())
    expect(result.isOpen).toBe(true)
    view.rerender(<Place {...short} spendableUsd={80} balanceSettled={true} />)
    expect(result.isOpen).toBe(true)
    expect(posthog.capture).not.toHaveBeenCalled()
})
