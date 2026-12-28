/** @jest-environment jsdom */
import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import posthog from 'posthog-js'
import enMessages from '@/i18n/app/messages/en.json'
import type { CardOrder, CardOrderProgress } from '@/services/kyc-card-step'
import { KycGateCardCheckout } from '../KycGateCardCheckout'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const mockOpen = jest.fn<Promise<CardOrder | null>, []>()
const mockRead = jest.fn<Promise<CardOrderProgress | null>, []>()
jest.mock('@/services/kyc-card-step', () => ({
    openCardOrder: () => mockOpen(),
    readCardOrderProgress: () => mockRead(),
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
    jest.useFakeTimers()
    mockAndroid = false
    mockOpen.mockResolvedValue(ORDER)
    mockRead.mockResolvedValue('waiting')
    handlers.onArriving.mockResolvedValue(null)
})
afterEach(() => jest.useRealTimers())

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
    expect(handlers.onUseCrypto).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Try again'))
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
