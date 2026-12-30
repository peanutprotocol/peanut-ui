import { randomUUID } from 'node:crypto'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import type { ComponentProps } from 'react'
import enMessages from '@/i18n/app/messages/en.json'
import { AccountPaymentScreen } from '../components/AccountPaymentScreen'
import { accountOrderKey } from '../accountOrder'
import { DEPOSIT_RAILS } from '../rails'
import type { ExtraAccountPayment } from '../types'
import { CLAIMABLE_EUR, CLAIMABLE_USD_PREVIEW } from '../__fixtures__/railPolicy'

const RECIPIENT = '0x1111111111111111111111111111111111111111'
// the double-send guard lives as long as the page, so every test pays a charge of its own
let testNumber = 0
let CHARGE = ''
Object.defineProperty(window.crypto, 'randomUUID', { value: randomUUID, configurable: true })
const mockHold = jest.fn()
const mockRelease = jest.fn()
const mockRetryBalance = jest.fn()
const mockOutcome = jest.fn()
const mockResumeUnlock = jest.fn()
jest.mock('@/services/unlock-payment', () => ({
    holdUnlockPayment: (...args: unknown[]) => mockHold(...args),
    releaseUnlockPayment: (...args: unknown[]) => mockRelease(...args),
}))
jest.mock('@/utils/userop-outcome', () => ({
    resumeUnlockOperation: (...args: unknown[]) => mockResumeUnlock(...args),
    readUserOpOutcome: (...args: unknown[]) => mockOutcome(...args),
}))
const mockSendMoney = jest.fn()
const mockRecordPayment = jest.fn()
const mockGetCharge = jest.fn()
const mockOrder = jest.fn()
const mockRenew = jest.fn()
let mockBalance: bigint | undefined = 25_000_000n
// only the day is fixed: the waits run as they do in the app
const REAL_TIMERS = [
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'setImmediate',
    'clearImmediate',
    'queueMicrotask',
    'nextTick',
    'performance',
    'requestAnimationFrame',
    'cancelAnimationFrame',
] as const

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ userId: 'user-1', user: { user: { userId: 'user-1' } } }),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        address: '0x2222222222222222222222222222222222222222',
        sendMoney: mockSendMoney,
        availableSpendableBalance: mockBalance,
        isSpendableBalanceReady: mockBalance !== undefined,
        isSpendableBalanceSettled: true,
        isSpendableBalanceUnavailable: mockBalance === undefined,
        retryBalance: mockRetryBalance,
    }),
}))
jest.mock('@/features/payments/shared/hooks/usePaymentRecorder', () => ({
    usePaymentRecorder: () => ({ recordPayment: mockRecordPayment }),
}))
jest.mock('@/services/charges', () => ({ chargesApi: { get: (id: string) => mockGetCharge(id) } }))
jest.mock('@/services/deposit-accounts', () => ({
    orderExtraAccount: (method: string) => mockOrder(method),
    renewDepositAccount: (id: string) => mockRenew(id),
}))
jest.mock('../useDepositAccounts', () => ({ DEPOSIT_ACCOUNTS_QUERY_KEY: ['deposit-accounts'] }))
jest.mock('@/hooks/useBridgeProviderId', () => ({ useBridgeProviderId: () => 'bridge' }))
const mockOpenAddMoney = jest.fn()
jest.mock('@/features/add-money/drawer/useAddMoneyAction', () => ({
    useAddMoneyAction: ({ targetUsd, spendableUsd }: { targetUsd: number; spendableUsd?: number }) => ({
        gapUsd: spendableUsd === undefined ? undefined : Math.max(0, targetUsd - spendableUsd),
        openAddMoney: mockOpenAddMoney,
        drawer: null,
    }),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))

const charge = (status = 'PENDING', settledAmount?: string) => ({
    uuid: CHARGE,
    unlockHoldSupported: true,
    companyCharge: 'deposit_account',
    status,
    tokenAmount: '10',
    settledAmount,
    requestLink: { recipientAddress: RECIPIENT },
    payments: [],
})
const answer = (status: string, over = {}) => ({
    outcome: status === 'open' || status === 'confirming' ? 'payment_required' : status,
    payment: { chargeId: CHARGE, amountUsd: 10, months: 6, status, ...over },
})
const listed = (status: ExtraAccountPayment['status']): ExtraAccountPayment => ({
    method: 'SEPA_EU',
    currency: 'EUR',
    status,
    amountUsd: 10,
    chargeId: CHARGE,
})
const held = {
    id: 'acct-eur',
    railId: 'bridge.sepa_eu',
    country: 'DEU',
    currency: 'EUR',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: 'anyone' },
    paid: { until: '2027-06-30T00:00:00.000Z', renewal: { priceUsd: 10, months: 6 } },
} as const

