/** @jest-environment jsdom */
import { randomUUID } from 'node:crypto'
import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import posthog from 'posthog-js'
import enMessages from '@/i18n/app/messages/en.json'
import { AppLocaleContext } from '@/i18n/app/locale-context'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { SetupShell } from '@/components/Setup/redesign/shell/SetupShell'
import {
    formatGateUsd,
    gatePaymentLeft,
    gateUsdLeft,
    isGatePaymentConfirming,
    kycGateMode,
    offersPayment,
    type KycGate,
    type KycGateChoice,
} from '@/features/paperwork-verification/kycGate'
import { identityStartRefusalPath } from '@/features/paperwork-verification/paperworkVerificationEntry'
import { KycGateScreen } from '../KycGateScreen'
import { KycGateUnlockedScreen } from '../KycGateUnlockedScreen'
import { KycGateCheckout } from '../KycGateCheckout'
import { KycGateIntro } from '../KycGateIntro'
import { KycGateOnVerify } from '../KycGateOnVerify'
import { useKycGateScreen } from '../useKycGateScreen'

const mockSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({ setIsSupportModalOpen: mockSupport }),
}))

const mockClearConfetti = jest.fn()
jest.mock('@/utils/confetti', () => ({
    clearConfetti: () => mockClearConfetti(),
}))

jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: jest.fn() },
}))

jest.mock('framer-motion', () => require('../../Accounts/__tests__/framerMock').framerMotionForShell())

jest.mock('../KycGateArt', () => ({
    KycGateArt: ({ scene }: { scene: string }) => <div data-testid={`kyc-gate-art-${scene}`} />,
}))

const mockSendMoney = jest.fn()
const mockRecordPayment = jest.fn()
const mockGetCharge = jest.fn()
const mockCreateFulfilmentAddress = jest.fn()
const mockFetchUser = jest.fn()
const mockOpenUnlockPayment = jest.fn()
// jsdom has no randomUUID
Object.defineProperty(window.crypto, 'randomUUID', { value: randomUUID, configurable: true })

const mockHold = jest.fn()
const mockRelease = jest.fn()
jest.mock('@/services/unlock-payment', () => ({
    openUnlockPayment: () => mockOpenUnlockPayment(),
    holdUnlockPayment: (...args: unknown[]) => mockHold(...args),
    releaseUnlockPayment: (...args: unknown[]) => mockRelease(...args),
}))
/** The API's side of the hold: what is left of the charge as the app last read it. */
const amountLeft = async () => {
    const { tokenAmount, settledAmount } = await mockGetCharge()
    return { amountUsd: String(Math.round((Number(tokenAmount) - Number(settledAmount ?? 0)) * 100) / 100) }
}
beforeEach(() => {
    mockHold.mockReset().mockImplementation(amountLeft)
    mockRelease.mockReset().mockResolvedValue(undefined)
})
let mockGate: KycGate | undefined
let mockUserId: string | undefined = 'user-1'

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        fetchUser: mockFetchUser,
        user: mockUserId ? { user: { userId: mockUserId }, kycDepositGate: mockGate } : undefined,
    }),
    useOptionalAuth: () =>
        mockGate
            ? { user: { user: { userId: 'user-1' }, kycDepositGate: mockGate } }
            : { user: { user: { userId: 'user-1' } } },
}))

jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        address: '0x2222222222222222222222222222222222222222',
        sendMoney: mockSendMoney,
        availableSpendableBalance: 0n,
        isSpendableBalanceReady: true,
        isSpendableBalanceSettled: true,
    }),
}))

jest.mock('@/features/payments/shared/hooks/usePaymentRecorder', () => ({
    usePaymentRecorder: () => ({
        recordPayment: mockRecordPayment,
        isRecording: false,
        error: null,
        payment: null,
        reset: jest.fn(),
    }),
}))

const mockUserOpOutcome = jest.fn()
jest.mock('@/utils/userop-outcome', () => ({ readUserOpOutcome: () => mockUserOpOutcome() }))

jest.mock('@/services/charges', () => ({
    chargesApi: {
        get: async (...args: unknown[]) => ({ unlockHoldSupported: true, ...(await mockGetCharge(...args)) }),
    },
}))

jest.mock('@/services/rhino', () => ({
    rhinoApi: {
        createRequestFulfilmentAddress: (...args: unknown[]) => mockCreateFulfilmentAddress(...args),
    },
}))

jest.mock('@/components/AddMoney/views/RhinoDeposit.view', () => ({
    __esModule: true,
    default: (props: {
        amount?: number
        chainType?: string
        headerTitle: string
        payeeTitle?: string
        amountWarning?: string
        amountNote?: string | null
        processingTitle?: string
        processingDescription?: string
        hideDepositLimits?: boolean
        topSlot?: React.ReactNode
        depositAddressData?: unknown
        isConfirming?: boolean
        readStatusNow?: boolean
        shortDeposit?: { received: string; asked: string }
        onStatusChange?: (status: string, isStatusRead?: boolean) => void
        onAddressEngaged?: () => void
        onAddressCopy?: () => void
        setChainType?: (chainType: 'EVM' | 'SOL' | 'TRON') => void
        onSuccess: (amount: number) => void
        onBack?: () => void
    }) => (
        <div
            data-testid="rhino-deposit-mock"
            data-amount={props.amount}
            data-chain={props.chainType}
            data-has-address={String(Boolean(props.depositAddressData))}
            data-read-now={String(Boolean(props.readStatusNow))}
            data-amount-warning={props.amountWarning ?? ''}
            data-amount-note={props.amountNote === null ? 'omitted' : (props.amountNote ?? 'default')}
            data-processing-title={props.processingTitle ?? ''}
            data-processing-body={props.processingDescription ?? ''}
            data-hide-limits={String(Boolean(props.hideDepositLimits))}
        >
            {props.topSlot}
            <span>{props.headerTitle}</span>
            <span data-testid="rhino-payee-title">{props.payeeTitle}</span>
            {props.onBack && (
                <button type="button" onClick={props.onBack}>
                    Rhino back
                </button>
            )}
            {props.isConfirming && <span data-testid="rhino-confirming">confirming</span>}
            {props.shortDeposit && (
                <span data-testid="rhino-short-deposit">
                    {props.shortDeposit.received}/{props.shortDeposit.asked}
                </span>
            )}
            <button type="button" onClick={() => props.onAddressEngaged?.()}>
                Simulate address engaged
            </button>
            <button
                type="button"
                onClick={() => {
                    props.onAddressEngaged?.()
                    props.onAddressCopy?.()
                }}
            >
                Simulate copy address
            </button>
            <button type="button" onClick={() => props.setChainType?.('SOL')}>
                Simulate select SOL
            </button>
            <button type="button" onClick={() => props.onStatusChange?.('not_started')}>
                Simulate Rhino not_started
            </button>
            <button type="button" onClick={() => props.onStatusChange?.('not_started', true)}>
                Simulate Rhino not_started read
            </button>
            <button type="button" onClick={() => props.onStatusChange?.('loading')}>
                Simulate Rhino loading
            </button>
            <button type="button" onClick={() => props.onStatusChange?.('completed')}>
                Simulate Rhino completed
            </button>
            <button type="button" onClick={() => props.onStatusChange?.('failed')}>
                Simulate Rhino failed
            </button>
            <button type="button" onClick={() => props.onSuccess(10)}>
                Simulate external payment
            </button>
        </div>
    ),
}))

jest.mock('@/components/Setup/redesign/VerifyStart/useRemindLater', () => ({
    useRemindLater: () => jest.fn(),
}))

