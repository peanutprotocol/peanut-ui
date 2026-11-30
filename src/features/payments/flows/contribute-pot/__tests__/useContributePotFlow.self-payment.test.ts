import { act } from '@testing-library/react'
import { renderHookWithIntl } from '@/test-utils/intl'

const wallet = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd'
const peer = '0x1111111111111111111111111111111111111111'
const mockCreateCharge = jest.fn()
const mockSendMoney = jest.fn()
const mockRecordPayment = jest.fn()
const ctx = {
    amount: '10',
    usdAmount: '10',
    request: { uuid: 'request-1' },
    recipient: { address: peer, userId: 'peer-user' },
    attachment: {},
    contributors: [],
    totalAmount: 10,
    totalCollected: 0,
    error: { showError: false, errorMessage: '' },
    setError: jest.fn(),
    setIsLoading: jest.fn(),
    setCharge: jest.fn(),
    setPayment: jest.fn(),
    setTxHash: jest.fn(),
    setAmount: jest.fn(),
    setIsSuccess: jest.fn(),
    setCurrentView: jest.fn(),
    refetchRequestPot: jest.fn(),
}
jest.mock('../ContributePotFlowContext', () => ({ useContributePotFlowContext: () => ctx }))
jest.mock('@/features/payments/shared/hooks/useChargeManager', () => ({
    useChargeManager: () => ({ createCharge: mockCreateCharge }),
}))
jest.mock('@/features/payments/shared/hooks/usePaymentRecorder', () => ({
    usePaymentRecorder: () => ({ recordPayment: mockRecordPayment }),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ address: wallet, sendMoney: mockSendMoney, hasSufficientSpendableBalance: () => true }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'payer-user' } } }) }))
jest.mock('@/hooks/useFriendlyError', () => ({ useFriendlyError: () => String }))
jest.mock('@/utils/settled-tx-hash.utils', () => ({ resolveSettledTxHash: () => ({ hash: '0xhash' }) }))
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: peer,
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
}))

import { useContributePotFlow } from '../useContributePotFlow'
import { SpendRecoveryAbortedError } from '@/hooks/wallet/signSpendRetry'

beforeEach(() => {
    jest.clearAllMocks()
    ctx.recipient = { address: peer, userId: 'peer-user' }
    mockCreateCharge.mockResolvedValue({ uuid: 'charge-1' })
    mockSendMoney.mockResolvedValue({ txHash: '0xhash' })
    mockRecordPayment.mockResolvedValue({ uuid: 'payment-1' })
})

test.each(['address', 'userId'])(
    'creates, sends and records a contribution to the payer own request (%s)',
    async (identity) => {
        ctx.recipient =
            identity === 'address'
                ? { address: wallet.toUpperCase().replace('0X', '0x'), userId: 'other' }
                : { address: peer, userId: 'payer-user' }
        const { result } = renderHookWithIntl(() => useContributePotFlow())
        expect(result.current.canProceed).toBe(true)
        expect(result.current.error.showError).toBe(false)
        await act(async () => {
            expect(await result.current.executeContribution()).toEqual({ success: true })
        })
        expect(mockCreateCharge).toHaveBeenCalledWith(
            expect.objectContaining({
                requestId: 'request-1',
                transactionType: 'REQUEST',
                tokenAmount: '10',
                recipientAddress: ctx.recipient.address,
            })
        )
        expect(mockSendMoney).toHaveBeenCalledWith(ctx.recipient.address, '10', {
            kind: 'REQUEST_PAY',
            chargeId: 'charge-1',
            onBroadcast: expect.any(Function),
        })
        expect(mockRecordPayment).toHaveBeenCalledWith(
            expect.objectContaining({ chargeId: 'charge-1', txHash: '0xhash', payerAddress: wallet })
        )
        expect(ctx.setIsSuccess).toHaveBeenCalledWith(true)
        // the paid amount leaves the URL, so a return never offers it again (TASK-25467)
        expect(ctx.setAmount).toHaveBeenCalledWith('')
    }
)

test('a peer contribution still creates, sends and records', async () => {
    const { result } = renderHookWithIntl(() => useContributePotFlow())
    expect(result.current.error.showError).toBe(false)
    await act(async () => {
        expect(await result.current.executeContribution()).toEqual({ success: true })
    })
    expect(mockCreateCharge).toHaveBeenCalledTimes(1)
    expect(mockSendMoney).toHaveBeenCalledWith(peer, '10', {
        kind: 'REQUEST_PAY',
        chargeId: 'charge-1',
        onBroadcast: expect.any(Function),
    })
    expect(mockRecordPayment).toHaveBeenCalledTimes(1)
})

/**
 * The spend engine's pre-prepare controller check can end the attempt before
 * anything is prepared or signed — a dismissed card re-approval, or the screen
 * left. Nothing was paid, so the flow must not show a failed contribution.
 */
test('a cancelled card re-approval ends the attempt without a failure message', async () => {
    mockSendMoney.mockRejectedValue(new SpendRecoveryAbortedError(new Error('grant dismissed')))
    const { result } = renderHookWithIntl(() => useContributePotFlow())

    await act(async () => {
        expect(await result.current.executeContribution()).toEqual({ success: false })
    })

    expect(ctx.setError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
    expect(mockRecordPayment).not.toHaveBeenCalled()
    expect(ctx.setIsSuccess).not.toHaveBeenCalled()
    expect(ctx.setAmount).not.toHaveBeenCalled()
    // The spinner still has to stop: the user is back on the same screen.
    expect(ctx.setIsLoading).toHaveBeenLastCalledWith(false)
})

test('creates an own-request charge for payment from an external wallet', async () => {
    ctx.recipient = { address: wallet, userId: 'payer-user' }
    const { result } = renderHookWithIntl(() => useContributePotFlow())
    await act(async () => {
        expect(await result.current.executeContribution(true)).toEqual({ success: true })
    })
    expect(mockCreateCharge).toHaveBeenCalledTimes(1)
    expect(mockSendMoney).not.toHaveBeenCalled()
    expect(mockRecordPayment).not.toHaveBeenCalled()
})

// ui#3747: a request closed after the page loaded. The API refuses the charge
// (409 REQUEST_CLOSED) before any money moves; the payer sees the closed copy.
test('a request closed after load shows the closed message and sends nothing', async () => {
    mockCreateCharge.mockRejectedValue(
        Object.assign(new Error('This request is closed'), { status: 409, code: 'REQUEST_CLOSED' })
    )
    const { result } = renderHookWithIntl(() => useContributePotFlow())

    await act(async () => {
        expect(await result.current.executeContribution()).toEqual({ success: false })
    })

    expect(ctx.setError).toHaveBeenCalledWith({ showError: true, errorMessage: 'This request is closed' })
    expect(mockSendMoney).not.toHaveBeenCalled()
    expect(mockRecordPayment).not.toHaveBeenCalled()
})