type Props = ComponentProps<typeof AccountPaymentScreen>
function show(over: Partial<Props> = {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const props: Props = {
        rail: DEPOSIT_RAILS.SEPA_EU,
        terms: { ...CLAIMABLE_EUR, extra: true },
        price: { priceUsd: 10, months: 6 },
        payments: [],
        userName: 'Demo User',
        // the claim that runs every check, and leaves its answer where the payment starts from
        onOrder: jest.fn(async () => {
            const given = await mockOrder('SEPA_EU')
            client.setQueryData(accountOrderKey('user-1', 'SEPA_EU'), given)
        }),
        onBack: jest.fn(),
        onDone: jest.fn(),
        onGated: jest.fn(),
        onContactSupport: jest.fn(),
        ...over,
    }
    const ui = (now: Props) => (
        <QueryClientProvider client={client}>
            <NextIntlClientProvider locale="en" messages={enMessages}>
                <AccountPaymentScreen {...now} />
            </NextIntlClientProvider>
        </QueryClientProvider>
    )
    const view = render(ui(props))
    return { props, client, view, ui, update: (next: Partial<Props>) => view.rerender(ui({ ...props, ...next })) }
}
const expectRows = (rows: Record<string, string>) => {
    for (const [label, value] of Object.entries(rows))
        expect(screen.getByText(label).closest('.ds-data-row')).toHaveTextContent(value)
}
const payButton = () => screen.queryByTestId('account-payment-pay')
const tap = async () => {
    await act(async () => {
        fireEvent.click(payButton()!)
    })
}

beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers({ now: new Date('2027-01-15T12:00:00.000Z'), doNotFake: [...REAL_TIMERS] })
    CHARGE = `charge-${++testNumber}`
    window.localStorage.clear()
    window.sessionStorage.clear()
    mockBalance = 25_000_000n
    mockHold.mockResolvedValue({ amountUsd: '10' })
    mockRelease.mockResolvedValue(undefined)
    mockGetCharge.mockResolvedValue(charge())
    mockOrder.mockResolvedValue(answer('open'))
    mockRenew.mockResolvedValue(answer('open'))
    mockSendMoney.mockResolvedValue({ receipt: { transactionHash: `0x${'a'.repeat(64)}` } })
    mockRecordPayment.mockResolvedValue({})
})

afterEach(() => jest.useRealTimers())

