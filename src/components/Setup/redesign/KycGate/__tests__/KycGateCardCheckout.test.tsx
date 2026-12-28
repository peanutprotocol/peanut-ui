/** @jest-environment jsdom */
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import posthog from 'posthog-js'
import enMessages from '@/i18n/app/messages/en.json'
import type { CardOrder, CardOrderProgress } from '@/services/kyc-card-step'
import { KycGateCardCheckout } from '../KycGateCardCheckout'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const mockOpen = jest.fn<Promise<CardOrder | null>, [AbortSignal]>()
const mockRead = jest.fn<Promise<CardOrderProgress | null>, [AbortSignal]>()
jest.mock('@/services/kyc-card-step', () => ({
    openCardOrder: (signal: AbortSignal) => mockOpen(signal),
    readCardOrderProgress: (signal: AbortSignal) => mockRead(signal),
}))

let mockAndroid = false
const mockOpenExternalUrl = jest.fn()
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isAndroidNativeBridge: () => mockAndroid,
    openExternalUrl: (url: string) => mockOpenExternalUrl(url),
}))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title, onPrev }: { title: string; onPrev: () => void }) => (
        <button type="button" onClick={onPrev}>
            back: {title}
        </button>
    ),
}))

const mockSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: mockSupport }),
    useModalsContextOptional: () => null,
}))

const URL_ = 'https://www.crossmint.com/sdk/checkout?orderId=order-1'
const ORDER: CardOrder = { provider: 'Crossmint', progress: 'waiting', checkoutUrl: URL_ }
const handlers = {
    onBack: jest.fn(),
    onUseCrypto: jest.fn(),
    onArriving: jest.fn<Promise<unknown>, []>(),
    onExit: jest.fn(),
}

function show(chosen = true) {
    return render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
            <KycGateCardCheckout
                chosen={chosen}
                gate={{ required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0, cardOffered: true }}
                {...handlers}
            />
        </NextIntlClientProvider>
    )
}
const phase = () => screen.getByTestId('kyc-gate-card').getAttribute('data-state')
const tick = (ms = 5_000) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
    jest.clearAllMocks()
    handlers.onUseCrypto.mockReset()
    jest.useFakeTimers()
    mockAndroid = false
    mockOpen.mockResolvedValue(ORDER)
    mockRead.mockResolvedValue('waiting')
    handlers.onArriving.mockResolvedValue(null)
})
afterEach(async () => {
    // the next test's first question waits for the last one of this test, which ends within its time limit
    cleanup()
    await jest.advanceTimersByTimeAsync(15_000)
    jest.useRealTimers()
})

test('shows the checkout and what is charged, then follows the payment until the gate can open', async () => {
    show()
    const frame = await screen.findByTestId('kyc-gate-card-frame')
    expect(frame).toHaveAttribute('src', URL_)
    expect(frame).toHaveClass('ph-no-capture')
    const text = document.body.textContent ?? ''
    expect(text).toContain('You pay 10 USD and get 10 USDC. Crossmint takes the payment.')
    expect(text).not.toMatch(/\bfee|no verification|\$/i)

    mockRead.mockResolvedValue('processing')
    await tick()
    await waitFor(() => expect(phase()).toBe('processing'))

    mockRead.mockResolvedValue('delivered')
    await tick()
    await waitFor(() => expect(phase()).toBe('arriving'))
    expect(handlers.onArriving).toHaveBeenCalled()

    // final: no more reads of the order, but the account is read until the API opens the gate
    const reads = mockRead.mock.calls.length
    const refreshes = handlers.onArriving.mock.calls.length
    await tick(10_000)
    expect(mockRead).toHaveBeenCalledTimes(reads)
    expect(handlers.onArriving.mock.calls.length).toBeGreaterThan(refreshes)
    expect(mockOpen).toHaveBeenCalledTimes(1)
})

test('a decline keeps the checkout open, and one failed read changes nothing', async () => {
    mockRead.mockResolvedValue('declined')
    show()
    expect(await screen.findByText('The card was declined. Try another card.')).toBeInTheDocument()
    expect(screen.getByTestId('kyc-gate-card-frame')).toBeInTheDocument()
    mockRead.mockRejectedValueOnce(new Error('offline'))
    await tick()
    expect(phase()).toBe('checkout')
})

