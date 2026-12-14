import { fireEvent, render, screen } from '@testing-library/react'
import { renderHook } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { useAuth, useOptionalAuth } from '@/context/authContext'
import { KycDepositGateScreen } from '../components/KycDepositGateScreen'
import { formatGateUsd, gateUsdLeft } from '../kycDepositGate'
import { identityStartRefusalPath } from '../paperworkVerificationEntry'
import { useKycDepositGate } from '../useKycDepositGate'

const mockPush = jest.fn()
const mockFetchUser = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: jest.fn(), useOptionalAuth: jest.fn() }))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title }: { title: string }) => <div>{title}</div>,
}))
jest.mock('../useInsetColor', () => ({ useInsetColor: jest.fn() }))

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>
const authWith = (user: unknown) => {
    const auth = { user, fetchUser: mockFetchUser } as unknown as ReturnType<typeof useAuth>
    mockUseAuth.mockReturnValue(auth)
    ;(useOptionalAuth as jest.MockedFunction<typeof useOptionalAuth>).mockReturnValue(auth)
}

const renderScreen = (depositedUsd: number, onBack = jest.fn()) =>
    render(
        <IntlWrapper>
            <KycDepositGateScreen gate={{ required: true, requiredUsd: 10, depositedUsd }} onBack={onBack} />
        </IntlWrapper>
    )

beforeEach(() => {
    jest.clearAllMocks()
    authWith(null)
    mockFetchUser.mockResolvedValue(null)
})

describe('KycDepositGateScreen', () => {
    it('asks for the full amount before any deposit, and opens crypto Add money', () => {
        renderScreen(0)
        expect(screen.getByRole('heading', { name: 'Add $10 to verify' })).toBeInTheDocument()
        expect(screen.getByText('$0 of $10 added')).toBeInTheDocument()
        expect(screen.getByText('$10 to go')).toBeInTheDocument()
        expect(screen.getByText('This is not a fee. Nothing is charged.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Add money' }))
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
        // the amounts are read again on open
        expect(mockFetchUser).toHaveBeenCalled()
    })

    it('asks for what is left once part is in', () => {
        renderScreen(4)
        expect(screen.getByRole('heading', { name: 'Add $6 more to verify' })).toBeInTheDocument()
        expect(screen.getByText('You added $4. Add $6 more to start it.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Add $6 more' })).toBeInTheDocument()
    })

    it('Not now leaves', () => {
        const onBack = jest.fn()
        renderScreen(0, onBack)
        fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
        expect(onBack).toHaveBeenCalled()
    })
})

describe('useKycDepositGate', () => {
    it('is the gate while /users/me reports it required', () => {
        authWith({ kycDepositGate: { required: true, requiredUsd: 10, depositedUsd: 2 } })
        expect(renderHook(() => useKycDepositGate()).result.current).toEqual({
            required: true,
            requiredUsd: 10,
            depositedUsd: 2,
        })
    })

    it('is null when not required, and on an API without the field', () => {
        authWith({ kycDepositGate: { required: false, requiredUsd: 10, depositedUsd: 12 } })
        expect(renderHook(() => useKycDepositGate()).result.current).toBeNull()
        authWith({})
        expect(renderHook(() => useKycDepositGate()).result.current).toBeNull()
    })
})

describe('the API refusal and the amounts', () => {
    it('DEPOSIT_REQUIRED sends the user to the deposit screen', () => {
        expect(identityStartRefusalPath('DEPOSIT_REQUIRED')).toBe('/verify?reason=deposit_required')
    })

    it('formats whole dollars without cents and never asks for less than zero', () => {
        expect(formatGateUsd(10)).toBe('$10')
        expect(formatGateUsd(2.5)).toBe('$2.50')
        expect(gateUsdLeft({ required: true, requiredUsd: 10, depositedUsd: 7.45 })).toBe(2.55)
        expect(gateUsdLeft({ required: false, requiredUsd: 10, depositedUsd: 25 })).toBe(0)
    })
})