describe('before the tap', () => {
    it('puts the price, the period, its end and the refund beside the button, and asks for nothing', async () => {
        show()
        expect(screen.getByText('EUR account')).toBeInTheDocument()
        expectRows({
            Price: '$10',
            Until: 'July 16, 2027',
            Renewal: 'Only if you tap',
            'If it doesn’t open': '$10 back',
        })
        expect(screen.queryByText('Peanut balance')).toBeNull()
        expect(payButton()).toHaveTextContent('Pay $10 from balance')
        expect(mockOrder).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('says that the state can still change who may pay in, before a dollar account is paid', () => {
        const { update } = show({ rail: DEPOSIT_RAILS.ACH_US, terms: { ...CLAIMABLE_USD_PREVIEW, extra: true } })
        const limits = enMessages.depositAccounts.details.termsToggle
        fireEvent.click(screen.getByRole('button', { name: new RegExp(limits) }))
        const warning = enMessages.depositAccounts.claim.statePending
        expect(screen.getByText(warning)).toBeInTheDocument()
        update({ rail: DEPOSIT_RAILS.ACH_US, terms: { ...CLAIMABLE_USD_PREVIEW, preview: undefined, extra: true } })
        expect(screen.queryByText(warning)).toBeNull()
    })

    it('adds the missing money first', () => {
        mockBalance = 3_000_000n
        show()
        expect(payButton()).toBeNull()
        fireEvent.click(screen.getByTestId('account-payment-add-money'))
        expect(screen.getByTestId('account-payment-add-money')).toHaveTextContent('$7')
        expect(mockOpenAddMoney).toHaveBeenCalled()
        // why it asks for more
        expectRows({ Price: '$10', 'Peanut balance': '$3' })
    })
})

describe('one tap', () => {
    it('runs the checks, then pays the charge once, and waits', async () => {
        show()
        await tap()
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalledTimes(1))
        expect(mockSendMoney).toHaveBeenCalledWith(
            RECIPIENT,
            '10',
            expect.objectContaining({ kind: 'REQUEST_PAY', chargeId: CHARGE, unlockHoldId: mockHold.mock.calls[0][1] })
        )
        expect(await screen.findByText('Confirming your $10 payment')).toBeInTheDocument()
        expect(payButton()).toBeNull()
        expect(mockRecordPayment).toHaveBeenCalledTimes(1)
    })

    it('never pays twice on a double tap', async () => {
        show()
        await act(async () => {
            fireEvent.click(payButton()!)
            fireEvent.click(payButton()!)
        })
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalled())
        await screen.findByText('Confirming your $10 payment')
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    it('does not pay a price the user did not tap: that needs its own tap', async () => {
        mockOrder.mockResolvedValue(answer('open', { amountUsd: 12 }))
        mockGetCharge.mockResolvedValue({ ...charge(), tokenAmount: '12' })
        show()
        await tap()
        await waitFor(() => expect(payButton()).toHaveTextContent('Pay $12 from balance'))
        await waitFor(() => expect(payButton()).toBeEnabled())
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it.each(['PROCESSING', 'COMPLETED'])('does not pay a charge that is %s', async (status) => {
        mockGetCharge.mockResolvedValue(charge(status, status === 'COMPLETED' ? '4' : undefined))
        show()
        await tap()
        expect(await screen.findByText('Confirming your $10 payment')).toBeInTheDocument()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('says that it checks, never that it failed, when the answer to the payment is lost', async () => {
        mockRecordPayment.mockRejectedValue(new Error('timeout'))
        show()
        await tap()
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalledTimes(1))
        expect(await screen.findByText('Confirming your $10 payment')).toBeInTheDocument()
        expect(screen.queryByText(/failed/i)).toBeNull()
        expect(payButton()).toBeNull()
    })

    // the unlock checkout stayed on "Confirming" for good here
    it('gives the button back once it is proven that nothing left the wallet', async () => {
        mockOutcome.mockResolvedValue('reverted')
        mockSendMoney.mockImplementation(async (_to, _amount, options) => {
            options.onBroadcast({ via: 'wallet', userOp: { userOpHash: '0xop', nonce: '1' } })
            throw Object.assign(new Error('timeout'), { spendMayHaveBroadcast: true })
        })
        show()
        await tap()
        expect(await screen.findByText(enMessages.payment.errors.paymentNotSent)).toBeInTheDocument()
        await waitFor(() => expect(payButton()).toBeEnabled())
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    it('offers another try when nothing was sent', async () => {
        mockSendMoney.mockRejectedValue(new Error('user rejected'))
        show()
        await tap()
        expect(await screen.findByText('Payment failed. Try again.')).toBeInTheDocument()
        await waitFor(() => expect(payButton()).toBeEnabled())
    })

    it('says why the checks refused, and that is all', () => {
        show({ orderError: 'You’ve reached your account limit.' })
        expect(screen.getByText('You’ve reached your account limit.')).toBeInTheDocument()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })
})

describe('after the payment', () => {
    it('asks once more as soon as the money is booked, and hands the open account over', async () => {
        const { update, props } = show()
        await tap()
        await screen.findByText('Confirming your $10 payment')
        mockOrder.mockClear()
        mockOrder.mockResolvedValue({ outcome: 'opened', depositAccount: held })
        await act(async () => update({ payments: [listed('opening')] }))
        await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1))
        expect(mockOrder).toHaveBeenCalledTimes(1)
    })

    it('picks a payment up again after a restart, without a pay button', async () => {
        mockOrder.mockResolvedValue(answer('confirming'))
        show({ payments: [listed('confirming')] })
        expect(screen.getByText('Confirming your $10 payment')).toBeInTheDocument()
        await waitFor(() => expect(mockOrder).toHaveBeenCalledTimes(1))
        expect(payButton()).toBeNull()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('gives the button back after a restart once the payment that was on its way is gone', async () => {
        mockOrder.mockResolvedValue(answer('confirming'))
        const { update } = show({ payments: [listed('confirming')] })
        await waitFor(() => expect(mockOrder).toHaveBeenCalledTimes(1))
        // another device gave its reservation back: the read lists nothing, but only the order may say that it is open
        mockOrder.mockResolvedValue(answer('open'))
        await act(async () => update({ payments: [] }))
        expect(payButton()).toBeNull()
        await waitFor(() => expect(mockOrder).toHaveBeenCalledTimes(2), { timeout: 12_000 })
        await waitFor(() => expect(payButton()).toBeEnabled())
        expect(mockSendMoney).not.toHaveBeenCalled()
    }, 20_000)

    it('names the amount of the payment it checks, not what an account costs today', () => {
        show({ payments: [listed('review')], price: { priceUsd: 12, months: 6 } })
        expect(screen.getByText('We’re checking your $10 payment')).toBeInTheDocument()
    })

    it('sends an unknown payment to support, and asks for nothing', () => {
        const { props } = show({ payments: [listed('review')] })
        expect(screen.getByText('We’re checking your $10 payment')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(props.onContactSupport).toHaveBeenCalled()
        expect(mockOrder).not.toHaveBeenCalled()
    })

    it('says what goes back when the account did not open', async () => {
        mockOrder.mockResolvedValue({ outcome: 'payment_refunded', payment: answer('refund_owed').payment })
        const { update } = show()
        await tap()
        expect(await screen.findByText('Your $10 is on its way back.')).toBeInTheDocument()
        await act(async () => update({ payments: [{ ...listed('refunded'), amountUsd: 12 }] }))
        expect(screen.getByText('Your $12 is back in your balance.')).toBeInTheDocument()
    })
})

describe('a paused account whose paid time ended', () => {
    it('comes back for the same price, and its bank details can change', () => {
        const paused = { since: '2027-01-01T00:00:00.000Z', reason: 'unpaid' as const }
        show({ terms: { ...CLAIMABLE_EUR, extra: true, reopens: true, paused } })
        expectRows({ Price: '$10', 'If it doesn’t switch on': '$10 back', 'Bank details': 'Can change' })
        expect(screen.queryByText('If it doesn’t open')).toBeNull()
    })
})

describe('the next visit', () => {
    it('offers the account again after a payment that came back', async () => {
        mockOrder.mockResolvedValue({ outcome: 'payment_refunded', payment: answer('refund_owed').payment })
        const { view, ui, props } = show()
        await tap()
        await screen.findByText('Your $10 is on its way back.')
        view.unmount()
        render(ui({ ...props, payments: [listed('refund_owed')] }))
        expect(payButton()).toHaveTextContent('Pay $10 from balance')
        expect(screen.queryByText('Your $10 is on its way back.')).toBeNull()
    })
})

describe('more months of a held account', () => {
    it('says when it pauses without a payment, and pays through the renewal', async () => {
        const { props } = show({ account: held, terms: undefined, price: held.paid.renewal })
        expectRows({ Price: '$10', Until: 'December 30, 2027', 'If you don’t pay': 'Pauses June 30, 2027' })
        expect(screen.queryByText('If it doesn’t open')).toBeNull()
        await tap()
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalledTimes(1))
        expect(mockRenew).toHaveBeenCalledWith('acct-eur')
        expect(mockOrder).not.toHaveBeenCalled()
        expect(props.onDone).not.toHaveBeenCalled()
    })

    it('ends once the account is renewed', async () => {
        mockRenew.mockResolvedValue({ outcome: 'renewed', paidUntil: '2027-12-30T00:00:00.000Z' })
        const { props } = show({ account: held, terms: undefined, price: held.paid.renewal })
        await tap()
        await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1))
        expect(mockSendMoney).not.toHaveBeenCalled()
    })
})

describe('the payment the user confirmed', () => {
    it('does not send while another device holds the charge', async () => {
        mockHold.mockResolvedValue(null)
        show()
        await tap()
        await waitFor(() => expect(mockHold).toHaveBeenCalledWith(CHARGE, expect.any(String)))
        expect(mockSendMoney).not.toHaveBeenCalled()
        // the order knows whether the other device pays, or whether another charge takes the money now
        await waitFor(() => expect(mockOrder).toHaveBeenCalledTimes(2))
    })

    it('never sends without reservation support', async () => {
        mockGetCharge.mockResolvedValue({ ...charge(), unlockHoldSupported: false })
        show()
        await tap()
        await screen.findByText('Couldn’t load payment.')
        expect(mockHold).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it.each(['12', '10.000001', '10.0000001'])('refuses a final charge of %s', async (tokenAmount) => {
        mockGetCharge.mockResolvedValueOnce(charge()).mockResolvedValue({ ...charge(), tokenAmount })
        show()
        await tap()
        await screen.findByText('Couldn’t load payment.')
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('gives back a reservation for a different amount without signing', async () => {
        mockHold.mockResolvedValue({ amountUsd: '10.000001' })
        show()
        await tap()
        await waitFor(() => expect(mockRelease).toHaveBeenCalledWith(mockHold.mock.calls[0][1]))
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it.each([
        { priceUsd: 12, months: 6 },
        { priceUsd: 10, months: 3 },
    ])('does not follow a changed offer %j', async (price) => {
        let finish!: (value: unknown) => void
        mockOrder.mockReturnValue(
            new Promise((resolve) => {
                finish = resolve
            })
        )
        const { update } = show()
        await tap()
        update({ price })
        mockGetCharge.mockResolvedValue({ ...charge(), tokenAmount: String(price.priceUsd) })
        await act(async () => finish(answer('open', { amountUsd: price.priceUsd, months: price.months })))
        await waitFor(() => expect(mockGetCharge).toHaveBeenCalled())
        await waitFor(() => expect(payButton()).toBeEnabled())
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('a successful background read after a failed load needs a new tap', async () => {
        mockGetCharge.mockRejectedValueOnce(new Error('offline'))
        const { client } = show()
        await tap()
        await screen.findByText('Couldn’t load payment.')
        await act(async () => {
            await client.refetchQueries({ queryKey: ['bank-account-charge', CHARGE] })
        })
        await waitFor(() => expect(payButton()).toBeEnabled())
        expect(mockSendMoney).not.toHaveBeenCalled()
        await tap()
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalledTimes(1))
    })

    it('retries the same signed account payment when the bind reply is lost', async () => {
        const sender = '0x2222222222222222222222222222222222222222'
        const signed = { sender, signature: '0x1234' }
        mockOutcome.mockResolvedValue('not-found')
        mockResumeUnlock.mockResolvedValue(undefined)
        mockSendMoney.mockImplementationOnce(async (_to, _amount, options) => {
            const unlock = { holdId: options.unlockHoldId, signed }
            options.onBroadcast({ via: 'wallet', userOp: { userOpHash: '0xop', nonce: '1', unlock } })
            throw Object.assign(new Error('timeout'), { spendMayHaveBroadcast: true })
        })
        show()
        await tap()
        await waitFor(() =>
            expect(mockResumeUnlock).toHaveBeenCalledWith(
                CHARGE,
                { userOpHash: '0xop', nonce: '1', unlock: { holdId: mockHold.mock.calls[0][1], signed } },
                sender
            )
        )
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
        expect(mockRelease).not.toHaveBeenCalled()
        expect(payButton()).toBeNull()
    })

    it('books only the mined hash when the wallet has no receipt', async () => {
        mockOutcome.mockResolvedValue({ executed: '0xmined' })
        mockSendMoney.mockImplementation(async (_to, _amount, options) => {
            options.onBroadcast({ via: 'wallet', userOp: { userOpHash: '0xop', nonce: '1' } })
            return { userOpHash: '0xop' }
        })
        show()
        await tap()
        await waitFor(() =>
            expect(mockRecordPayment).toHaveBeenCalledWith(expect.objectContaining({ txHash: '0xmined' }))
        )
        expect(mockRecordPayment).toHaveBeenCalledTimes(1)
        expect(mockRelease).not.toHaveBeenCalled()
    })

    it.each([
        { kind: 'opening', account: undefined },
        { kind: 'renewal', account: held },
    ])('resumes a lost $kind payment with an empty wallet', async ({ account }) => {
        mockRecordPayment.mockRejectedValue(new Error('offline'))
        const { view } = show({ account })
        await tap()
        await waitFor(() => expect(mockRecordPayment).toHaveBeenCalledTimes(2))
        view.unmount()
        window.sessionStorage.clear()
        mockBalance = 0n
        mockRecordPayment.mockClear().mockResolvedValue({})
        show({ account })
        expect(screen.queryByTestId('account-payment-add-money')).toBeNull()
        await waitFor(() =>
            expect(mockRecordPayment).toHaveBeenCalledWith(
                expect.objectContaining({ chargeId: CHARGE, txHash: `0x${'a'.repeat(64)}` })
            )
        )
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
        expect(mockRelease).not.toHaveBeenCalled()
    })

    it('a closed charge with money at risk offers support while the order is unresolved', async () => {
        const { client, props } = show()
        await tap()
        await screen.findByText('Confirming your $10 payment')
        mockGetCharge.mockResolvedValue(charge('FAILED'))
        await act(async () => {
            await client.refetchQueries({ queryKey: ['bank-account-charge', CHARGE] })
        })
        fireEvent.click(await screen.findByRole('button', { name: 'Contact support' }))
        expect(props.onContactSupport).toHaveBeenCalled()
        expect(mockOrder).toHaveBeenCalledTimes(2)
        expect(mockRelease).not.toHaveBeenCalled()
    })

    describe('a charge that closed and has a replacement', () => {
        const replace = () => {
            mockOrder.mockResolvedValue(answer('open', { chargeId: 'replacement', amountUsd: 12 }))
            mockGetCharge.mockImplementation(async (id) =>
                id === CHARGE ? charge('CANCELLED') : { ...charge(), uuid: id, tokenAmount: '12' }
            )
        }
        const readCharge = (client: QueryClient) =>
            act(async () => {
                await client.refetchQueries({ queryKey: ['bank-account-charge', CHARGE] })
            })

        it('waits for a tap of its own when nothing was signed for the first one', async () => {
            const { client, update } = show({ price: { priceUsd: 12, months: 6 } })
            mockOrder.mockResolvedValue(answer('open'))
            await tap()
            await waitFor(() => expect(payButton()).toHaveTextContent('$10'))
            replace()
            await readCharge(client)
            await waitFor(() => expect(payButton()).toHaveTextContent('$12'))
            update({ price: { priceUsd: 12, months: 6 } })
            expect(payButton()).toBeEnabled()
            expect(mockSendMoney).not.toHaveBeenCalled()
        })

        it('is not paid while money for the first one may be on its way, also after a restart', async () => {
            const { client, view } = show()
            await tap()
            await screen.findByText('Confirming your $10 payment')
            replace()
            await readCharge(client)
            // support, with the amount that left, and no way to pay again
            await screen.findByText('We’re checking your $10 payment')
            await waitFor(() => expect(mockOrder).toHaveBeenCalledTimes(2))
            expect(payButton()).toBeNull()

            view.unmount()
            show()
            await screen.findByText('We’re checking your $10 payment')
            expect(payButton()).toBeNull()
            expect(mockSendMoney).toHaveBeenCalledTimes(1)
        })

        it('can be paid once it is proven that the first transfer never ran', async () => {
            let outcome = 'unknown'
            mockOutcome.mockImplementation(async () => outcome)
            mockSendMoney.mockImplementationOnce(async (_to, _amount, options) => {
                options.onBroadcast({ via: 'wallet', userOp: { userOpHash: '0xop', nonce: '1' } })
                throw Object.assign(new Error('timeout'), { spendMayHaveBroadcast: true })
            })
            const { client } = show()
            await tap()
            await waitFor(() => expect(mockSendMoney).toHaveBeenCalledTimes(1))
            replace()
            await readCharge(client)
            await screen.findByText('We’re checking your $10 payment')
            expect(payButton()).toBeNull()
            outcome = 'reverted'
            await waitFor(() => expect(payButton()).toHaveTextContent('$12'), { timeout: 20_000 })
            expect(mockSendMoney).toHaveBeenCalledTimes(1)
        }, 30_000)
    })

    it('reads the account again when renewal expired', async () => {
        mockRenew.mockRejectedValue({ name: 'ApiError', status: 409, code: 'DEPOSIT_ACCOUNT_NOT_RENEWABLE' })
        const { client } = show({ account: held })
        const read = jest.spyOn(client, 'invalidateQueries')
        await tap()
        await waitFor(() => expect(read).toHaveBeenCalledWith({ queryKey: ['deposit-accounts'] }))
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('uses only the current refund when an older payment came back', async () => {
        mockOrder.mockResolvedValue({ outcome: 'payment_refunded', payment: answer('refund_owed').payment })
        show({ payments: [{ ...listed('refunded'), amountUsd: 12, chargeId: 'old' }] })
        await tap()
        await screen.findByText('Your $10 is on its way back.')
    })

    it('retries an unavailable balance without ordering', () => {
        mockBalance = undefined
        show()
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        expect(mockRetryBalance).toHaveBeenCalledTimes(1)
        expect(mockOrder).not.toHaveBeenCalled()
    })
})