test('leaving before paying goes back and is counted as abandoned', async () => {
    show()
    await screen.findByTestId('kyc-gate-card-frame')
    fireEvent.click(screen.getByText('back: Pay by card'))
    expect(handlers.onBack).toHaveBeenCalledTimes(1)
    expect(posthog.capture).toHaveBeenCalledWith('kyc_gate_card_state', { state: 'abandoned' })
})

test.each([
    [
        'refused',
        () => {
            mockOpen.mockResolvedValue(null)
            mockRead.mockResolvedValue(null)
        },
        'unavailable',
    ],
    ['refunded', () => mockRead.mockResolvedValue('failed'), 'failed'],
])('%s: crypto is the way on', async (_name, arrange, expected) => {
    arrange()
    show()
    fireEvent.click(await screen.findByTestId('kyc-gate-card-use-crypto'))
    expect(phase()).toBe(expected)
    await tick(10)
    expect(handlers.onUseCrypto).toHaveBeenCalledTimes(1)
})

test('a failed open can be tried again', async () => {
    mockOpen.mockRejectedValueOnce(new Error('503'))
    show()
    fireEvent.click(await screen.findByText('Try again'))
    expect(await screen.findByTestId('kyc-gate-card-frame')).toBeInTheDocument()
})

test('Android opens the page in the in-app browser, never in a frame', async () => {
    mockAndroid = true
    show()
    fireEvent.click(await screen.findByTestId('kyc-gate-card-open'))
    expect(mockOpenExternalUrl).toHaveBeenCalledWith(URL_)
    expect(screen.queryByTestId('kyc-gate-card-frame')).not.toBeInTheDocument()
})

test('the same page stays through a bank question and an expired quote', async () => {
    show()
    const frame = await screen.findByTestId('kyc-gate-card-frame')
    mockRead.mockResolvedValue('expired')
    // the API takes 10 calls a minute, so a renewal waits for 15 seconds after the last one
    await tick(16_000)
    expect(mockOpen).toHaveBeenCalledTimes(2)
    mockRead.mockResolvedValue('paying')
    await tick()
    expect(screen.getByTestId('kyc-gate-card-frame')).toBe(frame)
})

test('an expired quote that cannot be renewed ends in crypto', async () => {
    show()
    await screen.findByTestId('kyc-gate-card-frame')
    mockOpen.mockResolvedValue(null)
    mockRead.mockResolvedValue('expired')
    await tick(16_000)
    await waitFor(() => expect(phase()).toBe('unavailable'))
})

test.each([
    ['delivered', 'Payment complete'],
    ['processing', 'Processing payment'],
] as const)('%s for a minute: support first, then Home, never crypto', async (progress, title) => {
    mockRead.mockResolvedValue(progress)
    show()
    await screen.findByText(title)
    expect(screen.queryByTestId('kyc-gate-card-home')).not.toBeInTheDocument()
    await tick(61_000)
    fireEvent.click(screen.getByTestId('kyc-gate-card-support'))
    expect(mockSupport).toHaveBeenCalledWith('My card payment of 10 USD isn’t in my balance.')
    fireEvent.click(screen.getByTestId('kyc-gate-card-home'))
    expect(handlers.onExit).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('kyc-gate-card-use-crypto')).not.toBeInTheDocument()
})

test('an unknown end asks for support, promises no refund and is still read', async () => {
    mockRead.mockResolvedValue('unknown')
    show()
    expect(await screen.findByText(/We can’t confirm this payment yet/)).toBeInTheDocument()
    expect(screen.getByTestId('kyc-gate-card-support')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/goes back to the card/)
    expect(screen.queryByTestId('kyc-gate-card-use-crypto')).not.toBeInTheDocument()
    mockRead.mockResolvedValue('delivered')
    await tick()
    await waitFor(() => expect(phase()).toBe('arriving'))
})

test('a renewal that failed is tried again while the quote stays expired', async () => {
    show()
    const frame = await screen.findByTestId('kyc-gate-card-frame')
    mockOpen.mockRejectedValueOnce(new Error('503'))
    mockRead.mockResolvedValue('expired')
    await tick(16_000)
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(2))
    await tick(20_000)
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(3))
    expect(screen.getByTestId('kyc-gate-card-frame')).toBe(frame)
})

