/**
 * QrPaySuccessView — the follow-up CTAs after a QR payment. A double tap on
 * "Split this bill" must navigate once, not push /request twice.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'

const mockPush = jest.fn()
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
import posthog from 'posthog-js'
const mockCapture = posthog.capture as jest.Mock
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/qr-pay',
}))
jest.mock('@/hooks/useSafeBack', () => ({ useReturnTo: () => jest.fn() }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'u1', username: 'tester' } } }),
}))
jest.mock('@/hooks/useCardMarkupRate', () => ({ useCardMarkupRate: () => ({ data: undefined }) }))
const mockOpenTransactionDetails = jest.fn()
jest.mock('@/hooks/useTransactionDetailsDrawer', () => ({
    useTransactionDetailsDrawer: () => ({
        openTransactionDetails: mockOpenTransactionDetails,
        isTransactionSelected: () => false,
        closeTransactionDetails: jest.fn(),
    }),
}))
jest.mock('@/components/TransactionDetails/TransactionDetailsDrawer', () => ({ TransactionDetailsDrawer: () => null }))
jest.mock('@/components/Global/SoundPlayer', () => ({ SoundPlayer: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/InviteFriendsModal', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Common/PointsCard', () => ({ __esModule: true, default: () => null }))
jest.mock('../usePerkHoldToClaim', () => ({
    usePerkHoldToClaim: () => ({
        rewardOffered: false,
        perkClaimed: false,
        holdProgress: 0,
        isShaking: false,
        shakeIntensity: 0,
        startHold: jest.fn(),
        cancelHold: jest.fn(),
    }),
}))
const receipt = { id: 'qp1' }
jest.mock('../useQrReceipt', () => ({ useQrReceipt: () => receipt }))
let mockPixKeyOwner: { name: string } | null = null
let mockPixKeyLabel: string | null = null
let mockPaidTo = 'Shop'
jest.mock('../QrPayFlowContext', () => ({
    useQrPayFlow: () => ({
        qrPayment: {
            id: 'qp1',
            status: 'COMPLETED',
            details: { merchant: { name: 'Shop' }, paymentAssetAmount: '1000' },
        },
        setQrPayment: jest.fn(),
        paymentLock: null,
        currency: { code: 'ARS', symbol: 'ARS', price: 1000 },
        usdAmount: '1',
        pointsData: null,
        pointsDivRef: { current: null },
        pixKeyOwner: mockPixKeyOwner,
        pixKeyLabel: mockPixKeyLabel,
        paidTo: mockPaidTo,
        paidLocalAmount: '1000',
    }),
}))

// the real function, watched: both entry points must hand it the payment and add no rule of their own
jest.mock('@/components/TransactionDetails/startBillSplit', () => {
    const actual = jest.requireActual('@/components/TransactionDetails/startBillSplit')
    return { startBillSplit: jest.fn(actual.startBillSplit) }
})

import { startBillSplit } from '@/components/TransactionDetails/startBillSplit'
import { peekSplitPayee } from '@/components/TransactionDetails/splitBillPayee'
import { QrPaySuccessView } from '../views/QrPaySuccessView'

beforeEach(() => {
    jest.clearAllMocks()
    mockPixKeyOwner = null
    mockPixKeyLabel = null
    mockPaidTo = 'Shop'
})

test('a double tap on Split this bill navigates once', () => {
    renderWithIntl(<QrPaySuccessView />)
    const split = screen.getByRole('button', { name: /split this bill/i })
    fireEvent.click(split)
    fireEvent.click(split)
    expect(mockPush).toHaveBeenCalledTimes(1)
    expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/request\?bill=1&payee=\w+$/))
})

// a QR payee can be a person, and nothing the screen knows says otherwise
test.each([
    ['a Pix key with its owner', { name: 'Jane Doe' }, 'jane@example.com', 'Jane Doe'],
    ['a Pix key without an owner', null, 'jane@example.com', 'Jane Doe'],
    ['a scanned code', null, null, 'Corner Cafe'],
])('Split this bill after paying %s leaves the payee out of the link', (_, owner, key, paidTo) => {
    mockPixKeyOwner = owner
    mockPixKeyLabel = key
    mockPaidTo = paidTo
    renderWithIntl(<QrPaySuccessView />)
    fireEvent.click(screen.getByRole('button', { name: /split this bill/i }))
    expect(startBillSplit).toHaveBeenCalledWith('u1', { kind: 'QR_PAY', amount: '1', payeeName: paidTo })
    const url: string = mockPush.mock.lastCall[0]
    expect(url).toMatch(/^\/request\?bill=1&payee=\w+$/)
    expect(peekSplitPayee('u1', new URLSearchParams(url.split('?')[1]).get('payee'))).toBe(paidTo)
    // the name reaches no analytics event either
    expect(JSON.stringify(mockCapture.mock.calls)).not.toContain(paidTo)
})

test('Split this bill records one receipt action tap from the success screen (TASK-24141)', () => {
    renderWithIntl(<QrPaySuccessView />)
    const split = screen.getByRole('button', { name: /split this bill/i })
    fireEvent.click(split)
    fireEvent.click(split)
    expect(mockCapture).toHaveBeenCalledTimes(1)
    expect(mockCapture).toHaveBeenCalledWith('receipt_action_tapped', {
        action: 'split',
        placement: 'qr_success',
        kind: 'QR_PAY',
    })
})

test('See receipt opens the receipt built for this payment', () => {
    renderWithIntl(<QrPaySuccessView />)
    const seeReceipt = screen.getByRole('button', { name: /see receipt/i })
    expect(seeReceipt).toBeEnabled()
    fireEvent.click(seeReceipt)
    expect(mockOpenTransactionDetails).toHaveBeenCalledWith(receipt)
})

// the success screen owns the success buzz for both QR rails, next to its sound
test('the success screen buzzes the success pattern exactly once', () => {
    const vibrate = jest.fn()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    const { rerender } = renderWithIntl(<QrPaySuccessView />)
    rerender(<QrPaySuccessView />)
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledWith([15, 60, 25])
})
