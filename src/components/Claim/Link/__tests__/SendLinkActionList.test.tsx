/**
 * SendLinkActionList — who sees the alternate claim rails, and how the bank
 * option behaves once they do.
 *
 * The rails exist for a recipient with no Peanut account; a device we can
 * identify as a Peanut user's (live session or an earlier registration) gets
 * the Peanut option alone.
 *
 * On the rails themselves, a guest whose sender can receive a bank off-ramp
 * (GuestBankClaim) claims straight to a bank (TASK-22936): the bank method is
 * live and enters the bank flow, the same as UserBankClaim.
 */
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

// ---------- module-level mocks (before importing the component) ----------

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
}))

jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: any) => {
        const { priority, fill, ...rest } = props
        return <img {...rest} />
    },
}))

jest.mock('use-haptic', () => ({
    useHaptic: () => ({ triggerHaptic: jest.fn() }),
}))

// Heavy leaf modals / CTAs that are not under test
jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: () => null,
}))
const mockInviteModal = jest.fn()
jest.mock('../../../Global/ConfirmInviteModal', () => ({
    __esModule: true,
    default: (props: { isOpen: boolean; username: string }) => {
        mockInviteModal(props)
        return props.isOpen ? <div data-testid="invite-modal">{props.username}</div> : null
    },
}))
jest.mock('../../../Global/SupportCTA', () => ({
    __esModule: true,
    default: () => null,
}))

// Bank claim type — the value under test. `BankClaimType` mirrors the real enum.
let mockClaimType = 'user-bank-claim'
jest.mock('@/hooks/useDetermineBankClaimType', () => ({
    BankClaimType: {
        GuestBankClaim: 'guest-bank-claim',
        UserBankClaim: 'user-bank-claim',
        ReceiverKycNeeded: 'receiver-kyc-needed',
        GuestKycNeeded: 'guest-kyc-needed',
    },
    useDetermineBankClaimType: () => ({ claimType: mockClaimType, setClaimType: jest.fn() }),
}))

const mockSetFlowStep = jest.fn()
jest.mock('@/context/ClaimBankFlowContext', () => ({
    ClaimBankFlowStep: {
        SavedAccountsList: 'saved-accounts-list',
        BankCountryList: 'bank-country-list',
        BankDetailsForm: 'bank-details-form',
        BankConfirmClaim: 'bank-confirm-claim',
    },
    useClaimBankFlow: () => ({
        setClaimToExternalWallet: jest.fn(),
        setFlowStep: mockSetFlowStep,
        setShowVerificationModal: jest.fn(),
        setHideTokenSelector: jest.fn(),
    }),
}))

jest.mock('@/hooks/useSavedAccounts', () => ({
    __esModule: true,
    default: () => ({ status: 'ready', accounts: [] }),
}))

jest.mock('../../useClaimLink', () => ({
    __esModule: true,
    default: () => ({ addParamStep: jest.fn() }),
}))

jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ canDo: () => false }),
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'me', hasAppAccess: true } } }),
}))

jest.mock('@/context/tokenSelector.context', () => ({
    tokenSelectorContext: React.createContext({
        setSelectedTokenAddress: jest.fn(),
        setSelectedChainID: jest.fn(),
        devconnectChainId: '',
        devconnectRecipientAddress: '',
        devconnectTokenAddress: '',
    }),
}))

// Return a fixed method set so the test is independent of geolocation.
const bankMethod = {
    id: 'bank',
    title: 'Bank transfer',
    description: 'EUR, USD, MXN, ARS and more',
    icons: [],
    soon: false,
}
const walletMethod = {
    id: 'exchange-or-wallet',
    title: 'Crypto',
    description: 'Binance, MetaMask and more',
    icons: [],
    soon: false,
}
jest.mock('@/hooks/useGeoFilteredPaymentOptions', () => ({
    useGeoFilteredPaymentOptions: () => ({ filteredMethods: [bankMethod, walletMethod], isLoading: false }),
}))