test('an account read slower than the poll is waited for, not started again', async () => {
    let finish = (_value: unknown) => {}
    handlers.onArriving.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    mockRead.mockResolvedValue('delivered')
    show()
    await screen.findByText('Payment complete')
    await tick(20_000)
    expect(handlers.onArriving).toHaveBeenCalledTimes(1)
    await act(async () => finish(null))
    await tick()
    expect(handlers.onArriving).toHaveBeenCalledTimes(2)
})

describe('a direct link', () => {
    test.each([
        ['processing', 'processing'],
        ['unknown', 'unknown'],
        ['delivered', 'arriving'],
        ['failed', 'failed'],
    ] as const)('%s shows from the read alone, also when the card is no longer offered', async (progress, expected) => {
        mockOpen.mockResolvedValue(null)
        mockRead.mockResolvedValue(progress)
        show(false)
        await waitFor(() => expect(phase()).toBe(expected))
        await tick()
        expect(phase()).toBe(expected)
        expect(mockOpen).not.toHaveBeenCalled()
        // still moving: read again. Ended: not
        const moving = progress === 'processing' || progress === 'unknown'
        expect(mockRead.mock.calls.length > 1).toBe(moving)
    })
    test('a payment under way goes on without its page when the API gives none', async () => {
        mockOpen.mockResolvedValue(null)
        mockRead.mockResolvedValue('paying')
        show(false)
        await waitFor(() => expect(mockOpen).toHaveBeenCalled())
        await tick()
        expect(phase()).toBe('processing')
        expect(screen.queryByTestId('kyc-gate-card-use-crypto')).not.toBeInTheDocument()
        mockRead.mockResolvedValue('delivered')
        await tick()
        await waitFor(() => expect(phase()).toBe('arriving'))
    })
    test('opens no order for a person who has none', async () => {
        mockRead.mockResolvedValue(null)
        show(false)
        await waitFor(() => expect(handlers.onBack).toHaveBeenCalledTimes(1))
        expect(mockOpen).not.toHaveBeenCalled()
    })
    test('resumes the order a person has', async () => {
        show(false)
        expect(await screen.findByTestId('kyc-gate-card-frame')).toHaveAttribute('src', URL_)
        expect(handlers.onBack).not.toHaveBeenCalled()
    })
    test('a lookup that fails can be tried again, and still opens nothing', async () => {
        mockRead.mockRejectedValueOnce(new Error('503'))
        show(false)
        const retry = await screen.findByText('Try again')
        expect(mockOpen).not.toHaveBeenCalled()
        fireEvent.click(retry)
        expect(await screen.findByTestId('kyc-gate-card-frame')).toBeInTheDocument()
    })
})

test('the page loads under a loader, and one that never loads leaves two ways on', async () => {
    show()
    await screen.findByTestId('kyc-gate-card-frame')
    await tick(21_000)
    fireEvent.click(screen.getByText('Add crypto'))
    await tick(10)
    expect(handlers.onUseCrypto).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Try again'))
    await tick(10)
    expect(screen.queryByText('Add crypto')).not.toBeInTheDocument()
    fireEvent.load(screen.getByTestId('kyc-gate-card-frame'))
    expect(screen.queryByTestId('kyc-gate-card-loading')).not.toBeInTheDocument()
})

test('while the card is charged, a page that does not load offers support, never crypto or a reload', async () => {
    mockOpen.mockResolvedValue({ ...ORDER, progress: 'paying' })
    mockRead.mockResolvedValue('paying')
    show(false)
    const frame = await screen.findByTestId('kyc-gate-card-frame')
    await tick(21_000)
    fireEvent.click(screen.getByTestId('kyc-gate-card-support'))
    expect(mockSupport).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Add crypto')).not.toBeInTheDocument()
    expect(screen.queryByText('Try again')).not.toBeInTheDocument()
    expect(screen.getByTestId('kyc-gate-card-frame')).toBe(frame)
})