function Providers({
    children,
    withShell = false,
    searchParams = '',
}: {
    children: React.ReactNode
    withShell?: boolean
    searchParams?: string
}) {
    const [queryClient] = React.useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
    const content = withShell ? <SetupShell screenId="advantage-control">{children}</SetupShell> : children
    return (
        <QueryClientProvider client={queryClient}>
            <AppLocaleContext.Provider value={{ locale: 'en', setLocale: jest.fn() }}>
                <NextIntlClientProvider locale="en" messages={enMessages}>
                    <NuqsTestingAdapter searchParams={searchParams}>{content}</NuqsTestingAdapter>
                </NextIntlClientProvider>
            </AppLocaleContext.Provider>
        </QueryClientProvider>
    )
}

function wrap(ui: React.ReactElement, withShell = false, searchParams = '') {
    return render(
        <Providers withShell={withShell} searchParams={searchParams}>
            {ui}
        </Providers>
    )
}

function UseKycGateScreenHarness({ onExit }: { onExit: () => void }) {
    const node = useKycGateScreen(onExit)
    return <div data-testid="harness">{node ?? <span data-testid="normal-verify">normal-verify</span>}</div>
}

describe('kycGate helpers', () => {
    test('defaults mode to deposit and calculates remaining USD', () => {
        expect(kycGateMode({ required: true, requiredUsd: 10, depositedUsd: 0 })).toBe('deposit')
        expect(kycGateMode({ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0 })).toBe('payment')
        expect(formatGateUsd(10)).toBe('$10')
        expect(gateUsdLeft({ required: true, requiredUsd: 10, depositedUsd: 6 })).toBe(4)
        expect(gateUsdLeft({ required: true, requiredUsd: 10, depositedUsd: 12 })).toBe(0)
        expect(
            gatePaymentLeft({ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, paidUsd: 9.5 })
        ).toBe(0.5)
    })

    test('maps DEPOSIT_REQUIRED refusal code to /verify', () => {
        expect(identityStartRefusalPath('DEPOSIT_REQUIRED')).toBe('/verify')
    })
})

describe('KycGateScreen', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    test('deposit arm: renders copy, hides Not now by default, and fires analytics', () => {
        const onContinue = jest.fn()
        wrap(
            <KycGateScreen
                gate={{ required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 }}
                onContinue={onContinue}
                onLater={jest.fn()}
            />,
            true
        )

        expect(screen.getByRole('heading', { name: 'Add $10 to unlock' })).toBeInTheDocument()
        expect(screen.getByText('It goes into your balance and stays yours.')).toBeInTheDocument()
        expect(screen.getByText('Spend or send it any time.')).toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-continue')).toHaveTextContent(/^Add money$/)
        expect(screen.queryByTestId('kyc-gate-not-now')).not.toBeInTheDocument()
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_SHOWN, {
            arm: 'deposit',
            required_usd: 10,
            partly: false,
        })

        fireEvent.click(screen.getByTestId('kyc-gate-continue'))
        expect(onContinue).toHaveBeenCalledTimes(1)
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_CTA_TAPPED, {
            arm: 'deposit',
            required_usd: 10,
        })
    })

    test('deposit arm partly funded: asks for remaining amount', () => {
        wrap(
            <KycGateScreen
                gate={{ required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 6 }}
                onContinue={jest.fn()}
            />,
            true
        )
        expect(screen.getByRole('heading', { name: 'Add $4 more' })).toBeInTheDocument()
    })

    test('card offered: the card comes first, crypto second, and the text names no fee', () => {
        const onContinue = jest.fn()
        const onPayByCard = jest.fn()
        wrap(
            <KycGateScreen
                gate={{ required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0, cardOffered: true }}
                onContinue={onContinue}
                onPayByCard={onPayByCard}
            />,
            true
        )
        expect(
            screen.getByText(/^If you pay by card, the payment company asks for .* an ID number, usually no photo\.$/)
        ).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: 'Add 10 USD to unlock' })).toBeInTheDocument()
        expect(screen.getByText('The money stays yours. The ID check comes next.')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('kyc-gate-pay-by-card'))
        expect(onPayByCard).toHaveBeenCalledTimes(1)
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_CTA_TAPPED, {
            arm: 'deposit',
            required_usd: 10,
            method: 'card',
        })
        expect(screen.getByTestId('kyc-gate-continue')).toHaveTextContent(/^Add crypto$/)
        fireEvent.click(screen.getByTestId('kyc-gate-continue'))
        expect(onContinue).toHaveBeenCalledTimes(1)
    })

    test('card not offered: no card button', () => {
        wrap(
            <KycGateScreen
                gate={{ required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 }}
                onContinue={jest.fn()}
                onPayByCard={jest.fn()}
            />,
            true
        )
        expect(screen.queryByTestId('kyc-gate-pay-by-card')).not.toBeInTheDocument()
    })

    test('payment arm: renders copy and respects allowSkip flag', () => {
        const onLater = jest.fn()
        const { rerender } = wrap(
            <KycGateScreen
                gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-1' }}
                onContinue={jest.fn()}
                onLater={onLater}
            />,
            true
        )
        expect(screen.getByRole('heading', { name: 'Pay $10 to unlock' })).toBeInTheDocument()
        expect(
            screen.getByText(/one-time payment to Peanut.*not a deposit.*won’t be added to your balance/)
        ).toBeInTheDocument()
        expect(
            screen.getByText('Request a refund if your ID check is rejected or you close your account.')
        ).toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-continue')).toHaveTextContent(/^Pay Peanut$/)
        expect(screen.queryByTestId('kyc-gate-not-now')).not.toBeInTheDocument()

        rerender(
            <Providers withShell>
                <KycGateScreen
                    gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-1' }}
                    allowSkip
                    onContinue={jest.fn()}
                    onLater={onLater}
                />
            </Providers>
        )
        const notNow = screen.getByTestId('kyc-gate-not-now')
        fireEvent.click(notNow)
        expect(onLater).toHaveBeenCalledTimes(1)
    })

    test('payment arm shows only the amount still due to Peanut after a partial payment', () => {
        wrap(
            <KycGateScreen
                gate={{ required: true, mode: 'payment', requiredUsd: 10, paidUsd: 9.5, depositedUsd: 0 }}
                onContinue={jest.fn()}
            />,
            true
        )
        expect(screen.getByRole('heading', { name: 'Pay $0.50 to unlock' })).toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-continue')).toHaveTextContent(/^Pay Peanut$/)
    })

    test('KycGateIntro renders top-bar close button back to Home without bypassing gate', () => {
        const onClose = jest.fn()
        wrap(
            <KycGateIntro onClose={onClose}>
                <KycGateScreen
                    gate={{ required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 }}
                    onContinue={jest.fn()}
                />
            </KycGateIntro>
        )
        fireEvent.click(screen.getByTestId('kyc-gate-close'))
        expect(onClose).toHaveBeenCalledTimes(1)
    })
})