// Device recognition — null while the storage reads are in flight.
let mockKnownDevice: boolean | null = false
jest.mock('@/hooks/useKnownPeanutDevice', () => ({
    useKnownPeanutDevice: () => mockKnownDevice,
}))

// ---------- import component under test AFTER mocks ----------
import SendLinkActionList from '../SendLinkActionList'

const claimLinkData = {
    amount: BigInt(10000000), // 10 USDC — above the $5 bank minimum
    tokenDecimals: 6,
    sender: { userId: 'sender-123', username: 'alice' },
} as any

function renderList({
    isLoggedIn = false,
    isInviteLink = false,
    data = claimLinkData,
}: { isLoggedIn?: boolean; isInviteLink?: boolean; data?: typeof claimLinkData } = {}) {
    return render(
        <IntlWrapper>
            <SendLinkActionList claimLinkData={data} isLoggedIn={isLoggedIn} isInviteLink={isInviteLink} />
        </IntlWrapper>
    )
}

beforeEach(() => {
    jest.clearAllMocks()
    mockClaimType = 'user-bank-claim'
    mockKnownDevice = false
})

describe('SendLinkActionList — who gets the alternate rails', () => {
    test('an unrecognised recipient keeps every rail, so a bank claim needs no account', () => {
        renderList()

        expect(screen.getByRole('button', { name: /create peanut account/i })).toBeInTheDocument()
        expect(screen.getByText('Bank transfer')).toBeInTheDocument()
        expect(screen.getByText('Crypto')).toBeInTheDocument()
    })

    test('a logged-in recipient gets Peanut only', () => {
        renderList({ isLoggedIn: true })

        expect(screen.queryByText('Bank transfer')).not.toBeInTheDocument()
        expect(screen.queryByText('Crypto')).not.toBeInTheDocument()
    })

    test('a logged-out device holding credentials gets Peanut only', () => {
        mockKnownDevice = true
        renderList()

        expect(screen.queryByText('Bank transfer')).not.toBeInTheDocument()
    })

    test('nothing is offered before recognition resolves, so no rail is shown then withdrawn', () => {
        mockKnownDevice = null
        renderList()

        expect(screen.queryByText('Bank transfer')).not.toBeInTheDocument()
    })
})

describe('SendLinkActionList — claim to a bank', () => {
    test('GuestBankClaim: the bank option is live and enters the bank flow', () => {
        mockClaimType = 'guest-bank-claim'
        renderList()

        expect(screen.queryByText('Soon!')).not.toBeInTheDocument()

        fireEvent.click(screen.getByText('Bank transfer'))
        expect(mockSetFlowStep).toHaveBeenCalledWith('bank-country-list')
    })

    test('UserBankClaim: the non-guest off-ramp stays interactive (no "Soon!")', () => {
        mockClaimType = 'user-bank-claim'
        renderList()

        expect(screen.queryByText('Soon!')).not.toBeInTheDocument()

        // clicking the enabled bank card enters the bank flow
        fireEvent.click(screen.getByText('Bank transfer'))
        expect(mockSetFlowStep).toHaveBeenCalledWith('bank-country-list')
    })
})

describe('SendLinkActionList — the invite prompt', () => {
    test('a guest choosing a rail on an invite link is asked first, naming the sender', () => {
        mockClaimType = 'guest-bank-claim'
        renderList({ isInviteLink: true })

        fireEvent.click(screen.getByText('Bank transfer'))
        expect(screen.getByTestId('invite-modal')).toHaveTextContent('alice')
        expect(mockSetFlowStep).not.toHaveBeenCalled()
    })

    test('a sender without a username earns nothing from a sign-up, so the rail opens directly', () => {
        mockClaimType = 'guest-bank-claim'
        renderList({ isInviteLink: true, data: { ...claimLinkData, sender: { userId: 'sender-123', username: null } } })

        fireEvent.click(screen.getByText('Bank transfer'))
        expect(screen.queryByTestId('invite-modal')).not.toBeInTheDocument()
        expect(mockSetFlowStep).toHaveBeenCalledWith('bank-country-list')
    })
})