test('a charge is followed to its end though the page could not be fetched', async () => {
    mockOpen.mockRejectedValue(new Error('503'))
    mockRead.mockResolvedValue('paying')
    show(false)
    await waitFor(() => expect(mockOpen).toHaveBeenCalled())
    await tick()
    expect(phase()).toBe('processing')
    expect(screen.queryByTestId('kyc-gate-card-use-crypto')).not.toBeInTheDocument()
    mockRead.mockResolvedValue('delivered')
    await tick()
    await waitFor(() => expect(phase()).toBe('arriving'))
})

test('a charge that the newer answer reported is not hidden by an older read when later reads fail', async () => {
    // read: waiting. Then the payment starts in another tab, and the page comes back with `paying`
    mockRead.mockResolvedValueOnce('waiting').mockRejectedValue(new Error('offline'))
    mockOpen.mockResolvedValue({ ...ORDER, progress: 'paying' })
    show(false)
    await screen.findByTestId('kyc-gate-card-frame')
    await tick(21_000)
    expect(screen.getByTestId('kyc-gate-card-support')).toBeInTheDocument()
    expect(screen.queryByText('Add crypto')).not.toBeInTheDocument()
    expect(screen.queryByText('Try again')).not.toBeInTheDocument()
})

test('a refused tap asks whether a payment runs before it offers crypto', async () => {
    mockOpen.mockResolvedValue(null)
    mockRead.mockResolvedValue('processing')
    show()
    await waitFor(() => expect(phase()).toBe('processing'))
    expect(screen.queryByTestId('kyc-gate-card-use-crypto')).not.toBeInTheDocument()
})

/** A request that never answers, as the fetch layer ends it: only when it is stopped. */
const hangs = (signal: AbortSignal) =>
    new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('stopped'))))

test('a payment that starts in another tab while the page is fetched never ends in crypto', async () => {
    // read 1: waiting. The POST hangs for 8 seconds, longer than the read interval, and comes back with `paying`
    mockRead.mockResolvedValueOnce('waiting').mockRejectedValue(new Error('offline'))
    mockOpen.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ ...ORDER, progress: 'paying' }), 8_000))
    )
    show(false)
    await tick(7_000)
    // no read went out beside it
    expect(mockRead).toHaveBeenCalledTimes(1)
    await tick(2_000)
    await screen.findByTestId('kyc-gate-card-frame')
    // the page hangs, and every later read fails
    for (let i = 0; i < 8; i++) {
        await tick()
        expect(screen.queryByText('Add crypto')).not.toBeInTheDocument()
        expect(screen.queryByText('Try again')).not.toBeInTheDocument()
    }
    expect(screen.getByTestId('kyc-gate-card-support')).toBeInTheDocument()
})

test('a POST that never answers does not stop the reads, and a delivery reaches the balance refresh', async () => {
    mockOpen.mockImplementation(hangs)
    // the API opened the order all the same: at first the read finds nothing, then the order, then its end
    mockRead.mockResolvedValueOnce(null).mockResolvedValueOnce('waiting').mockResolvedValue('delivered')
    show()
    await tick(11_000)
    expect(mockRead).not.toHaveBeenCalled()
    await tick(2_000)
    expect(mockRead).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('kyc-gate-card-use-crypto')).not.toBeInTheDocument()
    await tick(40_000)
    expect(phase()).toBe('arriving')
    expect(handlers.onArriving).toHaveBeenCalled()
})

test('a read from before the refused tap does not count as the check for a running payment', async () => {
    // the first POST gets no answer, the read finds nothing, a payment starts in another tab, the next POST is refused
    mockOpen.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(null)
    mockRead.mockResolvedValueOnce(null).mockResolvedValue('paying')
    show()
    for (let i = 0; i < 30; i++) {
        await tick(1_000)
        expect(screen.queryByText('Add crypto')).not.toBeInTheDocument()
    }
    expect(phase()).toBe('processing')
})

