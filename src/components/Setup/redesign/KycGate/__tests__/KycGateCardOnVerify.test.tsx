/** @jest-environment jsdom */
import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import enMessages from '@/i18n/app/messages/en.json'
import { AppLocaleContext } from '@/i18n/app/locale-context'
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import type { CardOrder, CardOrderProgress } from '@/services/kyc-card-step'
import { KycGateOnVerify } from '../KycGateOnVerify'

// The gate's container with the card: what a tap, a direct link and a withdrawn offer do.

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('framer-motion', () => require('../../Accounts/__tests__/framerMock').framerMotionForShell())
jest.mock('@/utils/confetti', () => ({ clearConfetti: jest.fn() }))
jest.mock('../KycGateArt', () => ({ KycGateArt: () => null }))
jest.mock('../KycGateCheckout', () => ({ KycGateCheckout: () => null }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ fetchUser: jest.fn() }) }))
const mockSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: jest.fn() }),
    useModalsContextOptional: () => ({ setIsSupportModalOpen: mockSupport }),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        availableSpendableBalance: 0n,
        isSpendableBalanceReady: true,
        isSpendableBalanceSettled: true,
    }),
}))
const mockOpenAddMoney = jest.fn()
jest.mock('@/features/add-money/drawer/useAddMoneyAction', () => ({
    useAddMoneyAction: () => ({ openAddMoney: mockOpenAddMoney, isOpen: false, drawer: null }),
}))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ onPrev }: { onPrev: () => void }) => <button onClick={onPrev}>header back</button>,
}))
const mockOpen = jest.fn<Promise<CardOrder | null>, []>()
const mockRead = jest.fn<Promise<CardOrderProgress | null>, []>()
jest.mock('@/services/kyc-card-step', () => ({
    openCardOrder: () => mockOpen(),
    readCardOrderProgress: () => mockRead(),
}))

const OFFERED: KycGate = { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0, cardOffered: true }
const onUrlUpdate = jest.fn<void, [UrlUpdateEvent]>()

function show(searchParams = '', first = OFFERED) {
    const queryClient = new QueryClient()
    const ui = (gate: KycGate) => (
        <QueryClientProvider client={queryClient}>
            <AppLocaleContext.Provider value={{ locale: 'en', setLocale: jest.fn() }}>
                <NextIntlClientProvider locale="en" messages={enMessages}>
                    <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={onUrlUpdate} hasMemory>
                        <KycGateOnVerify gate={gate} onExit={jest.fn()} />
                    </NuqsTestingAdapter>
                </NextIntlClientProvider>
            </AppLocaleContext.Provider>
        </QueryClientProvider>
    )
    const view = render(ui(first))
    return { setGate: (gate: KycGate) => view.rerender(ui(gate)) }
}

beforeEach(() => {
    jest.clearAllMocks()
    mockOpen.mockResolvedValue({ provider: 'Crossmint', progress: 'waiting', checkoutUrl: 'https://checkout.test/1' })
    mockRead.mockResolvedValue('waiting')
})

test('the card stays open when the API stops offering it during a payment', async () => {
    const { setGate } = show()
    fireEvent.click(await screen.findByTestId('kyc-gate-pay-by-card'))
    expect(await screen.findByTestId('kyc-gate-card-frame')).toBeInTheDocument()
    setGate({ ...OFFERED, cardOffered: undefined })
    expect(screen.getByTestId('kyc-gate-card-frame')).toBeInTheDocument()
})

test('a direct link opens no order and shows the gate', async () => {
    mockRead.mockResolvedValue(null)
    show('?gate=card')
    expect(await screen.findByTestId('kyc-gate-pay-by-card')).toBeInTheDocument()
    expect(mockOpen).not.toHaveBeenCalled()
})

test('Back replaces the card in the history, so the browser does not return to it', async () => {
    show()
    fireEvent.click(await screen.findByTestId('kyc-gate-pay-by-card'))
    // the address is written in batches, so the tap's own change is waited for
    await waitFor(() => expect(onUrlUpdate).toHaveBeenCalledTimes(1))
    fireEvent.click(await screen.findByText('header back'))
    await waitFor(() => expect(onUrlUpdate).toHaveBeenCalledTimes(2))
    expect(await screen.findByTestId('kyc-gate-pay-by-card')).toBeInTheDocument()
    expect(onUrlUpdate.mock.calls[0]![0]).toMatchObject({ queryString: '?gate=card', options: { history: 'push' } })
    expect(onUrlUpdate.mock.calls[1]![0]).toMatchObject({ options: { history: 'replace' } })
    expect(onUrlUpdate.mock.calls[1]![0].searchParams.has('gate')).toBe(false)
})

