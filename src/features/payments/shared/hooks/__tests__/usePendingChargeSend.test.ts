/**
 * The shared double-send guard on its own, replaying the ChargeSendFlow.tla
 * traces (mono engineering/api/state-machines/ChargeSendFlow.tla): a second
 * tap in the same tick, and a lost answer after the send left this device,
 * for an order the flow books (a charge, a Bridge transfer) and for one its
 * owner books (a Manteca withdrawal the backend submits).
 */
import { act } from '@testing-library/react'
import { renderHookWithIntl } from '@/test-utils/intl'

jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
const mockReadUserOpOutcome = jest.fn()
jest.mock('@/utils/userop-outcome', () => ({
    readUserOpOutcome: (...args: unknown[]) => mockReadUserOpOutcome(...args),
}))

import { usePendingChargeSend } from '../usePendingChargeSend'
import { markSpendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'
import type { SendOrderRead } from '../../utils/pending-charge-send'

const WALLET = '0x2222222222222222222222222222222222222222'
const MARKER_KEY = 'peanut:pendingChargeSend:u1:withdraw:dest'
const OP = { userOpHash: `0x${'ab'.repeat(32)}` as `0x${string}`, nonce: '7' }

const readOrder = jest.fn<Promise<SendOrderRead>, unknown[]>()
const recordPayment = jest.fn<Promise<void>, unknown[]>()
const setters = {
    setIsSuccess: jest.fn(),
    setTxHash: jest.fn(),
    setIsPaymentStatusUnknown: jest.fn(),
    setCurrentView: jest.fn(),
    setError: jest.fn(),
}

function render({ books = true }: { books?: boolean } = {}) {
    return renderHookWithIntl(() =>
        usePendingChargeSend({
            intent: 'withdraw:dest',
            walletAddress: WALLET,
            readOrder,
            ...(books ? { recordPayment } : {}),
            canResume: true,
            ...setters,
        })
    )
}

beforeEach(() => {
    jest.useFakeTimers()
    jest.clearAllMocks()
    window.localStorage.clear()
    readOrder.mockReset().mockResolvedValue({ state: 'unbooked' })
    recordPayment.mockReset().mockResolvedValue(undefined)
    mockReadUserOpOutcome.mockReset().mockResolvedValue('unknown')
})
afterEach(() => {
    jest.clearAllTimers()
    jest.useRealTimers()
})

it('a second tap in the same tick claims nothing until the first attempt is released', () => {
    const { result, unmount } = render()
    let first = false
    let second = true
    act(() => {
        first = result.current.claim()
        second = result.current.claim()
    })
    expect(first).toBe(true)
    expect(second).toBe(false)
    act(() => result.current.release())
    expect(result.current.claim()).toBe(true)
    // the claim is module-wide (it guards every screen of the tab): end this attempt too
    act(() => result.current.release())
    unmount()
})

it('a lost answer after the broadcast is read back from the chain and booked: no second send', async () => {
    const { result, unmount } = render()
    mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
    let outcome: string | undefined
    await act(async () => {
        expect(result.current.claim()).toBe(true)
        result.current.begin('order-1')
        result.current.onBroadcast({ via: 'wallet', userOp: OP })
        const lost = markSpendMayHaveBroadcast(new Error('bundler request timed out'))
        expect(result.current.mayHaveSent(lost)).toBe(true)
        const recovery = result.current.recover()
        // the recovery holds the intent: a tap meanwhile starts nothing
        expect(result.current.claim()).toBe(false)
        outcome = await recovery
    })
    expect(outcome).toBe('completed')
    expect(mockReadUserOpOutcome).toHaveBeenCalledWith(OP, WALLET)
    expect(recordPayment).toHaveBeenCalledWith(expect.objectContaining({ chargeId: 'order-1' }), '0xfound')
    expect(setters.setIsSuccess).toHaveBeenLastCalledWith(true)
    expect(setters.setTxHash).toHaveBeenLastCalledWith('0xfound')
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
    unmount()
})

it('an order its owner books ends as sent while the owner settles it, and keeps the payment off', async () => {
    const { result, unmount } = render({ books: false })
    readOrder.mockResolvedValue({ state: 'settling', txHash: '0xcard' })
    let outcome: string | undefined
    await act(async () => {
        result.current.claim()
        result.current.begin('prep-1')
        result.current.onBroadcast({ via: 'backend' })
        const recovery = result.current.recover()
        await jest.advanceTimersByTimeAsync(65_000)
        outcome = await recovery
    })
    expect(outcome).toBe('sent')
    expect(recordPayment).not.toHaveBeenCalled()
    expect(setters.setIsPaymentStatusUnknown).toHaveBeenLastCalledWith(true)
    expect(setters.setError).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    expect(result.current.isPending).toBe(true)
    unmount()
})

it('an order its owner books ends on success once the owner reports it completed', async () => {
    const { result, unmount } = render({ books: false })
    readOrder.mockResolvedValueOnce({ state: 'settling', txHash: '0xcard' }).mockResolvedValue({ state: 'completed' })
    let outcome: string | undefined
    await act(async () => {
        result.current.claim()
        result.current.begin('prep-1')
        result.current.onBroadcast({ via: 'backend' })
        const recovery = result.current.recover()
        await jest.advanceTimersByTimeAsync(3_000)
        outcome = await recovery
    })
    expect(outcome).toBe('completed')
    expect(setters.setIsSuccess).toHaveBeenLastCalledWith(true)
    expect(setters.setTxHash).toHaveBeenLastCalledWith('0xcard')
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
    unmount()
})

it('a backend broadcast its order closed moved nothing: the payment is offered again', async () => {
    const { result, unmount } = render({ books: false })
    readOrder.mockResolvedValue({ state: 'closed' })
    let outcome: string | undefined
    await act(async () => {
        result.current.claim()
        result.current.begin('prep-1')
        result.current.onBroadcast({ via: 'backend' })
        outcome = await result.current.recover()
    })
    expect(outcome).toBe('not-sent')
    expect(setters.setCurrentView).toHaveBeenLastCalledWith('INITIAL')
    expect(result.current.claim()).toBe(true)
    unmount()
})

it('a send still nowhere when the window ends keeps the payment off, and a revisit resumes it', async () => {
    const first = render()
    let outcome: string | undefined
    await act(async () => {
        first.result.current.claim()
        first.result.current.begin('order-1')
        first.result.current.onBroadcast({ via: 'wallet', userOp: OP })
        const recovery = first.result.current.recover()
        await jest.advanceTimersByTimeAsync(65_000)
        outcome = await recovery
    })
    expect(outcome).toBe('in-flight')
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    expect(first.result.current.claim()).toBe(false)
    expect(first.result.current.isPending).toBe(true)
    first.unmount()

    // a reload: the marker resumes its recovery and the op is found
    mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
    const second = render()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(0)
    })
    expect(recordPayment).toHaveBeenCalledWith(expect.objectContaining({ chargeId: 'order-1' }), '0xfound')
    expect(setters.setIsSuccess).toHaveBeenLastCalledWith(true)
    second.unmount()
})

