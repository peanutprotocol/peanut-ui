/** @jest-environment jsdom */
import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import posthog from 'posthog-js'
import enMessages from '@/i18n/app/messages/en.json'
import type { CardOrder, CardOrderProgress } from '@/services/kyc-card-step'
import { KycGateCardCheckout } from '../KycGateCardCheckout'
import { cardOrderView } from '../useKycGateCardOrder'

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

const URL_ = 'https://www.crossmint.com/sdk/checkout?orderId=order-1'
const ORDER: CardOrder = { provider: 'Crossmint', progress: 'waiting', checkoutUrl: URL_ }
const handlers = { onBack: jest.fn(), onUseCrypto: jest.fn(), onArriving: jest.fn(), onExit: jest.fn() }

function show() {
    const client = new QueryClient()
    return render(
        <QueryClientProvider client={client}>
            <NextIntlClientProvider locale="en" messages={enMessages}>
                <KycGateCardCheckout
                    gate={{ required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0, cardOffered: true }}
                    {...handlers}
                />
            </NextIntlClientProvider>
        </QueryClientProvider>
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
})
afterEach(() => jest.useRealTimers())

test.each<[string, Parameters<typeof cardOrderView>, string]>([
    ['nothing yet', [undefined, false, undefined], 'opening'],
    ['the open call failed', [undefined, true, undefined], 'loadFailed'],
    ['the API refused', [null, false, undefined], 'unavailable'],
    ['the order lost its offer', [ORDER, false, null], 'unavailable'],
    ['an open order without its page', [{ ...ORDER, checkoutUrl: undefined }, false, undefined], 'unavailable'],
    ['open', [ORDER, false, undefined], 'checkout'],
    ['declined', [ORDER, false, 'declined'], 'checkout'],
    ['the card is being charged: the bank may ask in the page', [ORDER, false, 'paying'], 'checkout'],
    ['the quote ran out', [ORDER, false, 'expired'], 'checkout'],
    ['paid', [ORDER, false, 'processing'], 'processing'],
    ['reopened while paid, then declined', [{ ...ORDER, progress: 'processing' }, false, 'declined'], 'checkout'],
    ['ended without a word', [ORDER, false, 'unknown'], 'unknown'],
    ['delivered', [ORDER, false, 'delivered'], 'arriving'],
    ['refunded', [ORDER, false, 'failed'], 'failed'],
    ['the latest read wins over the opened order', [{ ...ORDER, progress: 'declined' }, false, 'waiting'], 'checkout'],
])('view: %s', (_name, args, expected) => {
    expect(cardOrderView(...args).phase).toBe(expected)
})

test('shows the checkout and what is charged, then follows the payment until the gate can open', async () => {
    show()
    const frame = await screen.findByTestId('kyc-gate-card-frame')
    expect(frame).toHaveAttribute('src', URL_)
    expect(frame).toHaveClass('ph-no-capture')
    const text = document.body.textContent ?? ''
    expect(text).toContain('The card is charged 10 USD and 10 USDC goes into your balance. It stays yours.')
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
    fireEvent.click(screen.getByText('back: Add 10 USD by card'))
    expect(handlers.onBack).toHaveBeenCalledTimes(1)
    expect(posthog.capture).toHaveBeenCalledWith('kyc_gate_card_state', { state: 'abandoned' })
})

test.each([
    ['refused', () => mockOpen.mockResolvedValue(null), 'unavailable'],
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
    await tick()
    // renewed once, however often the old answer comes back
    await tick()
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
    await tick()
    await waitFor(() => expect(phase()).toBe('unavailable'))
})

test('money that takes long offers a way on, and says nothing of a refund', async () => {
    mockRead.mockResolvedValue('delivered')
    show()
    await screen.findByText('Payment complete')
    expect(screen.queryByTestId('kyc-gate-card-home')).not.toBeInTheDocument()
    await tick(61_000)
    fireEvent.click(screen.getByTestId('kyc-gate-card-home'))
    expect(handlers.onExit).toHaveBeenCalledTimes(1)
})

test('an unknown end asks for support, promises no refund and is still read', async () => {
    mockRead.mockResolvedValue('unknown')
    show()
    expect(await screen.findByText(/We can’t confirm this payment yet/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/goes back to the card/)
    expect(screen.queryByTestId('kyc-gate-card-use-crypto')).not.toBeInTheDocument()
    mockRead.mockResolvedValue('delivered')
    await tick()
    await waitFor(() => expect(phase()).toBe('arriving'))
})