test('from an unavailable card, crypto closes the card and opens the drawer', async () => {
    mockOpen.mockResolvedValue(null)
    mockRead.mockResolvedValue(null)
    show()
    fireEvent.click(await screen.findByTestId('kyc-gate-pay-by-card'))
    fireEvent.click(await screen.findByTestId('kyc-gate-card-use-crypto'))
    await waitFor(() => expect(mockOpenAddMoney).toHaveBeenCalledTimes(1))
    expect(await screen.findByTestId('kyc-gate-pay-by-card')).toBeInTheDocument()
})

describe('Add crypto on the gate', () => {
    /** Pay by card, then Back. */
    const backFromCard = async () => {
        const view = show()
        fireEvent.click(await screen.findByTestId('kyc-gate-pay-by-card'))
        await screen.findByTestId('kyc-gate-card')
        await waitFor(() => expect(onUrlUpdate).toHaveBeenCalledTimes(1))
        await waitFor(() => expect(screen.getByTestId('kyc-gate-card')).not.toHaveAttribute('data-state', 'opening'))
        fireEvent.click(screen.getByText('header back'))
        await screen.findByTestId('kyc-gate-continue')
        mockRead.mockClear()
        return view
    }
    const addCrypto = () => fireEvent.click(screen.getByTestId('kyc-gate-continue'))

    test('after Back, a payment under way brings the card screen back, not the drawer', async () => {
        await backFromCard()
        mockRead.mockResolvedValue('processing')
        addCrypto()
        expect(screen.getByTestId('kyc-gate-continue')).toBeDisabled()
        await waitFor(() => expect(screen.getByTestId('kyc-gate-card')).toHaveAttribute('data-state', 'processing'))
        expect(mockOpenAddMoney).not.toHaveBeenCalled()
        // the first tap opened the order; this one opened none
        expect(mockOpen).toHaveBeenCalledTimes(1)
    })

    test.each([['an order nobody paid', 'waiting'] as const, ['no order', null] as const])(
        '%s: one read, then the drawer',
        async (_name, progress) => {
            show()
            mockRead.mockResolvedValue(progress)
            await screen.findByTestId('kyc-gate-continue')
            addCrypto()
            expect(mockOpenAddMoney).not.toHaveBeenCalled()
            await waitFor(() => expect(mockOpenAddMoney).toHaveBeenCalledTimes(1))
            expect(mockRead).toHaveBeenCalledTimes(1)
        }
    )

    test('no answer: Try again and support, and Try again asks again', async () => {
        show()
        mockRead.mockRejectedValueOnce(new Error('503')).mockResolvedValue(null)
        await screen.findByTestId('kyc-gate-continue')
        addCrypto()
        fireEvent.click(await screen.findByTestId('kyc-gate-support'))
        expect(mockSupport).toHaveBeenCalledWith(true)
        expect(screen.getByText('Couldn’t load card payment.')).toBeInTheDocument()
        expect(mockOpenAddMoney).not.toHaveBeenCalled()
        const again = screen.getByTestId('kyc-gate-continue')
        await waitFor(() => expect(again).toHaveTextContent('Try again'))
        fireEvent.click(again)
        await waitFor(() => expect(mockOpenAddMoney).toHaveBeenCalledTimes(1))
        expect(await screen.findByTestId('kyc-gate-pay-by-card')).toBeInTheDocument()
    })

    test('an offer that ended during this visit is still asked about', async () => {
        const { setGate } = show()
        await screen.findByTestId('kyc-gate-continue')
        setGate({ ...OFFERED, cardOffered: undefined })
        mockRead.mockResolvedValue('paying')
        addCrypto()
        expect(await screen.findByTestId('kyc-gate-card')).toBeInTheDocument()
        expect(mockOpenAddMoney).not.toHaveBeenCalled()
    })

    test('a failed order needs no read', async () => {
        mockOpen.mockResolvedValue({ provider: 'Crossmint', progress: 'failed' })
        await backFromCard()
        addCrypto()
        expect(mockOpenAddMoney).toHaveBeenCalledTimes(1)
        expect(mockRead).not.toHaveBeenCalled()
    })

    test('a person who was never offered the card is asked nothing', async () => {
        show('', { ...OFFERED, cardOffered: undefined })
        await screen.findByTestId('kyc-gate-continue')
        addCrypto()
        expect(mockOpenAddMoney).toHaveBeenCalledTimes(1)
        expect(mockRead).not.toHaveBeenCalled()
    })

    test('Pay by card while the read runs drops the tap', async () => {
        show()
        let answer = (_progress: CardOrderProgress | null) => {}
        mockRead.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
        await screen.findByTestId('kyc-gate-continue')
        addCrypto()
        await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(1))
        fireEvent.click(screen.getByTestId('kyc-gate-pay-by-card'))
        await screen.findByTestId('kyc-gate-card')
        answer(null)
        expect(await screen.findByTestId('kyc-gate-card-frame')).toBeInTheDocument()
        expect(mockOpenAddMoney).not.toHaveBeenCalled()
    })
})