it('switching intent mid-recovery cancels the stale recovery without touching the new intent UI or claim', async () => {
    let resolveOrderA!: (value: SendOrderRead) => void
    const showA = jest.fn()
    readOrder.mockImplementationOnce(
        () =>
            new Promise<SendOrderRead>((resolve) => {
                resolveOrderA = resolve
            })
    )

    const { result, rerender, unmount } = renderHookWithIntl(
        ({ intent }: { intent: string | null }) =>
            usePendingChargeSend({
                intent,
                walletAddress: WALLET,
                readOrder,
                recordPayment,
                canResume: true,
                ...setters,
            }),
        { initialProps: { intent: 'withdraw:dest-a' as string | null } }
    )

    let recoveryA!: Promise<string>
    act(() => {
        expect(result.current.claim()).toBe(true)
        result.current.begin('order-a')
        result.current.onBroadcast({ via: 'backend' })
        recoveryA = result.current.recover()
    })
    expect(result.current.isRecovering).toBe(true)

    // User switches to another intent on the same mounted screen while intent A is awaiting readOrder
    rerender({ intent: 'withdraw:dest-b' })
    expect(result.current.isRecovering).toBe(false)

    // Clear setter calls from recoveryA startup so we can assert zero stale writes after key change
    jest.clearAllMocks()

    // User starts a tap claim on intent B while intent A's promise resolves
    act(() => {
        expect(result.current.claim()).toBe(true)
    })

    let outcomeA: string | undefined
    await act(async () => {
        resolveOrderA({ state: 'completed', show: showA })
        outcomeA = await recoveryA
    })

    expect(outcomeA).toBe('cancelled')
    expect(showA).not.toHaveBeenCalled()
    expect(setters.setCurrentView).not.toHaveBeenCalled()
    expect(setters.setIsSuccess).not.toHaveBeenCalled()
    expect(setters.setError).not.toHaveBeenCalled()
    // Intent B's claim must still be held (not cleared by intent A's finally block)
    expect(result.current.claim()).toBe(false)
    act(() => result.current.release())
    unmount()
})

it('an earlier intent calling begin() after switching intents cannot clear the new intent post-send guard', () => {
    const { result, rerender, unmount } = renderHookWithIntl(
        ({ intent }: { intent: string | null }) =>
            usePendingChargeSend({
                intent,
                walletAddress: WALLET,
                readOrder,
                recordPayment,
                canResume: true,
                ...setters,
            }),
        { initialProps: { intent: 'withdraw:dest-a' as string | null } }
    )

    // Intent A claims and awaits charge creation (capturing its begin/clear closures)
    const beginA = result.current.begin
    const clearA = result.current.clear
    act(() => {
        expect(result.current.claim()).toBe(true)
    })

    // User switches to intent B, claims, begins, broadcasts a userOpHash fallback, and marks post-send
    rerender({ intent: 'withdraw:dest-b' })
    act(() => {
        expect(result.current.claim()).toBe(true)
        result.current.begin('order-b')
        result.current.onBroadcast({ via: 'wallet', userOp: OP })
        result.current.markPostSend()
    })
    expect(result.current.mayHaveSent(new Error('recordPayment 500'))).toBe(true)

    // Intent A's earlier createCharge now resolves and invokes its captured begin() (and later clear())
    act(() => {
        beginA('order-a')
    })

    // Intent B's post-send guard, claim, and active chargeId must stay intact
    expect(result.current.mayHaveSent(new Error('recordPayment 500'))).toBe(true)
    expect(result.current.claim()).toBe(false)

    act(() => {
        clearA()
    })
    expect(result.current.mayHaveSent(new Error('recordPayment 500'))).toBe(true)
    expect(result.current.claim()).toBe(false)

    act(() => result.current.clear())
    unmount()
})

