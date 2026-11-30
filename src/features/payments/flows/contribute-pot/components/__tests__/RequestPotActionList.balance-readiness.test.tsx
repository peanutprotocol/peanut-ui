/**
 * The pot's action list reads the flow's balance answer, never its own (TASK-25467: the two used to
 * disagree). The flow's own readiness against the live balance is in
 * useContributePotFlow.balance-readiness.test.ts; here: what the list does with each answer.
 *
 * - pending: no actionable Send, a cached total on screen is not a live balance
 * - short: "Add $X" opens the add-money drawer on this pot, and so do Bank, Mercado Pago and Pix
 * - a bank transfer on its way: the note, Send waiting off, "Add money another way"
 * - enough: Send pays through the callback, a method offers the Peanut balance first
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: jest.fn(), prefetch: jest.fn() }),
}))
jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: ({ visible, title }: { visible: boolean; title: string }) =>
        visible ? <div data-testid="action-modal">{title}</div> : null,
}))
jest.mock('@/hooks/useGuestStoreHandoff', () => ({
    useGuestStoreHandoff: () => ({ interceptGuestCta: () => false, storeHandoffModal: null }),
}))
const signedIn = { user: { user: { userId: 'payer' } }, isFetchingUser: false }
let mockAuth: { user: unknown; isFetchingUser: boolean }
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ canDo: () => true }) }))
jest.mock('@/hooks/useDetermineBankRequestType', () => ({
    BankRequestType: { GuestKycNeeded: 'guest-kyc-needed', PayerKycNeeded: 'payer-kyc-needed' },
    useDetermineBankRequestType: () => ({ requestType: 'user-bank-request' }),
}))
const method = (id: string, title: string) => ({ id, title, description: '', icons: [], soon: false })
jest.mock('@/hooks/useGeoFilteredPaymentOptions', () => ({
    useGeoFilteredPaymentOptions: () => ({
        filteredMethods: [
            method('bank', 'Bank'),
            method('mercadopago', 'Mercado Pago'),
            method('pix', 'Pix'),
            method('exchange-or-wallet', 'Crypto'),
        ],
        isLoading: false,
    }),
}))
jest.mock('@/features/payments/shared/hooks/usePaymentMethodLabels', () => ({
    usePaymentMethodLabels: () => (m: { title: string; description: string }) => m,
}))
jest.mock('@/components/Request/Pay/useRequestPayAmounts', () => ({
    useRequestPayAmounts: () => ({ payAmounts: undefined, isLoading: false }),
}))

import { RequestPotActionList } from '../RequestPotActionList'

const onPayWithPeanut = jest.fn()
const onPayWithExternalWallet = jest.fn()
const openAddMoney = jest.fn()

const PENDING = { hasSufficientBalance: false, isInsufficientBalance: false, isBalancePending: true }
const SHORT = { hasSufficientBalance: false, isInsufficientBalance: true, isBalancePending: false }
const ENOUGH = { hasSufficientBalance: true, isInsufficientBalance: false, isBalancePending: false }

const renderList = (balance: typeof SHORT, bankSent?: { usd: number | null }) =>
    render(
        <IntlWrapper>
            <RequestPotActionList
                isAmountEntered
                usdAmount="10"
                remainingUsd={10}
                balance={balance}
                addMoney={{ gapUsd: 6.8, openAddMoney, bankSent }}
                onPayWithPeanut={onPayWithPeanut}
                onPayWithExternalWallet={onPayWithExternalWallet}
            />
        </IntlWrapper>
    )

const sendButton = () => screen.getByRole('button', { name: /^(send with|add funds to|join)/i })

beforeEach(() => {
    jest.clearAllMocks()
    mockAuth = signedIn
})

it('offers no actionable Send while the live balance is pending', () => {
    renderList(PENDING)
    expect(sendButton()).toBeDisabled()
    fireEvent.click(sendButton())
    expect(onPayWithPeanut).not.toHaveBeenCalled()
    expect(screen.queryByTestId('pot-add-money')).not.toBeInTheDocument()
})

it('a short balance offers "Add $X" for the gap, which opens the drawer here instead of /add-money', () => {
    renderList(SHORT)
    expect(screen.queryByRole('button', { name: /^send with/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add $6.80' }))
    expect(openAddMoney).toHaveBeenCalledTimes(1)
    expect(mockPush).not.toHaveBeenCalled()
    expect(onPayWithPeanut).not.toHaveBeenCalled()
})

it.each(['Bank', 'Mercado Pago', 'Pix'])('a short balance: %s opens the drawer on this pot', (row) => {
    renderList(SHORT)
    fireEvent.click(screen.getByText(row))
    expect(openAddMoney).toHaveBeenCalledTimes(1)
    expect(mockPush).not.toHaveBeenCalled()
    expect(screen.queryByTestId('action-modal')).not.toBeInTheDocument()
})

it('a short balance still pays from an external wallet', () => {
    renderList(SHORT)
    fireEvent.click(screen.getByText('Crypto'))
    expect(onPayWithExternalWallet).toHaveBeenCalledTimes(1)
    expect(openAddMoney).not.toHaveBeenCalled()
})

it('"I\'ve sent the transfer": the note and a waiting Send replace "Add $X"; another way reopens the drawer', () => {
    renderList(SHORT, { usd: 6.8 })
    expect(screen.getByTestId('pot-add-money-bank-sent')).toHaveTextContent('$6.80 transfer')
    expect(screen.queryByTestId('pot-add-money')).not.toBeInTheDocument()
    expect(sendButton()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add money another way' }))
    expect(openAddMoney).toHaveBeenCalledTimes(1)
})

it('enough balance: Send pays through the callback once, nothing else', () => {
    renderList(ENOUGH)
    expect(sendButton()).toBeEnabled()
    fireEvent.click(sendButton())
    expect(onPayWithPeanut).toHaveBeenCalledTimes(1)
    expect(mockPush).not.toHaveBeenCalled()
})

it('enough balance: a method offers the Peanut balance first', () => {
    renderList(ENOUGH)
    fireEvent.click(screen.getByText('Bank'))
    expect(screen.getByTestId('action-modal')).toBeInTheDocument()
    expect(openAddMoney).not.toHaveBeenCalled()
})

it('goes straight to the external flow while the balance is pending, with no Peanut modal', () => {
    renderList(PENDING)
    fireEvent.click(screen.getByText('Crypto'))
    expect(screen.queryByTestId('action-modal')).not.toBeInTheDocument()
    expect(onPayWithExternalWallet).toHaveBeenCalledTimes(1)
})

it('keeps the signed-out Join CTA live: there is no balance to wait on', () => {
    mockAuth = { user: null, isFetchingUser: false }
    renderList({ hasSufficientBalance: false, isInsufficientBalance: false, isBalancePending: false })
    expect(sendButton()).toHaveTextContent(/^join/i)
    expect(sendButton()).toBeEnabled()
    fireEvent.click(sendButton())
    expect(mockPush).toHaveBeenCalledWith('/setup')
})
