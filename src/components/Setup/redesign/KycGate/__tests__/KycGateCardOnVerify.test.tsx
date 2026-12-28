/** @jest-environment jsdom */
import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: jest.fn() }),
    useModalsContextOptional: () => null,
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

function show(searchParams = '') {
    const ui = (gate: KycGate) => (
        <AppLocaleContext.Provider value={{ locale: 'en', setLocale: jest.fn() }}>
            <NextIntlClientProvider locale="en" messages={enMessages}>
                <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={onUrlUpdate} hasMemory>
                    <KycGateOnVerify gate={gate} onExit={jest.fn()} />
                </NuqsTestingAdapter>
            </NextIntlClientProvider>
        </AppLocaleContext.Provider>
    )
    const view = render(ui(OFFERED))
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
    expect(mockOpenAddMoney).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('kyc-gate-pay-by-card')).toBeInTheDocument()
})