describe('KycGateCheckout', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        window.sessionStorage.clear()
        window.localStorage.clear()
        mockCreateFulfilmentAddress.mockResolvedValue({ depositAddress: '0xabc', amountUsd: '10' })
        mockGetCharge.mockResolvedValue({
            uuid: 'chg-1',
            status: 'PENDING',
            tokenAmount: '10',
            settledAmount: null,
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        mockSendMoney.mockResolvedValue({
            receipt: { transactionHash: `0x${'1'.repeat(64)}` },
        })
        mockRecordPayment.mockResolvedValue({ uuid: 'pay-1' })
    })

    test('renders Peanut payee wording and hides balance bar when spendable balance is below $10', () => {
        wrap(
            <KycGateCheckout
                gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-1' }}
                chargeId="chg-1"
                spendableUsd={3}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        expect(screen.getByText('Pay $10 to Peanut')).toBeInTheDocument()
        expect(screen.getByTestId('rhino-payee-title')).toHaveTextContent('Peanut')
        expect(screen.getByTestId('rhino-deposit-mock')).toHaveAttribute(
            'data-amount-warning',
            'Exactly $10 must arrive after fees.'
        )
        expect(screen.getByTestId('rhino-deposit-mock')).toHaveAttribute('data-amount-note', 'omitted')
        expect(screen.getByTestId('rhino-deposit-mock')).toHaveAttribute('data-processing-title', 'Confirming payment')
        expect(screen.getByTestId('rhino-deposit-mock')).toHaveAttribute('data-hide-limits', 'true')
        expect(mockClearConfetti).toHaveBeenCalled()
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('executes Peanut balance payment, stays confirming until /me unlocks, and calls onPaid', async () => {
        const onPaid = jest.fn()
        wrap(
            <KycGateCheckout
                gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-1' }}
                chargeId="chg-1"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={onPaid}
            />
        )

        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())
        fireEvent.click(payBtn)

        await waitFor(() => expect(onPaid).toHaveBeenCalled())
        expect(mockSendMoney).toHaveBeenCalledWith(
            '0x1111111111111111111111111111111111111111',
            '10',
            expect.objectContaining({
                kind: 'REQUEST_PAY',
                chargeId: 'chg-1',
            })
        )
        expect(mockRecordPayment).toHaveBeenCalledWith(
            expect.objectContaining({
                chargeId: 'chg-1',
                txHash: `0x${'1'.repeat(64)}`,
            })
        )
        // Pay stays away in the confirming state until /users/me confirms settlement.
        expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument()
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('regression: after mined sendMoney and timed-out recordPayment, Pay stays locked and never sends twice', async () => {
        mockRecordPayment.mockRejectedValue(new Error('Request timed out'))
        wrap(
            <KycGateCheckout
                gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-timeout' }}
                chargeId="chg-timeout"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )

        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())
        fireEvent.click(payBtn)

        await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    test('short-settled payment shows shortDeposit card, offers remaining $0.50 top-up, and holds until paidUsd rises', async () => {
        const onPaid = jest.fn()
        mockGetCharge.mockResolvedValue({
            uuid: 'chg-short',
            status: 'COMPLETED',
            tokenAmount: '10',
            settledAmount: '9.5',
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        wrap(
            <KycGateCheckout
                gate={{
                    required: true,
                    mode: 'payment',
                    requiredUsd: 10,
                    depositedUsd: 0,
                    paidUsd: 9.5,
                    paymentStatus: 'COMPLETED',
                    chargeId: 'chg-short',
                }}
                chargeId="chg-short"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={onPaid}
            />
        )
        await waitFor(() => expect(screen.getByTestId('rhino-short-deposit')).toHaveTextContent('9.5/10'))
        const payBtn = screen.getByTestId('kyc-gate-pay-balance')
        await waitFor(() => expect(payBtn).not.toBeDisabled())
        expect(payBtn).toHaveTextContent('Pay $0.50 from balance')
        fireEvent.click(payBtn)

        // Top-up sends remaining 0.5 and stays held in confirming state while settledAmount is still 9.5.
        await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
        expect(mockSendMoney).toHaveBeenCalledWith(
            '0x1111111111111111111111111111111111111111',
            '0.5',
            expect.objectContaining({ kind: 'REQUEST_PAY', chargeId: 'chg-short' })
        )
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('stale /me COMPLETED-short vs fresh charge fully paid disables Pay and skips Rhino address', async () => {
        mockGetCharge.mockResolvedValue({
            uuid: 'chg-full-fresh',
            status: 'COMPLETED',
            tokenAmount: '10',
            settledAmount: '10',
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        wrap(
            <KycGateCheckout
                gate={{
                    required: true,
                    mode: 'payment',
                    requiredUsd: 10,
                    depositedUsd: 0,
                    paidUsd: 9.5,
                    paymentStatus: 'COMPLETED',
                    chargeId: 'chg-full-fresh',
                }}
                chargeId="chg-full-fresh"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockCreateFulfilmentAddress).not.toHaveBeenCalled()
    })

    test('PROCESSING charge polling to COMPLETED-short unlocks $0.50 remainder without reopening', async () => {
        jest.useFakeTimers()
        try {
            mockGetCharge
                .mockResolvedValueOnce({
                    uuid: 'chg-proc-to-short',
                    status: 'PROCESSING',
                    tokenAmount: '10',
                    settledAmount: null,
                    requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
                })
                .mockResolvedValue({
                    uuid: 'chg-proc-to-short',
                    status: 'COMPLETED',
                    tokenAmount: '10',
                    settledAmount: '9.5',
                    requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
                })
            wrap(
                <KycGateCheckout
                    gate={{
                        required: true,
                        mode: 'payment',
                        requiredUsd: 10,
                        depositedUsd: 0,
                        paymentStatus: 'PROCESSING',
                        chargeId: 'chg-proc-to-short',
                    }}
                    chargeId="chg-proc-to-short"
                    spendableUsd={25}
                    onBack={jest.fn()}
                    onPaid={jest.fn()}
                />
            )
            await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
            jest.advanceTimersByTime(3_100)
            await waitFor(() => expect(screen.getByTestId('rhino-short-deposit')).toHaveTextContent('9.5/10'))
            const payBtn = screen.getByTestId('kyc-gate-pay-balance')
            expect(payBtn).not.toBeDisabled()
            expect(payBtn).toHaveTextContent('Pay $0.50 from balance')
        } finally {
            jest.useRealTimers()
        }
    })

    test('FAILED/CANCELLED charge hides both payment methods and shows support message', () => {
        wrap(
            <KycGateCheckout
                gate={{
                    required: true,
                    mode: 'payment',
                    requiredUsd: 10,
                    depositedUsd: 0,
                    paymentStatus: 'CANCELLED',
                    chargeId: 'chg-cancelled',
                }}
                chargeId="chg-cancelled"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        expect(screen.getByTestId('kyc-gate-terminal-error')).toHaveTextContent('Contact support')
        expect(screen.queryByTestId('rhino-deposit-mock')).not.toBeInTheDocument()
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('regression: fresh COMPLETED charge while /me lags as PENDING locks Pay and never sends', async () => {
        mockGetCharge.mockResolvedValue({
            uuid: 'chg-lag',
            status: 'COMPLETED',
            tokenAmount: '10',
            settledAmount: '10',
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        wrap(
            <KycGateCheckout
                gate={{
                    required: true,
                    mode: 'payment',
                    requiredUsd: 10,
                    depositedUsd: 0,
                    paymentStatus: 'PENDING',
                    chargeId: 'chg-lag',
                }}
                chargeId="chg-lag"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    test('regression: Rhino loading status keeps deposit address alive for polling, locks balance Pay, and clears on failed', async () => {
        wrap(
            <KycGateCheckout
                gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-rhino' }}
                chargeId="chg-rhino"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())
        expect(mockCreateFulfilmentAddress).not.toHaveBeenCalled()
        fireEvent.click(screen.getByText('Show deposit address'))
        await waitFor(() =>
            expect(screen.getByTestId('rhino-deposit-mock')).toHaveAttribute('data-has-address', 'true')
        )
        expect(mockCreateFulfilmentAddress).toHaveBeenCalledWith(
            'EVM',
            'chg-rhino',
            expect.any(String),
            expect.any(String)
        )
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()

        fireEvent.click(screen.getByText('Simulate Rhino loading'))
        await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
        // Deposit address stays mounted so useCryptoDepositPolling keeps polling while Rhino is loading.
        expect(screen.getByTestId('rhino-deposit-mock')).toHaveAttribute('data-has-address', 'true')
        expect(mockSendMoney).not.toHaveBeenCalled()

        // A failed transfer does not revoke an address already shown.
        fireEvent.click(screen.getByText('Simulate Rhino failed'))
        await waitFor(() => expect(screen.queryByTestId('kyc-gate-confirming')).not.toBeInTheDocument())
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('charge fetch failure renders top-level error with Retry and recovers on refetch', async () => {
        mockGetCharge.mockRejectedValueOnce(new Error('network down')).mockResolvedValue({
            uuid: 'chg-err',
            status: 'PENDING',
            tokenAmount: '10',
            settledAmount: null,
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        wrap(
            <KycGateCheckout
                gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-err' }}
                chargeId="chg-err"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        const errBox = await screen.findByTestId('kyc-gate-charge-error')
        expect(errBox).toBeInTheDocument()
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())
    })

    test('short-settled top-up whose recordPayment times out keeps pending marker and books txHash via recovery', async () => {
        const onPaid = jest.fn()
        mockGetCharge.mockResolvedValue({
            uuid: 'chg-short-recover',
            status: 'COMPLETED',
            tokenAmount: '10',
            settledAmount: '9.5',
            payments: [],
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        mockRecordPayment.mockRejectedValueOnce(new Error('Request timed out')).mockResolvedValueOnce({ uuid: 'pay-2' })

        const gate: KycGate = {
            required: true,
            mode: 'payment',
            requiredUsd: 10,
            depositedUsd: 0,
            paidUsd: 9.5,
            paymentStatus: 'COMPLETED',
            chargeId: 'chg-short-recover',
        }
        wrap(
            <KycGateCheckout
                gate={gate}
                chargeId="chg-short-recover"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={onPaid}
            />
        )
        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())
        fireEvent.click(payBtn)

        // Recovery must see COMPLETED-short without the new hash as 'unbooked' and call recordPayment again.
        await waitFor(() => expect(mockRecordPayment).toHaveBeenCalledTimes(2))
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
        expect(onPaid).toHaveBeenCalled()
    })

    test('Rhino not_started never clears a persisted Rhino hold; only failed clears it', async () => {
        window.sessionStorage.setItem(
            'kyc-gate-paid:chg-rhino-persist',
            JSON.stringify({ source: 'rhino', paidUsdAtSend: 0 })
        )
        wrap(
            <KycGateCheckout
                gate={{
                    required: true,
                    mode: 'payment',
                    requiredUsd: 10,
                    depositedUsd: 0,
                    chargeId: 'chg-rhino-persist',
                }}
                chargeId="chg-rhino-persist"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
        fireEvent.click(screen.getByText('Simulate Rhino not_started'))
        expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument()
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
        expect(screen.getByTestId('rhino-confirming')).toBeInTheDocument()

        fireEvent.click(screen.getByText('Simulate Rhino failed'))
        await waitFor(() => expect(screen.queryByTestId('kyc-gate-confirming')).not.toBeInTheDocument())
        expect(screen.getByTestId('kyc-gate-pay-balance')).not.toBeDisabled()
    })

    test('Rhino completed clears rhinoInFlight and keeps rhinoConfirming true so DepositProcessingScreen stays', async () => {
        wrap(
            <KycGateCheckout
                gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-rhino-done' }}
                chargeId="chg-rhino-done"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())

        fireEvent.click(screen.getByText('Simulate Rhino loading'))
        await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
        expect(screen.queryByTestId('rhino-confirming')).not.toBeInTheDocument()

        fireEvent.click(screen.getByText('Simulate Rhino completed'))
        await waitFor(() => expect(screen.getByTestId('rhino-confirming')).toBeInTheDocument())
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('gate.paymentStatus PROCESSING from /me locks Pay on a COMPLETED-short charge when settledUsd <= gate.paidUsd', async () => {
        mockGetCharge.mockResolvedValue({
            uuid: 'chg-topup-proc',
            status: 'COMPLETED',
            tokenAmount: '10',
            settledAmount: '9.5',
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        wrap(
            <KycGateCheckout
                gate={{
                    required: true,
                    mode: 'payment',
                    requiredUsd: 10,
                    depositedUsd: 0,
                    paidUsd: 9.5,
                    paymentStatus: 'PROCESSING',
                    chargeId: 'chg-topup-proc',
                }}
                chargeId="chg-topup-proc"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('readOrder treats a SUCCESSFUL partial top-up payment as completed and clears the pending marker', async () => {
        const txHash = `0x${'1'.repeat(64)}`
        mockGetCharge
            .mockResolvedValueOnce({
                uuid: 'chg-short-done',
                status: 'COMPLETED',
                tokenAmount: '10',
                settledAmount: '9.5',
                payments: [],
                requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
            })
            .mockResolvedValueOnce({
                uuid: 'chg-short-done',
                status: 'COMPLETED',
                tokenAmount: '10',
                settledAmount: '9.5',
                payments: [],
                requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
            })
            .mockResolvedValue({
                uuid: 'chg-short-done',
                status: 'COMPLETED',
                tokenAmount: '10',
                settledAmount: '9.6',
                payments: [{ payerTransactionHash: txHash, status: 'SUCCESSFUL' }],
                requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
            })
        mockRecordPayment.mockRejectedValueOnce(new Error('Request timed out'))

        wrap(
            <KycGateCheckout
                gate={{
                    required: true,
                    mode: 'payment',
                    requiredUsd: 10,
                    depositedUsd: 0,
                    paidUsd: 9.5,
                    paymentStatus: 'COMPLETED',
                    chargeId: 'chg-short-done',
                }}
                chargeId="chg-short-done"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())
        fireEvent.click(payBtn)

        // Recovery reads the SUCCESSFUL payment, completes without calling recordPayment a second time, and clears storage.
        await waitFor(() => expect(window.localStorage.length).toBe(0))
        expect(mockRecordPayment).toHaveBeenCalledTimes(1)
    })

    test('handleExternalPaid ignores stale completed callback on short-settled charge without prior open Rhino status', async () => {
        const onPaid = jest.fn()
        mockGetCharge.mockResolvedValue({
            uuid: 'chg-stale-ext',
            status: 'COMPLETED',
            tokenAmount: '10',
            settledAmount: '9.5',
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        wrap(
            <KycGateCheckout
                gate={{
                    required: true,
                    mode: 'payment',
                    requiredUsd: 10,
                    depositedUsd: 0,
                    paidUsd: 9.5,
                    paymentStatus: 'COMPLETED',
                    chargeId: 'chg-stale-ext',
                }}
                chargeId="chg-stale-ext"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={onPaid}
            />
        )
        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())

        fireEvent.click(screen.getByText('Simulate external payment'))
        expect(onPaid).not.toHaveBeenCalled()
        expect(screen.queryByTestId('kyc-gate-confirming')).not.toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-pay-balance')).not.toBeDisabled()
    })

    test('regression: Rhino loading -> completed -> charge COMPLETED-short resets open marker so $0.50 remainder unlocks', async () => {
        jest.useFakeTimers()
        try {
            mockGetCharge
                .mockResolvedValueOnce({
                    uuid: 'chg-rhino-short-unlock',
                    status: 'PENDING',
                    tokenAmount: '10',
                    settledAmount: null,
                    requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
                })
                .mockResolvedValue({
                    uuid: 'chg-rhino-short-unlock',
                    status: 'COMPLETED',
                    tokenAmount: '10',
                    settledAmount: '9.5',
                    requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
                })
            wrap(
                <KycGateCheckout
                    gate={{
                        required: true,
                        mode: 'payment',
                        requiredUsd: 10,
                        depositedUsd: 0,
                        chargeId: 'chg-rhino-short-unlock',
                    }}
                    chargeId="chg-rhino-short-unlock"
                    spendableUsd={25}
                    onBack={jest.fn()}
                    onPaid={jest.fn()}
                />
            )
            const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
            await waitFor(() => expect(payBtn).not.toBeDisabled())

            fireEvent.click(screen.getByText('Simulate Rhino loading'))
            await waitFor(() => expect(screen.getByTestId('kyc-gate-confirming')).toBeInTheDocument())
            fireEvent.click(screen.getByText('Simulate Rhino completed'))
            await waitFor(() => expect(screen.getByTestId('rhino-confirming')).toBeInTheDocument())

            // Charge settles short ($9.50): hold clears and a re-emitted stale 'completed' must NOT write a new hold at 9.5.
            jest.advanceTimersByTime(3_100)
            await waitFor(() => expect(screen.getByTestId('rhino-short-deposit')).toHaveTextContent('9.5/10'))
            fireEvent.click(screen.getByText('Simulate Rhino completed'))
            fireEvent.click(screen.getByText('Simulate external payment'))

            expect(screen.queryByTestId('kyc-gate-confirming')).not.toBeInTheDocument()
            const topUpBtn = screen.getByTestId('kyc-gate-pay-balance')
            expect(topUpBtn).not.toBeDisabled()
            expect(topUpBtn).toHaveTextContent('Pay $0.50 from balance')
        } finally {
            jest.useRealTimers()
        }
    })

    test('passes readStatusNow and locks balance Pay when address/QR engaged until not_started read or failed', async () => {
        wrap(
            <KycGateCheckout
                gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: 'chg-engage' }}
                chargeId="chg-engage"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        const payBtn = await screen.findByTestId('kyc-gate-pay-balance')
        expect(screen.getByTestId('kyc-gate-balance-top')).toContainElement(payBtn)
        await waitFor(() => expect(payBtn).not.toBeDisabled())
        expect(screen.getByTestId('rhino-deposit-mock')).toHaveAttribute('data-read-now', 'true')

        // Copying address / interacting with QR locks balance Pay while keeping QR/address visible.
        fireEvent.click(screen.getByText('Simulate address engaged'))
        expect(screen.getByTestId('kyc-gate-pay-balance')).toBeDisabled()
        expect(screen.queryByTestId('kyc-gate-confirming')).not.toBeInTheDocument()

        // Unread 'not_started' keeps balance Pay locked; real read 'not_started' unlocks it.
        fireEvent.click(screen.getByText('Simulate Rhino not_started'))
        expect(screen.getByTestId('kyc-gate-pay-balance')).toBeDisabled()
        fireEvent.click(screen.getByText('Simulate Rhino not_started read'))
        expect(screen.getByTestId('kyc-gate-pay-balance')).not.toBeDisabled()

        // Engaging again and receiving 'failed' also unlocks balance Pay.
        fireEvent.click(screen.getByText('Simulate address engaged'))
        expect(screen.getByTestId('kyc-gate-pay-balance')).toBeDisabled()
        fireEvent.click(screen.getByText('Simulate Rhino failed'))
        expect(screen.getByTestId('kyc-gate-pay-balance')).not.toBeDisabled()
    })
})

describe('KycGateCheckout, one device at a time', () => {
    const CHARGE = 'chg-hold'
    const HOLD_KEY = `kyc-gate-device-hold:${CHARGE}`
    const checkout = (over: Partial<KycGate> = {}, onPaid = jest.fn()) => (
        <KycGateCheckout
            gate={{ required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, chargeId: CHARGE, ...over }}
            chargeId={CHARGE}
            spendableUsd={25}
            onBack={jest.fn()}
            onPaid={onPaid}
        />
    )
    const tapPay = async () => {
        const pay = await screen.findByTestId('kyc-gate-pay-balance')
        await waitFor(() => expect(pay).not.toBeDisabled())
        fireEvent.click(pay)
    }
    beforeEach(() => {
        jest.clearAllMocks()
        window.sessionStorage.clear()
        window.localStorage.clear()
        mockCreateFulfilmentAddress.mockResolvedValue({ depositAddress: '0xabc', amountUsd: '10' })
        mockGetCharge.mockResolvedValue({
            uuid: CHARGE,
            status: 'PENDING',
            tokenAmount: '10',
            settledAmount: null,
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        mockSendMoney.mockResolvedValue({ receipt: { transactionHash: `0x${'1'.repeat(64)}` } })
        mockRecordPayment.mockResolvedValue({ uuid: 'pay-1' })
    })

    test('an address quotes the reserved remainder even when the charge still says $10', async () => {
        mockCreateFulfilmentAddress.mockResolvedValue({ depositAddress: '0xabc', amountUsd: '4' })
        wrap(checkout())
        fireEvent.click(await screen.findByText('Show deposit address'))
        await screen.findByText('Pay $4 to Peanut')
        const view = screen.getByTestId('rhino-deposit-mock')
        expect(view).toHaveAttribute('data-amount', '4')
        expect(view).toHaveAttribute('data-amount-warning', 'Exactly $4 must arrive after fees.')
        expect(screen.getByTestId('rhino-short-deposit')).toHaveTextContent('6/10')
        expect(screen.queryByText('Pay $10 to Peanut')).not.toBeInTheDocument()
    })

    test('an address without a reserved amount never invites the stale payment', async () => {
        mockCreateFulfilmentAddress.mockResolvedValue({ depositAddress: '0xabc' })
        const onPaid = jest.fn()
        wrap(checkout({}, onPaid))
        fireEvent.click(await screen.findByText('Show deposit address'))
        await waitFor(() => expect(onPaid).toHaveBeenCalled())
        const view = screen.getByTestId('rhino-deposit-mock')
        expect(view).toHaveAttribute('data-has-address', 'false')
        expect(view).toHaveAttribute('data-amount-warning', '')
        expect(view).not.toHaveAttribute('data-amount')
        expect(screen.queryByText('Pay $10 to Peanut')).not.toBeInTheDocument()
    })

    test('a fresh device resumes the held network without a local id or a second balance offer', async () => {
        mockGetCharge.mockResolvedValue({ status: 'PROCESSING', tokenAmount: '10', externalHold: true })
        mockCreateFulfilmentAddress.mockResolvedValue({
            depositAddress: 'SolAddress',
            amountUsd: '4',
            holdId: 'existing',
            chainType: 'SOL',
        })
        wrap(checkout({ paymentStatus: 'PROCESSING' }))
        await screen.findByText('Pay $4 to Peanut')
        expect(mockCreateFulfilmentAddress).toHaveBeenCalledWith('EVM', CHARGE, expect.anything(), undefined)
        expect(screen.getByTestId('rhino-deposit-mock')).toHaveAttribute('data-chain', 'SOL')
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('an old API only offers external payment', async () => {
        mockGetCharge.mockResolvedValue({ status: 'PENDING', tokenAmount: '10', unlockHoldSupported: undefined })
        wrap(checkout())
        await waitFor(() => expect(mockCreateFulfilmentAddress).toHaveBeenCalled())
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
        expect(mockHold).not.toHaveBeenCalled()
    })

    test('a missing hold route drops the local id without a delete loop', async () => {
        mockHold.mockResolvedValue('unsupported')
        wrap(checkout())
        await tapPay()
        await waitFor(() => expect(mockCreateFulfilmentAddress).toHaveBeenCalled())
        expect(window.localStorage.getItem(HOLD_KEY)).toBeNull()
        expect(mockRelease).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    test('a processing top-up still shows the remaining six dollars', async () => {
        mockGetCharge.mockResolvedValue({ status: 'PROCESSING', tokenAmount: '10', settledAmount: '4' })
        wrap(checkout())
        await screen.findByTestId('kyc-gate-confirming')
        expect(screen.getByText('Pay $6 to Peanut')).toBeInTheDocument()
    })

    test('a reload keeps the top-up until its own hash books, including after a different payment', async () => {
        const txHash = `0x${'1'.repeat(64)}`
        const key = `peanut:pendingChargeSend:user-1:kyc-gate:${CHARGE}`
        mockGetCharge.mockResolvedValue({ ...(await mockGetCharge()), status: 'COMPLETED', settledAmount: '4' })
        mockRecordPayment.mockRejectedValue(new Error('timeout'))
        const first = wrap(checkout())
        await tapPay()
        await waitFor(() => expect(mockRecordPayment).toHaveBeenCalledTimes(2))
        first.unmount()
        window.sessionStorage.clear()
        mockGetCharge.mockResolvedValue({
            ...(await mockGetCharge()),
            settledAmount: '7',
            payments: [{ payerTransactionHash: '0xother', status: 'SUCCESSFUL' }],
        })
        wrap(checkout())
        await screen.findByText('Pay $3 to Peanut')
        expect(JSON.parse(window.localStorage.getItem(key)!)).toMatchObject({ paidUsdAtSend: 4, txHash })
        expect(mockRelease).not.toHaveBeenCalled()
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('removing the stored hold in another tab leaves no stale id to release', async () => {
        const first = wrap(checkout())
        await tapPay()
        await waitFor(() => expect(mockRecordPayment).toHaveBeenCalled())
        first.unmount()
        window.localStorage.clear()
        window.sessionStorage.clear()
        wrap(checkout())
        await screen.findByTestId('kyc-gate-pay-balance')
        expect(mockRelease).not.toHaveBeenCalled()
    })

    test('a reload waits for the user before deciding whether the device sent anything', async () => {
        window.localStorage.setItem(HOLD_KEY, 'pending')
        window.localStorage.setItem(
            `peanut:pendingChargeSend:user-1:kyc-gate:${CHARGE}`,
            JSON.stringify({
                chargeId: CHARGE,
                startedAt: Date.now(),
                userOps: [],
                backendBroadcast: true,
                paidUsdAtSend: 0,
            })
        )
        try {
            mockUserId = undefined
            wrap(checkout())
            await screen.findByText('Pay $10 to Peanut')
            expect(mockRelease).not.toHaveBeenCalled()
            expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
        } finally {
            mockUserId = 'user-1'
        }
    })

    test('an unresolved operation after a day offers support and keeps the reservation', async () => {
        const key = `peanut:pendingChargeSend:user-1:kyc-gate:${CHARGE}`
        window.localStorage.setItem(HOLD_KEY, 'pending')
        window.localStorage.setItem(
            key,
            JSON.stringify({
                chargeId: CHARGE,
                startedAt: Date.now() - 25 * 60 * 60 * 1000,
                userOps: [{ userOpHash: '0xop', nonce: '1' }],
                backendBroadcast: false,
            })
        )
        mockUserOpOutcome.mockResolvedValue('unknown')
        jest.useFakeTimers()
        try {
            wrap(checkout())
            await act(async () => {
                await jest.advanceTimersByTimeAsync(65_000)
            })
            expect(mockUserOpOutcome).toHaveBeenCalled()
            fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
            expect(mockSupport).toHaveBeenCalledWith(true)
            expect(window.localStorage.getItem(key)).not.toBeNull()
            expect(mockRelease).not.toHaveBeenCalled()
            expect(screen.queryByTestId('kyc-gate-pay-balance')).toBeNull()
        } finally {
            jest.useRealTimers()
        }
    })

    test('a lost response after broadcast holds through reload until the matching payment books', async () => {
        const executed = `0x${'4'.repeat(64)}`
        mockUserOpOutcome.mockResolvedValue({ executed })
        mockSendMoney.mockImplementationOnce(async (_to, _amount, options) => {
            options.onBroadcast({ via: 'wallet', userOp: { userOpHash: '0xop', nonce: '1' } })
            throw new Error('connection lost')
        })
        const first = wrap(checkout())
        await tapPay()
        await waitFor(() =>
            expect(mockRecordPayment).toHaveBeenCalledWith(expect.objectContaining({ txHash: executed }))
        )
        first.unmount()
        window.sessionStorage.clear()
        const pending = { payerTransactionHash: executed, status: 'PENDING' }
        mockGetCharge.mockResolvedValue({ ...(await mockGetCharge()), payments: [pending] })
        const second = wrap(checkout())
        await screen.findByTestId('kyc-gate-confirming')
        expect(mockRelease).not.toHaveBeenCalled()
        second.unmount()
        mockGetCharge.mockResolvedValue({
            ...(await mockGetCharge()),
            payments: [{ ...pending, status: 'SUCCESSFUL' }],
        })
        wrap(checkout())
        await waitFor(() => expect(mockRelease).toHaveBeenCalledWith(mockHold.mock.calls[0][1]))
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    test('leaving during recovery preserves the balance hold while its hash is unbooked', async () => {
        const key = `kyc-gate-paid:${CHARGE}`
        let finishRead!: () => void
        const reading = new Promise<void>((resolve) => {
            finishRead = resolve
        })
        mockSendMoney.mockImplementationOnce(async () => {
            mockGetCharge.mockReturnValueOnce(reading)
            return { userOpHash: '0xop', receipt: null }
        })
        const first = wrap(checkout())
        await tapPay()
        await waitFor(() => expect(window.sessionStorage.getItem(key)).not.toBeNull())
        first.unmount()
        finishRead()
        expect(window.sessionStorage.getItem(key)).not.toBeNull()
        expect(mockRelease).not.toHaveBeenCalled()
    })

    test('losing the pending marker on reload is not proof that the transfer never left', async () => {
        const first = wrap(checkout())
        await tapPay()
        await waitFor(() => expect(mockRecordPayment).toHaveBeenCalled())
        first.unmount()
        window.sessionStorage.clear()
        window.localStorage.removeItem(`peanut:pendingChargeSend:user-1:kyc-gate:${CHARGE}`)
        wrap(checkout())
        await screen.findByText('Pay $10 to Peanut')
        expect(mockRelease).not.toHaveBeenCalled()
        expect(screen.queryByTestId('kyc-gate-pay-balance')).not.toBeInTheDocument()
    })

    test('a stale Pay button cannot release a transfer another tab just sent', async () => {
        wrap(checkout())
        const pay = await screen.findByTestId('kyc-gate-pay-balance')
        await waitFor(() => expect(pay).not.toBeDisabled())
        window.localStorage.setItem(HOLD_KEY, 'other-tab')
        window.localStorage.setItem(
            `kyc-gate-paid:${CHARGE}`,
            JSON.stringify({ source: 'balance', paidUsdAtSend: 0, txHash: '0xsent' })
        )
        fireEvent.click(pay)
        expect(mockRelease).not.toHaveBeenCalled()
        expect(mockHold).not.toHaveBeenCalled()
    })

    test('a bundler hash goes to recovery, only the mined transaction is posted', async () => {
        const userOpHash = `0x${'2'.repeat(64)}`
        const executed = `0x${'3'.repeat(64)}`
        mockUserOpOutcome.mockResolvedValue({ executed })
        mockSendMoney.mockImplementation(async (_to, _amount, options) => {
            options.onBroadcast({ via: 'wallet', userOp: { userOpHash, nonce: '1' } })
            return { userOpHash, receipt: null }
        })
        wrap(checkout())
        await tapPay()
        await waitFor(() =>
            expect(mockRecordPayment).toHaveBeenCalledWith(expect.objectContaining({ txHash: executed }))
        )
        expect(mockRecordPayment).toHaveBeenCalledTimes(1)
        expect(mockRelease).not.toHaveBeenCalled()
    })

    test('nothing is signed before the API gave this device the payment', async () => {
        const order: string[] = []
        mockHold.mockImplementation(async () => {
            order.push('hold')
            return { amountUsd: '10' }
        })
        mockSendMoney.mockImplementation(async () => {
            order.push('send')
            return { receipt: { transactionHash: `0x${'1'.repeat(64)}` } }
        })
        wrap(checkout())
        await tapPay()
        await waitFor(() => expect(mockRecordPayment).toHaveBeenCalled())
        expect(order).toEqual(['hold', 'send'])
        expect(mockHold).toHaveBeenCalledWith(CHARGE, expect.any(String))
        expect(mockSendMoney).toHaveBeenCalledWith(
            expect.any(String),
            '10',
            expect.objectContaining({ unlockHoldId: mockHold.mock.calls[0][1] })
        )
    })

    test('while another device pays, this one sends nothing and reads the account again', async () => {
        mockHold.mockResolvedValue(null)
        const onPaid = jest.fn()
        wrap(checkout({}, onPaid))
        await tapPay()
        await waitFor(() => expect(onPaid).toHaveBeenCalled())
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(screen.queryByText('Payment failed. Try again.')).not.toBeInTheDocument()
    })

    test('a payment that was not sent gives the hold back, and Pay works again', async () => {
        mockSendMoney.mockRejectedValueOnce(new Error('passkey prompt closed'))
        wrap(checkout())
        await tapPay()
        await screen.findByText('Payment failed. Try again.')
        const holdId = mockHold.mock.calls[0]![1]
        await waitFor(() => expect(mockRelease).toHaveBeenCalledWith(holdId))
        await waitFor(() => expect(window.localStorage.getItem(HOLD_KEY)).toBeNull())
        await tapPay()
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalledTimes(2))
        expect(mockHold.mock.calls[1]![1]).not.toBe(holdId)
    })

    test('a payment proved not sent ends "Confirming" and says so', async () => {
        // it may have left the device, and the chain then proves that it never ran
        mockSendMoney.mockImplementationOnce(async (_to, _amount, options) => {
            options.onBroadcast({ via: 'wallet', userOp: { hash: '0xop', nonce: '1' } })
            throw Object.assign(new Error('timed out'), { spendMayHaveBroadcast: true })
        })
        mockUserOpOutcome.mockResolvedValue('reverted')
        wrap(checkout())
        await tapPay()
        await waitFor(() => expect(mockUserOpOutcome).toHaveBeenCalled())
        await waitFor(() => expect(screen.queryByTestId('kyc-gate-confirming')).not.toBeInTheDocument())
        expect(await screen.findByTestId('kyc-gate-pay-balance')).not.toBeDisabled()
        expect(window.sessionStorage.getItem(`kyc-gate-paid:${CHARGE}`)).toBeNull()
        await waitFor(() => expect(mockRelease).toHaveBeenCalled())
    })

    test('a hold left by a closed app is given back at the next visit', async () => {
        window.localStorage.setItem(HOLD_KEY, 'left-over')
        const onPaid = jest.fn()
        wrap(checkout({ paymentStatus: 'PROCESSING' }, onPaid))
        await waitFor(() => expect(mockRelease).toHaveBeenCalledWith('left-over'))
        await waitFor(() => expect(onPaid).toHaveBeenCalled())
        expect(window.localStorage.getItem(HOLD_KEY)).toBeNull()
    })

    test('no address while another device pays: the account is read again once, not on every render', async () => {
        mockCreateFulfilmentAddress.mockRejectedValue(new Error('409'))
        const reads = jest.fn()
        const Parent = () => {
            const [, render] = React.useState(0)
            // as KycGateOnVerify does: a new function each time, and a read that renders again
            return checkout(
                {},
                jest.fn(() => {
                    reads()
                    render((n) => n + 1)
                })
            )
        }
        wrap(<Parent />)
        fireEvent.click(await screen.findByText('Show deposit address'))
        await waitFor(() => expect(reads).toHaveBeenCalled())
        await new Promise((resolve) => setTimeout(resolve, 100))
        expect(reads).toHaveBeenCalledTimes(1)
    })

    test('$9.12 of $10 leaves $0.88, on the button and in the transfer', async () => {
        mockGetCharge.mockResolvedValue({
            uuid: CHARGE,
            status: 'COMPLETED',
            tokenAmount: '10',
            settledAmount: '9.12',
            payments: [],
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        wrap(checkout({ paidUsd: 9.12 }))
        expect(await screen.findByTestId('kyc-gate-pay-balance')).toHaveTextContent('Pay $0.88 from balance')
        await tapPay()
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalled())
        expect(mockSendMoney.mock.calls[0]?.[1]).toBe('0.88')
    })
})

describe('KycGateUnlockedScreen', () => {
    test('renders unlocked copy and fires verify analytics', () => {
        const onVerify = jest.fn()
        wrap(
            <KycGateUnlockedScreen
                gate={{ required: false, passed: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0 }}
                onVerify={onVerify}
                onLater={jest.fn()}
            />,
            true
        )
        expect(screen.getByRole('heading', { name: 'Money received' })).toBeInTheDocument()
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_UNLOCKED_SHOWN, {
            arm: 'payment',
            required_usd: 10,
        })
        fireEvent.click(screen.getByTestId('kyc-gate-verify'))
        expect(onVerify).toHaveBeenCalledTimes(1)
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_VERIFY_STARTED, {
            arm: 'payment',
            required_usd: 10,
        })
    })
})

describe('useKycGateScreen', () => {
    test('returns null for non-gated users (non-HK/PH untouched)', () => {
        mockGate = { required: false, requiredUsd: 10, depositedUsd: 0 }
        wrap(<UseKycGateScreenHarness onExit={jest.fn()} />)
        expect(screen.getByTestId('normal-verify')).toBeInTheDocument()
    })

    test('returns gate screen while required', () => {
        mockGate = { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 }
        wrap(<UseKycGateScreenHarness onExit={jest.fn()} />)
        expect(screen.getByRole('heading', { name: 'Add $10 to unlock' })).toBeInTheDocument()
    })

    test('KycGateOnVerify clears confetti, syncs ?gate=checkout in URL, and returns to splash on back', async () => {
        mockClearConfetti.mockClear()
        const paymentGate: KycGate = {
            required: true,
            mode: 'payment',
            requiredUsd: 10,
            depositedUsd: 0,
            chargeId: 'chg-url',
        }
        const first = wrap(<KycGateOnVerify gate={paymentGate} onExit={jest.fn()} />, false, '?gate=checkout')
        expect(mockClearConfetti).toHaveBeenCalled()
        expect(screen.getByTestId('kyc-gate-checkout')).toBeInTheDocument()

        // Back from checkout returns to the gate splash instead of exiting to Home.
        fireEvent.click(screen.getByText('Rhino back'))
        expect(await screen.findByRole('heading', { name: 'Pay $10 to unlock' })).toBeInTheDocument()
        first.unmount()
    })
})

describe('KycGateCheckout — PostHog analytics', () => {
    const paymentGate: KycGate = {
        required: true,
        mode: 'payment',
        requiredUsd: 10,
        depositedUsd: 0,
        chargeId: 'chg-analytics',
    }

    beforeEach(() => {
        jest.clearAllMocks()
        window.sessionStorage.clear()
        window.localStorage.clear()
        mockGetCharge.mockResolvedValue({
            uuid: 'chg-analytics',
            status: 'PENDING',
            tokenAmount: '10',
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        mockCreateFulfilmentAddress.mockResolvedValue({ depositAddress: '0xrhino1', amountUsd: '10' })
        mockSendMoney.mockResolvedValue({ receipt: { transactionHash: `0x${'ab'.repeat(32)}` } })
        mockRecordPayment.mockResolvedValue({})
    })

    test('fires opened (external), qr_shown, network_selected, address_copied, and payment_submitted on external path', async () => {
        wrap(
            <KycGateCheckout
                gate={paymentGate}
                chargeId="chg-analytics"
                spendableUsd={3}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )

        await waitFor(() =>
            expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_CHECKOUT_OPENED, {
                arm: 'payment',
                method_available: 'external',
            })
        )
        fireEvent.click(await screen.findByText('Show deposit address'))
        await waitFor(() => expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_QR_SHOWN))

        mockCreateFulfilmentAddress.mockResolvedValueOnce({ depositAddress: 'So1anaAddr1', amountUsd: '10' })
        fireEvent.click(screen.getByText('Simulate select SOL'))
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_NETWORK_SELECTED, { network: 'SOL' })

        fireEvent.click(screen.getByText('Simulate copy address'))
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_ADDRESS_COPIED, {
            network: 'SOL',
            arm: 'payment',
        })

        fireEvent.click(screen.getByText('Simulate Rhino loading'))
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_PAYMENT_SUBMITTED)
    })

    test('fires opened (balance), pay_from_balance_tapped, and payment_submitted on balance path', async () => {
        wrap(
            <KycGateCheckout
                gate={paymentGate}
                chargeId="chg-analytics"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )

        await waitFor(() =>
            expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_CHECKOUT_OPENED, {
                arm: 'payment',
                method_available: 'balance',
            })
        )

        fireEvent.click(await screen.findByTestId('kyc-gate-pay-balance'))
        await waitFor(() =>
            expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_PAY_FROM_BALANCE_TAPPED)
        )
        await waitFor(() => expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.KYC_GATE_PAYMENT_SUBMITTED))
    })
})

describe('the choice', () => {
    const choice: KycGateChoice = {
        payment: { requiredUsd: 10, paidUsd: 0, status: 'open' },
        deposit: { requiredUsd: 100, depositedUsd: 0 },
    }
    const gate: KycGate = { required: true, mode: 'deposit', requiredUsd: 100, depositedUsd: 0, choice }
    const show = (over: Partial<KycGateChoice> = {}, top: Partial<KycGate> = {}) => {
        const shown = { ...gate, ...top, choice: { ...choice, ...over } }
        return wrap(<KycGateOnVerify gate={shown} onExit={jest.fn()} />)
    }

    beforeEach(() => {
        jest.clearAllMocks()
        mockOpenUnlockPayment.mockResolvedValue({ chargeId: 'chg-choice' })
        mockGetCharge.mockResolvedValue({ status: 'PENDING', tokenAmount: '10', payments: [] })
        mockCreateFulfilmentAddress.mockResolvedValue({ depositAddress: '0xabc', amountUsd: '10', supportedChains: [] })
    })

    test('shows both prices and what comes back, and opens nothing by itself', () => {
        show()
        expect(screen.getByTestId('kyc-gate-choose-payment')).toHaveTextContent(
            /Pay \$10.*One-time fee.*Ask for a refund if/
        )
        expect(screen.getByTestId('kyc-gate-choose-deposit')).toHaveTextContent(/Add \$100.*It stays yours/)
        expect(mockOpenUnlockPayment).not.toHaveBeenCalled()
    })

    test('paying asks the API for the charge and opens its checkout for $10, not $100', async () => {
        show()
        fireEvent.click(screen.getByTestId('kyc-gate-choose-payment'))
        expect(await screen.findByText('Pay $10 to Peanut')).toBeInTheDocument()
        expect(mockOpenUnlockPayment).toHaveBeenCalledTimes(1)
        expect(mockGetCharge).toHaveBeenCalledWith('chg-choice')
        // the account then names the charge, so leaving and coming back finds it
        expect(mockFetchUser).toHaveBeenCalled()
    })

    test('a refused opening stays on the choice, says so and reads the offer again', async () => {
        mockOpenUnlockPayment.mockRejectedValue(new Error('409'))
        show()
        fireEvent.click(screen.getByTestId('kyc-gate-choose-payment'))
        expect(await screen.findByText('Couldn’t load payment.')).toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-choose-deposit')).toBeInTheDocument()
        expect(mockFetchUser).toHaveBeenCalled()
    })

    test.each(['PENDING', 'CANCELLED', undefined])(
        'money on its way holds the checkout while the charge reads %s',
        async (status) => {
            mockGetCharge.mockResolvedValue({ status, tokenAmount: '10', payments: [] })
            show(
                { payment: { ...choice.payment!, status: 'confirming', chargeId: 'chg-1' } },
                { mode: 'payment', paymentStatus: 'PROCESSING', chargeId: 'chg-1' }
            )
            expect(await screen.findByTestId('kyc-gate-confirming')).toBeInTheDocument()
            expect(screen.queryByTestId('kyc-gate-balance-top')).not.toBeInTheDocument()
            expect(screen.queryByTestId('kyc-gate-choose-deposit')).not.toBeInTheDocument()
            expect(screen.queryByTestId('kyc-gate-terminal-error')).not.toBeInTheDocument()
        }
    )

    test('the checkout asks for what the API says is left, and reads it again right before it sends', async () => {
        const checkout = (
            <KycGateCheckout
                gate={{ ...gate, mode: 'payment', requiredUsd: 10, paidUsd: 4 }}
                chargeId="chg-1"
                spendableUsd={25}
                onBack={jest.fn()}
                onPaid={jest.fn()}
            />
        )
        // while the charge loads, the full price never shows
        mockGetCharge.mockReturnValue(new Promise(() => {}))
        const waiting = wrap(checkout)
        expect(screen.getByText('Pay $6 to Peanut')).toBeInTheDocument()
        waiting.unmount()
        // $4 arrived on an older charge: the charge the API sends shows the whole price and all that arrived
        const charge = (settledAmount: string) => ({
            uuid: 'chg-1',
            status: 'COMPLETED',
            tokenAmount: '10',
            settledAmount,
            payments: [],
            requestLink: { recipientAddress: '0x1111111111111111111111111111111111111111' },
        })
        mockGetCharge.mockResolvedValue(charge('4'))
        wrap(checkout)
        const pay = await screen.findByTestId('kyc-gate-pay-balance')
        await waitFor(() => expect(pay).toHaveTextContent('Pay $6 from balance'))
        // $3 more arrives while the screen is open
        mockGetCharge.mockResolvedValue(charge('7'))
        fireEvent.click(pay)
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalled())
        expect(mockSendMoney.mock.calls[0]?.[1]).toBe('3')
    })

    test.each([
        ['in review', { ...choice.payment!, status: 'review' as const, chargeId: 'chg-1' }],
        ['no longer offered', undefined],
    ])('a payment that is %s has no checkout, also from its own URL', (_name, payment) => {
        const shown = { ...gate, choice: { ...choice, payment } }
        wrap(<KycGateOnVerify gate={shown} onExit={jest.fn()} />, false, '?gate=checkout')
        expect(screen.queryByTestId('kyc-gate-checkout')).not.toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-choose-deposit')).toBeInTheDocument()
    })

    test('what arrived on each option is taken off it', () => {
        show({
            payment: { ...choice.payment!, paidUsd: 4 },
            deposit: { requiredUsd: 100, depositedUsd: 60 },
        })
        expect(screen.getByTestId('kyc-gate-choose-payment')).toHaveTextContent(/Pay \$6 more.*\$4 arrived/)
        expect(screen.getByTestId('kyc-gate-choose-deposit')).toHaveTextContent(
            /Add \$40 more.*\$60 arrived.*It stays yours/
        )
    })

    test('a payment in review cannot be paid again; with no payment offered only the deposit shows', () => {
        const { unmount } = show({ payment: { ...choice.payment!, status: 'review' } })
        fireEvent.click(screen.getByTestId('kyc-gate-choose-payment'))
        expect(mockOpenUnlockPayment).not.toHaveBeenCalled()
        unmount()
        show({ payment: undefined })
        expect(screen.queryByTestId('kyc-gate-choose-payment')).not.toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-choose-deposit')).toBeInTheDocument()
    })

    test.each([
        ['in review', { ...choice.payment!, status: 'review' as const }],
        ['not offered', undefined],
    ])('with the payment %s, the screen speaks of the deposit only', (_name, payment) => {
        show({ payment })
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Add $100 to start')
        expect(offersPayment({ ...choice, payment })).toBe(false)
        expect(offersPayment(choice)).toBe(true)
    })

    test('says that both options take crypto, that the price is a fee, and that a refund is asked for', () => {
        show({})
        expect(screen.getByText('With crypto. Then a 3-minute ID check.')).toBeInTheDocument()
        expect(screen.getByTestId('kyc-gate-choose-payment')).toHaveTextContent(/One-time fee\. Ask for a refund if/)
    })

    test('knows money on its way from either form of the gate', () => {
        expect(isGatePaymentConfirming(gate)).toBe(false)
        const confirming = { ...choice.payment!, status: 'confirming' as const }
        expect(isGatePaymentConfirming({ ...gate, choice: { ...choice, payment: confirming } })).toBe(true)
        expect(isGatePaymentConfirming({ ...gate, choice: undefined, paymentStatus: 'PROCESSING' })).toBe(true)
    })
})