describe('a tap on a page that hangs', () => {
    const hang = async () => {
        show()
        await screen.findByTestId('kyc-gate-card-frame')
        await tick(21_000)
    }
    const crypto = () => screen.getByTestId('kyc-gate-card-use-crypto')

    test('a payment that just started in another tab, while a read still runs, never ends in crypto', async () => {
        await hang()
        // the read of the poll started before the payment, and is slow to say so
        mockRead.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve('waiting'), 8_000)))
        await tick(5_000)
        const asked = mockRead.mock.calls.length
        mockRead.mockResolvedValue('paying')
        fireEvent.click(crypto())
        expect(crypto()).toBeDisabled()
        await tick(1_000)
        // still behind the old read
        expect(mockRead).toHaveBeenCalledTimes(asked)
        await tick(8_000)
        expect(handlers.onUseCrypto).not.toHaveBeenCalled()
        expect(screen.queryByText('Add crypto')).not.toBeInTheDocument()
        expect(screen.queryByText('Try again')).not.toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-card-support')).toBeInTheDocument()
    })

    test.each(['processing', 'unknown', 'delivered'] as const)('%s goes to its own screen', async (progress) => {
        await hang()
        mockRead.mockResolvedValue(progress)
        fireEvent.click(crypto())
        await tick(10)
        expect(phase()).toBe(progress === 'delivered' ? 'arriving' : progress)
        expect(handlers.onUseCrypto).not.toHaveBeenCalled()
    })

    test('no answer: they stay, with Try again and support; Try again repeats the tap', async () => {
        await hang()
        mockRead.mockImplementation(hangs)
        fireEvent.click(crypto())
        await tick(25_000)
        expect(phase()).toBe('checkout')
        expect(screen.queryByText('Add crypto')).not.toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-card-support')).toBeInTheDocument()
        expect(handlers.onUseCrypto).not.toHaveBeenCalled()
        mockRead.mockResolvedValue('waiting')
        fireEvent.click(screen.getByTestId('kyc-gate-card-retry'))
        await tick(13_000)
        expect(handlers.onUseCrypto).toHaveBeenCalledTimes(1)
    })

    test('the page is loaded again only after a read, and never during a payment', async () => {
        await hang()
        const frame = screen.getByTestId('kyc-gate-card-frame')
        mockRead.mockResolvedValue('paying')
        fireEvent.click(screen.getByText('Try again'))
        await tick(10)
        expect(screen.getByTestId('kyc-gate-card-frame')).toBe(frame)
        expect(screen.getByTestId('kyc-gate-card-support')).toBeInTheDocument()
    })

    test.each(['Add crypto', 'Try again'])('%s: a page that loads while the read runs ends the tap', async (label) => {
        await hang()
        mockRead.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve('waiting'), 3_000)))
        const frame = screen.getByTestId('kyc-gate-card-frame')
        fireEvent.click(screen.getByText(label))
        await tick(1_000)
        fireEvent.load(frame)
        await tick(10_000)
        expect(handlers.onUseCrypto).not.toHaveBeenCalled()
        expect(screen.getByTestId('kyc-gate-card-frame')).toBe(frame)
        expect(screen.queryByTestId('kyc-gate-card-loading')).not.toBeInTheDocument()
    })

    test('leaving while the read runs drops the tap', async () => {
        await hang()
        mockRead.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve('waiting'), 3_000)))
        fireEvent.click(crypto())
        cleanup()
        await tick(10_000)
        expect(handlers.onUseCrypto).not.toHaveBeenCalled()
    })
})

test('after a failed order crypto asks nothing', async () => {
    mockRead.mockResolvedValue('failed')
    show(false)
    fireEvent.click(await screen.findByTestId('kyc-gate-card-use-crypto'))
    expect(handlers.onUseCrypto).toHaveBeenCalledTimes(1)
    expect(mockRead).toHaveBeenCalledTimes(1)
})

test('a hidden page is looked at once a second, and asks nothing', async () => {
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    show()
    const timers = jest.spyOn(globalThis, 'setTimeout')
    await tick(10_000)
    expect(timers.mock.calls.length).toBeLessThan(25)
    expect(mockOpen).not.toHaveBeenCalled()
    timers.mockRestore()
    hidden.mockRestore()
    await tick(1_100)
    expect(mockOpen).toHaveBeenCalledTimes(1)
})

test('a screen opened again waits for the question of the one before it', async () => {
    let answer = (_order: CardOrder) => {}
    mockOpen.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const first = show()
    await tick(100)
    first.unmount()
    show()
    await tick(3_000)
    expect(mockOpen).toHaveBeenCalledTimes(1)
    await act(async () => answer(ORDER))
    await tick(100)
    expect(mockOpen).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('kyc-gate-card-frame')).toBeInTheDocument()
})

