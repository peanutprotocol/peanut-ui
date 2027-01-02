/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import type { PixDepositPhase } from '../pixFlow.utils'
import type { PixDeposit } from '@/services/pix'

jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Provider/ProviderFinePrint', () => ({ ProviderFinePrint: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div>loading</div> }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({
    __esModule: true,
    default: ({ url }: { url: string }) => <div data-testid="qr">{url}</div>,
}))
jest.mock('@/components/Global/CopyToClipboard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null }) }))
const mockDeposit = jest.fn<{ deposit: PixDeposit | undefined; phase: PixDepositPhase; isError: boolean }, []>()
jest.mock('@/features/pix/usePixDeposit', () => ({ usePixDeposit: () => mockDeposit() }))

import { PixQrDeposit } from '../components/PixQrDeposit'

const inTenMinutes = () => new Date(Date.now() + 600_000).toISOString()
const read = (overrides: Partial<PixDeposit> = {}): PixDeposit => ({
    provider: 'avenia',
    intentId: 'd1',
    status: 'AWAITING_USER_ACTION',
    pixReceived: false,
    expiresAt: inTenMinutes(),
    amountBrl: '100.00',
    usdcAmount: '17.940500',
    codePayable: true,
    brCode: '00020101021226...',
    payerCpfMasked: '111.***.***-35',
    ...overrides,
})
const state = (phase: PixDepositPhase, deposit: PixDeposit | undefined = read()) =>
    mockDeposit.mockReturnValue({ deposit, phase, isError: false })
const onNewDeposit = jest.fn()
const onOtherMethod = jest.fn()
const screenElement = () => (
    <PixQrDeposit
        intentId="d1"
        onBack={jest.fn()}
        onDone={jest.fn()}
        onNewDeposit={onNewDeposit}
        onOtherMethod={onOtherMethod}
        onComplete={jest.fn()}
    />
)
const renderScreen = () => renderWithIntl(screenElement())

describe('PixQrDeposit', () => {
    beforeEach(() => jest.clearAllMocks())

    // Aleks, 2026-11-12: the header is the amount and what the balance gets; the time left is a pending
    // badge under the code; the flat fee and the blocked-bank list are gone
    it('draws the code from the deposit read, with what the balance gets and the time the code has left', () => {
        state('pending', read({ fixedFeeBrl: '0.75' }))
        renderScreen()
        expect(screen.getByTestId('qr')).toHaveTextContent('00020101021226...')
        expect(screen.getByText('R$100')).toBeInTheDocument()
        expect(screen.getByText('You get ≈ $17.94')).toBeInTheDocument()
        expect(screen.getByText(/^Code valid for /)).toBeInTheDocument()
        expect(screen.queryByText(/^Fee /)).toBeNull()
        expect(screen.queryByText(/is returned/)).toBeNull()
    })

    // a provider that sends no expiry or payer CPF: the code alone, with no line it cannot fill
    // The first real R$20 deposit (15 Nov) under TASK-24967: conversion and gas inside the rate, the
    // flat In Fee as the row; (20.00 − 0.75) ÷ 5.796567 = 3.32 USDC
    it('shows the rate and the flat fee row from the deposit answer', () => {
        state(
            'pending',
            read({
                amountBrl: '20.00',
                usdcAmount: '3.320931',
                fixedFeeBrl: '0.75',
                exchangeRate: '5.796567',
                providerFeeBrl: '0.75',
            })
        )
        renderScreen()
        expect(screen.getByText(en.common.exchangeRate)).toBeInTheDocument()
        expect(screen.getByText('1 USD = 5.80 BRL')).toBeInTheDocument()
        expect(screen.getByText(en.pix.withdraw.fee)).toBeInTheDocument()
        expect(screen.getByText('R$0.75')).toBeInTheDocument()
        expect(screen.getByText('You get ≈ $3.32')).toBeInTheDocument()
    })

    it('shows neither row when the answer carries no pair, and none for another provider', () => {
        state('pending', read({ fixedFeeBrl: '0.75' }))
        const view = renderScreen()
        expect(screen.queryByText(en.common.exchangeRate)).toBeNull()
        expect(screen.queryByText(en.pix.withdraw.fee)).toBeNull()
        view.unmount()

        state('pending', read({ provider: 'manteca', exchangeRate: '5.796567', providerFeeBrl: '0.75' }))
        renderScreen()
        expect(screen.queryByText(en.common.exchangeRate)).toBeNull()
    })

    it('draws a code with no expiry or payer as the code alone', () => {
        state('pending', read({ provider: 'manteca', expiresAt: null, payerCpfMasked: undefined }))
        renderScreen()
        expect(screen.getByTestId('qr')).toHaveTextContent('00020101021226...')
        expect(screen.queryByText(/^Code valid for /)).toBeNull()
        expect(screen.queryByText(/under your CPF/)).toBeNull()
    })

    it('waits for the first read (a reload, a deep link) instead of offering a new amount', () => {
        mockDeposit.mockReturnValue({ deposit: undefined, phase: 'pending', isError: false })
        renderScreen()
        expect(screen.getByText('loading')).toBeInTheDocument()
        expect(screen.queryByTestId('qr')).toBeNull()
    })

    it('says Pix is not available while the read fails, and keeps polling', () => {
        mockDeposit.mockReturnValue({ deposit: undefined, phase: 'pending', isError: true })
        renderScreen()
        expect(screen.getByText(en.pix.unavailable)).toBeInTheDocument()
    })

    it.each([
        ['the API says the code lapsed', 'expired' as const, read({ codePayable: false, brCode: undefined })],
        ['the clock ran out', 'pending' as const, read({ expiresAt: new Date(Date.now() - 1000).toISOString() })],
    ])('shows no dead code once %s, and offers a new deposit', (_case, phase, deposit) => {
        state(phase, deposit)
        renderScreen()
        expect(screen.queryByTestId('qr')).toBeNull()
        expect(screen.getByText(en.addMoney.pix.qrExpired)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.pix.deposit.startNew }))
        expect(onNewDeposit).toHaveBeenCalled()
    })

    it('says a returned Pix came back, and offers a new deposit', () => {
        state('returned', read({ status: 'FAILED', codePayable: false, brCode: undefined }))
        renderScreen()
        expect(screen.getByText(en.pix.deposit.returnedTitle)).toBeInTheDocument()
        expect(screen.queryByTestId('qr')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: en.pix.deposit.startNew }))
        expect(onNewDeposit).toHaveBeenCalled()
    })

    it.each([
        ['third_party', en.pix.deposit.returnedBody],
        ['bank_not_accepted', en.pix.deposit.returnedBankNotAccepted],
        ['other', en.pix.deposit.returnedOther],
        // a provider that gives no reason, or an API that does not send it yet
        [undefined, en.pix.deposit.returnedBody],
    ] as const)('returned for %s: says what to change, and offers a new deposit', (returnReason, line) => {
        state('returned', read({ status: 'FAILED', codePayable: false, brCode: undefined, returnReason }))
        renderScreen()
        expect(screen.getByText(line)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.pix.deposit.startNew })).toBeInTheDocument()
    })

    it('a payer the provider refuses is sent to another method, never to a new code', () => {
        state(
            'returned',
            read({
                status: 'FAILED',
                codePayable: false,
                brCode: undefined,
                returnReason: 'payer_not_accepted',
            })
        )
        renderScreen()
        expect(screen.getByText(en.pix.deposit.returnedPayerNotAccepted)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: en.pix.deposit.startNew })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: en.addMoney.anotherWay }))
        expect(onOtherMethod).toHaveBeenCalled()
        expect(onNewDeposit).not.toHaveBeenCalled()
    })

    it('shows a received deposit, and no new-deposit offer while the Pix is processing', () => {
        state('completed', read({ status: 'COMPLETED', codePayable: false }))
        const { unmount } = renderScreen()
        expect(screen.getByText(en.addMoney.depositReceived)).toBeInTheDocument()
        unmount()
        state('processing', read({ status: 'PROCESSING', pixReceived: true, codePayable: false }))
        renderScreen()
        expect(screen.getByText(en.addMoney.processingDepositTitle)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: en.pix.deposit.startNew })).toBeNull()
    })

    it('buzzes the success pattern once when the deposit is received, not while it is pending or processing', () => {
        const vibrate = jest.fn()
        Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
        state('pending')
        const { rerender } = renderScreen()
        state('processing', read({ status: 'PROCESSING', pixReceived: true, codePayable: false }))
        rerender(screenElement())
        expect(vibrate).not.toHaveBeenCalled()

        state('completed', read({ status: 'COMPLETED', codePayable: false }))
        rerender(screenElement())
        rerender(screenElement())
        expect(vibrate).toHaveBeenCalledTimes(1)
        expect(vibrate).toHaveBeenCalledWith([15, 60, 25])
    })
})