it('a captured recover() invoked after switching intents returns cancelled without touching the new intent UI', async () => {
    const showA = jest.fn()
    readOrder.mockResolvedValue({ state: 'completed', show: showA })

    const { result, rerender, unmount } = renderHookWithIntl(
        ({ intent }: { intent: string | null }) =>
            usePendingChargeSend({
                intent,
                walletAddress: WALLET,
                readOrder,
                recordPayment,
                canResume: true,
                ...setters,
            }),
        { initialProps: { intent: 'withdraw:dest-a' as string | null } }
    )

    const recoverA = result.current.recover
    act(() => {
        expect(result.current.claim()).toBe(true)
        result.current.begin('order-a')
        result.current.onBroadcast({ via: 'backend' })
    })

    // Switch intents BEFORE intent A's captured recover() is invoked
    rerender({ intent: 'withdraw:dest-b' })
    jest.clearAllMocks()

    let outcomeA: string | undefined
    await act(async () => {
        outcomeA = await recoverA()
    })

    expect(outcomeA).toBe('cancelled')
    expect(readOrder).not.toHaveBeenCalled()
    expect(showA).not.toHaveBeenCalled()
    expect(setters.setCurrentView).not.toHaveBeenCalled()
    expect(result.current.isRecovering).toBe(false)
    // Intent A's marker stays persisted for a later visit
    expect(window.localStorage.getItem('peanut:pendingChargeSend:u1:withdraw:dest-a')).not.toBeNull()
    unmount()
})

it('a completed recovery clears the per-key post-send signal before a later claim on the same intent', async () => {
    readOrder.mockResolvedValue({ state: 'completed' })

    const { result, rerender, unmount } = renderHookWithIntl(
        ({ intent }: { intent: string | null }) =>
            usePendingChargeSend({
                intent,
                walletAddress: WALLET,
                readOrder,
                recordPayment,
                canResume: true,
                ...setters,
            }),
        { initialProps: { intent: 'withdraw:dest-a' as string | null } }
    )

    await act(async () => {
        expect(result.current.claim()).toBe(true)
        result.current.begin('order-a')
        result.current.onBroadcast({ via: 'backend' })
        result.current.markPostSend()
        expect(await result.current.recover()).toBe('completed')
    })

    // Switch away and back to intent A; a new unsent claim that fails before begin() must not read post-send
    rerender({ intent: 'withdraw:dest-b' })
    rerender({ intent: 'withdraw:dest-a' })
    act(() => {
        expect(result.current.claim()).toBe(true)
    })
    expect(result.current.mayHaveSent(new Error('createCharge 400'))).toBe(false)
    act(() => result.current.release())
    unmount()
})

it('cycling A -> B -> A while A recovery is in flight never lets stale finally wipe a newer claim token', async () => {
    let resolveOrderA!: (value: SendOrderRead) => void
    readOrder.mockImplementationOnce(
        () =>
            new Promise<SendOrderRead>((resolve) => {
                resolveOrderA = resolve
            })
    )

    const { result, rerender, unmount } = renderHookWithIntl(
        ({ intent }: { intent: string | null }) =>
            usePendingChargeSend({
                intent,
                walletAddress: WALLET,
                readOrder,
                recordPayment,
                canResume: true,
                ...setters,
            }),
        { initialProps: { intent: 'withdraw:dest-a' as string | null } }
    )

    let recoveryA!: Promise<string>
    act(() => {
        expect(result.current.claim()).toBe(true)
        result.current.begin('order-a')
        result.current.onBroadcast({ via: 'backend' })
        recoveryA = result.current.recover()
    })

    // Cycle A -> B -> A while recoveryA is still awaiting readOrder
    rerender({ intent: 'withdraw:dest-b' })
    rerender({ intent: 'withdraw:dest-a' })

    // While recoveryA is still in flight, A remains guarded against a duplicate tap
    expect(result.current.claim()).toBe(false)

    // Stale recoveryA resolves: returns cancelled and releases only its own token
    let outcomeA: string | undefined
    await act(async () => {
        resolveOrderA({ state: 'completed' })
        outcomeA = await recoveryA
    })
    expect(outcomeA).toBe('cancelled')
    expect(setters.setIsSuccess).not.toHaveBeenCalledWith(true)
    unmount()
})
