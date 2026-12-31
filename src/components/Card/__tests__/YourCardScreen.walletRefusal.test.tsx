import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import YourCardScreen from '@/components/Card/YourCardScreen'
import { renderWithIntl } from '@/test-utils/intl'
import type { RainCardOverview, RainCardSummary, RainCardWalletRefusal } from '@/services/rain'

const mockPush = jest.fn()
const mockAdd = jest.fn()
const mockSupport = jest.fn()
let mockPlatform = 'ios'
let mockNative = false
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/hooks/useWalletPlatform', () => ({ useWalletPlatform: () => mockPlatform }))
let mockAlreadyInWallet = false
jest.mock('@/hooks/usePushProvisioning', () => ({
    usePushProvisioning: () => ({
        nativeAvailable: mockNative,
        pushDisabled: false,
        alreadyInWallet: mockAlreadyInWallet,
        isChecking: false,
        isAdding: false,
        addToWallet: mockAdd,
    }),
}))
jest.mock('@/hooks/useCardReveal', () => ({
    useCardReveal: () => ({ revealed: null, isLoading: false, toggle: jest.fn() }),
}))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ success: jest.fn(), error: jest.fn() }) }))
jest.mock('@/components/Card/CardFace', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Card/LockCardModal', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Card/CancelCardModal', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/context/ModalsContext', () => {
    const modals = {
        setIsSupportModalOpen: jest.fn(),
        openSupportWithMessage: (message: string) => mockSupport(message),
    }
    return { useModalsContext: () => modals, useModalsContextOptional: () => modals }
})
jest.mock('@/hooks/wallet/useCardCollateralReturn', () => ({
    useCardCollateralReturn: () => ({ returnCollateral: jest.fn(), isReturning: false, lastError: null }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-1' } } }) }))
jest.mock('@/hooks/useCardFundingAccess', () => ({ useCardFundingAccess: () => ({ access: undefined }) }))
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: undefined }) }))

const show = (walletRefusal?: RainCardWalletRefusal, status = 'ACTIVE') =>
    renderWithIntl(
        <YourCardScreen
            overview={{ balance: {} } as RainCardOverview}
            card={
                {
                    id: 'card-1',
                    last4: '0420',
                    status,
                    expiryMonth: 12,
                    expiryYear: 2030,
                    walletRefusal,
                } as RainCardSummary
            }
        />
    )
const appleRow = () => screen.queryByRole('button', { name: 'Add to Apple Wallet' })
const googleRow = () => screen.queryByRole('button', { name: 'Add to Google Wallet' })
const waiting: RainCardWalletRefusal = { wallet: 'apple', state: 'waiting', retryAt: '2027-01-06T10:00:00.000Z' }

beforeEach(() => {
    jest.clearAllMocks()
    mockPlatform = 'ios'
    mockNative = false
    mockAlreadyInWallet = false
})

it('while waiting, a note with the day takes the place of the row and asks for nothing', () => {
    show(waiting)
    expect(screen.getByText("Apple couldn't add your card yet")).toBeInTheDocument()
    expect(
        screen.getByText("We'll remind you to try again on January 6. Until then, you can pay online.")
    ).toBeInTheDocument()
    expect(screen.getByTestId('wallet-refusal').querySelector('button')).toBeNull()
    expect(appleRow()).toBeNull()
})

it('a wait without its day shows the usual row, never a sentence with a gap', () => {
    show({ wallet: 'apple', state: 'waiting' })
    expect(screen.queryByTestId('wallet-refusal')).toBeNull()
    expect(appleRow()).toBeInTheDocument()
})

it('where Apple Pay is closed, a note takes the place of the row', () => {
    show({ wallet: 'apple', state: 'country' })
    expect(screen.getByText("Apple Pay isn't in your country yet")).toBeInTheDocument()
    expect(screen.getByText('You can still pay online with your card.')).toBeInTheDocument()
    expect(screen.getByTestId('wallet-refusal').querySelector('button')).toBeNull()
    expect(appleRow()).toBeNull()
})

it('refused again after the day: support, with the row still under it', () => {
    show({ wallet: 'apple', state: 'support' })
    expect(screen.getByText("Apple couldn't add your card")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
    expect(mockSupport).toHaveBeenCalledWith("Apple couldn't add my card to Apple Wallet.")
    fireEvent.click(appleRow()!)
    expect(mockPush).toHaveBeenCalledWith('/card/add-to-wallet')
})

it.each<[string, RainCardWalletRefusal, string]>([
    ['ios', { wallet: 'apple', state: 'wrong_code' }, "The security code didn't match. Check it and try again."],
    ['android', { wallet: 'google', state: 'wrong_code' }, "The security code didn't match. Check it and try again."],
    ['android', { wallet: 'google', state: 'retry_now' }, "Google couldn't add it yet. You can try again now."],
])('%s %o: one row, with one line under it', (platform, refusal, line) => {
    mockPlatform = platform
    show(refusal)
    const row = platform === 'ios' ? appleRow() : googleRow()
    expect(screen.getAllByRole('button', { name: /Add to (Apple|Google) Wallet/ })).toEqual([row])
    expect(row!.compareDocumentPosition(screen.getByText(line)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('the native Apple row starts the add from the support note, unaltered', () => {
    mockNative = true
    mockAdd.mockResolvedValue({ canceled: true })
    show({ wallet: 'apple', state: 'support' })
    const row = screen.getByRole('button', { name: 'Add to Apple Wallet' })
    expect(row.querySelector('img')?.getAttribute('src')).toContain('apple-pay-mark.svg')
    fireEvent.click(row)
    expect(mockAdd).toHaveBeenCalledTimes(1)
})

it.each<[string, () => void]>([
    ['the day has come: the API sends no refusal', () => show()],
    ['a frozen card cannot pay online either', () => show(waiting, 'LOCKED')],
])('the usual row: %s', (_name, render) => {
    render()
    expect(screen.queryByTestId('wallet-refusal')).toBeNull()
    expect(appleRow()).toBeInTheDocument()
})

it('a state this app does not know shows the usual row', () => {
    show({ wallet: 'apple', state: 'added_later' } as unknown as RainCardWalletRefusal)
    expect(screen.queryByTestId('wallet-refusal')).toBeNull()
    expect(appleRow()).toBeInTheDocument()
})

it("a refusal by the other phone's wallet leaves this phone's row alone", () => {
    mockPlatform = 'android'
    show(waiting)
    expect(screen.queryByTestId('wallet-refusal')).toBeNull()
    expect(googleRow()).toBeInTheDocument()
})

it('says nothing once the phone reports the card in its wallet', () => {
    mockAlreadyInWallet = true
    show(waiting)
    expect(screen.queryByTestId('wallet-refusal')).toBeNull()
    expect(appleRow()).toBeNull()
})
