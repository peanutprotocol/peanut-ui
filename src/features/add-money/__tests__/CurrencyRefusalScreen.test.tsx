/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { CurrencyRefusalScreen } from '../CurrencyRefusalScreen'

const mockOpenSupport = jest.fn()
let mockAuth: {
    user: {
        user?: { userId?: string }
        residence?: { verified?: { country?: string }; declared?: { country?: string } }
        capabilities?: {
            features?: unknown
            routes?: unknown[]
        }
    } | null
    isFetchingUser: boolean
} | null = null

jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => mockAuth,
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({ setIsSupportModalOpen: mockOpenSupport }),
}))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))

const userWithPix = {
    user: { userId: 'u-br' },
    residence: { verified: { country: 'BR' } },
    capabilities: {
        features: {
            qr: { state: 'on' },
            card: { state: 'ready' },
            bank: { state: 'refused', accounts: { USD: { state: 'refused' } } },
            local: { state: 'on', accounts: { BRL: { state: 'on' } } },
        },
        routes: [
            {
                operation: 'deposit',
                method: 'PIX_BR',
                provider: 'avenia',
                state: 'ready',
                candidates: [],
            },
        ],
    },
}

describe('CurrencyRefusalScreen — working route scoping', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockAuth = { user: userWithPix, isFetchingUser: false }
    })

    it('keeps the old Contact support primary on withdraw refusals and never shows Add money with Pix', () => {
        renderWithIntl(
            <CurrencyRefusalScreen
                currency="USD"
                reason="bridge_terminal_rejection"
                operation="withdraw"
                onBack={jest.fn()}
            />
        )
        expect(screen.queryByTestId('currency-refusal-working-route')).toBeNull()
        expect(screen.queryByText(/Add money with/i)).toBeNull()
        const support = screen.getByRole('button', { name: messages.common.contactSupport })
        expect(support).toBeInTheDocument()
        fireEvent.click(support)
        expect(mockOpenSupport).toHaveBeenCalledWith(true)
    })

    it('keeps the old primary when operation is omitted', () => {
        renderWithIntl(<CurrencyRefusalScreen currency="USD" reason="bridge_terminal_rejection" onBack={jest.fn()} />)
        expect(screen.queryByTestId('currency-refusal-working-route')).toBeNull()
        expect(screen.getByRole('button', { name: messages.common.contactSupport })).toBeInTheDocument()
    })

    it('leads with the working add-money route on deposit refusals and keeps Contact support secondary', () => {
        renderWithIntl(
            <CurrencyRefusalScreen
                currency="USD"
                reason="bridge_terminal_rejection"
                operation="deposit"
                onBack={jest.fn()}
            />
        )
        const primary = screen.getByTestId('currency-refusal-working-route')
        expect(primary).toHaveTextContent('Add money with Pix')
        expect(primary).toHaveAttribute('href', '/add-money/pix')
        const support = screen.getByRole('button', { name: messages.common.contactSupport })
        fireEvent.click(support)
        expect(mockOpenSupport).toHaveBeenCalledWith(true)
    })

    it('does not flash a crypto fallback label while the user profile is still loading', () => {
        mockAuth = { user: null, isFetchingUser: true }
        renderWithIntl(
            <CurrencyRefusalScreen
                currency="USD"
                reason="bridge_terminal_rejection"
                operation="deposit"
                onBack={jest.fn()}
            />
        )
        expect(screen.queryByTestId('currency-refusal-working-route')).toBeNull()
        expect(screen.queryByText(/Add money with/i)).toBeNull()
        expect(screen.getByRole('button', { name: messages.common.contactSupport })).toBeInTheDocument()
    })
})

describe('CurrencyRefusalScreen — the Bridge waitlist (TASK-25921)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockAuth = { user: userWithPix, isFetchingUser: false }
    })

    it('on withdraw says where the user stands, with Got it and no support', () => {
        const onBack = jest.fn()
        renderWithIntl(<CurrencyRefusalScreen reason="bank_waitlist" operation="withdraw" onBack={onBack} />)
        expect(screen.getByText(messages.depositAccounts.gate.waitlistTitle)).toBeInTheDocument()
        expect(screen.getByText(messages.identity.reasons.bank_waitlist)).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.gate.blockedTitleAll)).toBeNull()
        expect(screen.queryByRole('button', { name: messages.common.contactSupport })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: messages.common.gotIt }))
        expect(onBack).toHaveBeenCalled()
        expect(mockOpenSupport).not.toHaveBeenCalled()
    })

    it('on deposit leads with the working route and drops the support link', () => {
        renderWithIntl(
            <CurrencyRefusalScreen currency="USD" reason="bank_waitlist" operation="deposit" onBack={jest.fn()} />
        )
        expect(screen.getByText(messages.depositAccounts.gate.waitlistTitle)).toBeInTheDocument()
        expect(screen.getByTestId('currency-refusal-working-route')).toHaveTextContent('Add money with Pix')
        expect(screen.queryByRole('button', { name: messages.common.contactSupport })).toBeNull()
    })
})