describe('any order of ticks, taps, reopenings and slow answers', () => {
    /** mulberry32: the same seed gives the same run */
    const random = (seed: number) => () => {
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    // no payment in three of four, or most runs would end before a tap
    const NO_PAYMENT = ['waiting', 'declined', 'expired'] as const
    const ANSWERS = [...NO_PAYMENT, ...NO_PAYMENT, ...NO_PAYMENT, 'paying', 'processing', 'unknown'] as const

    let goneOn = 0
    afterAll(() => expect(goneOn).toBeGreaterThan(10))
    test.each(Array.from({ length: 60 }, (_, seed) => seed))('seed %i', async (seed) => {
        const next = random(seed)
        const pick = <T,>(from: readonly T[]) => from[Math.floor(next() * from.length)]!
        let running = 0
        let most = 0
        let opened = 0
        let questions = 0
        /** the question that answered last */
        let last: { question: number; read: boolean; progress: CardOrderProgress | null } | null = null
        let tappedAfter = Infinity
        /** the last progress that the screen now open has heard */
        let known: CardOrderProgress | null = null
        let ending = false
        const respond =
            <T,>(read: boolean, make: (progress: CardOrderProgress) => T) =>
            (signal: AbortSignal) =>
                new Promise<T | null>((resolve, reject) => {
                    running++
                    const askedBy = opened
                    const question = ++questions
                    most = Math.max(most, running)
                    const end = (finish: () => void) => {
                        clearTimeout(timer)
                        running--
                        finish()
                    }
                    const kind = ending ? 0 : next()
                    const progress: CardOrderProgress = ending ? 'delivered' : pick(ANSWERS)
                    const timer = setTimeout(
                        () =>
                            end(() => {
                                if (kind > 0.85) return reject(new Error('503'))
                                last = { question, read, progress: kind > 0.75 ? null : progress }
                                if (kind > 0.75) return resolve(null)
                                if (askedBy === opened) known = progress
                                resolve(make(progress))
                            }),
                        ending ? 50 : next() < 0.2 ? 60_000 : next() * 9_000
                    )
                    signal.addEventListener('abort', () => end(() => reject(new Error('stopped'))), { once: true })
                })
        mockRead.mockImplementation(respond(true, (progress) => progress))
        mockOpen.mockImplementation(
            respond(false, (progress) => ({ ...ORDER, progress, ...(next() < 0.2 ? { checkoutUrl: undefined } : {}) }))
        )

        // crypto opens only on a read asked after the tap that shows no payment
        handlers.onUseCrypto.mockImplementation(() => {
            goneOn++
            expect(last).toMatchObject({ read: true })
            expect(last!.question).toBeGreaterThan(tappedAfter)
            expect(['paying', 'processing', 'unknown']).not.toContain(last!.progress)
        })
        let view = show(next() < 0.5)
        for (let step = 0; step < 60; step++) {
            const action = next()
            if (action < 0.12) {
                view.unmount()
                opened++
                known = null
                view = show(next() < 0.5)
            } else if (action < 0.3 && screen.queryByText('Try again')) {
                fireEvent.click(screen.getByText('Try again'))
            } else if (action < 0.85 && screen.queryByText('Add crypto')) {
                if (!screen.getByTestId('kyc-gate-card-use-crypto').hasAttribute('disabled')) tappedAfter = questions
                fireEvent.click(screen.getByTestId('kyc-gate-card-use-crypto'))
            } else await tick(next() * 8_000)
            expect(most).toBeLessThanOrEqual(1)
            if (known && ['paying', 'processing', 'unknown'].includes(known)) {
                await act(async () => {})
                expect(screen.queryByText('Add crypto')).not.toBeInTheDocument()
            }
        }
        expect(most).toBe(1)

        // and it never gets stuck: once the API says delivered, a screen that still asks gets there
        ending = true
        view.unmount()
        show(false)
        await tick(30_000)
        expect(phase()).toBe('arriving')
        expect(most).toBe(1)
    })
})
