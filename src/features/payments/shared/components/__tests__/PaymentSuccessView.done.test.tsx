/**
 * "Back to home" on a success screen replaces the finished flow's entry. A
 * pushed /home kept the request or send under it, so back from home reopened
 * the flow the user had just completed (QA-09, TASK-23054).
 */

import { act, fireEvent, render, screen } from '@testing-library/react'
import PaymentSuccessView from '@/features/payments/shared/components/PaymentSuccessView'
import { __testing } from '@/hooks/useSafeBack'

jest.mock('@/components/TransactionDetails/TransactionDetailsDrawer', () => ({
    TransactionDetailsDrawer: () => null,
}))

jest.mock('@/hooks/useTransactionDetailsDrawer', () => ({
    useTransactionDetailsDrawer: () => ({
        selectedTxId: null,
        isTransactionSelected: () => false,
        openTransactionDetails: jest.fn(),
        closeTransactionDetails: jest.fn(),
    }),
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'viewer-1' }, invitedBy: null } }),
}))

jest.mock('@/hooks/useTokenChainIcons', () => ({
    useTokenChainIcons: () => ({
        tokenIconUrl: undefined,
        chainIconUrl: undefined,
        resolvedChainName: 'Arbitrum',
        resolvedTokenSymbol: 'USDC',
    }),
}))

jest.mock('@/hooks/usePointsConfetti', () => ({ usePointsConfetti: () => undefined }))
jest.mock('@/hooks/useAppReviewNudge', () => ({ useAppReviewNudge: () => undefined }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
jest.mock('@/utils/demo-transactions', () => ({ recordDemoTransaction: jest.fn() }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

jest.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}))
// the charge's history entry has not loaded: the receipt is the one the flow built
jest.mock('@/hooks/useHistoryEntry', () => ({ useHistoryEntry: () => ({ data: undefined }) }))

const mockPush = jest.fn()
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
}))

jest.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}))

// Presentational children pull in icons/haptics/media that jsdom can't render;
// the receipt id is built in the parent, so stub them to focus the test.
jest.mock('@/components/Global/SoundPlayer', () => ({ SoundPlayer: () => <div data-testid="success-sound" /> }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/0_Bruddle/PageStack', () => ({
    PageStack: Object.assign(({ children }: { children: React.ReactNode }) => <div>{children}</div>, {
        Center: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    }),
}))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
        <button type="button" onClick={onClick}>
            {children}
        </button>
    ),
}))
jest.mock('@/components/0_Bruddle/IconBubble', () => ({ IconBubble: () => null }))
jest.mock('@/components/Global/Card', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/AddressLink', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/CreateAccountButton', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Common/PointsCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Provider/ProviderFinePrint', () => ({
    ProviderFinePrint: ({ providerId }: { providerId: string }) => <p>provider:{providerId}</p>,
}))

beforeEach(() => {
    mockPush.mockClear()
    mockReplace.mockClear()
    window.history.replaceState(null, '', '/')
    __testing.reset()
})

// The success screen is the one owner of the success buzz, next to its sound. SuccessHaptic is not
// stubbed: the count is of navigator.vibrate, the web call that notifyHaptic really makes.
describe('PaymentSuccessView success buzz', () => {
    const vibrate = jest.fn()
    beforeEach(() => {
        vibrate.mockClear()
        Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    })

    it.each(['SEND', 'DEPOSIT'] as const)('%s buzzes the success pattern exactly once', (type) => {
        const { rerender } = render(<PaymentSuccessView type={type} amount="5" />)
        // a polled receipt re-renders the screen with new props: still one buzz
        rerender(<PaymentSuccessView type={type} amount="5.00" />)

        expect(vibrate).toHaveBeenCalledTimes(1)
        expect(vibrate).toHaveBeenCalledWith([15, 60, 25])
    })

    it('keeps a pending payment quiet until completion', () => {
        const view = render(<PaymentSuccessView type="SEND" amount="5" receiptStatus="pending" />)
        expect(screen.getByText('status.pending')).toBeInTheDocument()
        expect(screen.queryByTestId('success-sound')).toBeNull()
        expect(vibrate).not.toHaveBeenCalled()
        view.rerender(<PaymentSuccessView type="SEND" amount="5" receiptStatus="completed" />)
        expect(screen.getByTestId('success-sound')).toBeInTheDocument()
        expect(vibrate).toHaveBeenCalledTimes(1)
    })

    it('a withdrawal buzzes the success pattern exactly once', () => {
        render(<PaymentSuccessView type="SEND" amount="5" isWithdrawFlow />)
        expect(vibrate).toHaveBeenCalledTimes(1)
        expect(vibrate).toHaveBeenCalledWith([15, 60, 25])
    })

    it('a newly created request does not buzz: no money moved', () => {
        render(<PaymentSuccessView type="REQUEST" amount="5" />)
        expect(vibrate).not.toHaveBeenCalled()
    })
})

describe('PaymentSuccessView done', () => {
    it('does not play the money sound for a newly created request', () => {
        render(<PaymentSuccessView type="REQUEST" amount="5" />)
        expect(screen.queryByTestId('success-sound')).not.toBeInTheDocument()
    })

    it.each(['SEND', 'DEPOSIT'] as const)('keeps the money sound for %s', (type) => {
        render(<PaymentSuccessView type={type} amount="5" />)
        expect(screen.getByTestId('success-sound')).toBeInTheDocument()
    })

    it.each(['SEND', 'REQUEST', 'DEPOSIT'] as const)(
        '%s: back to home replaces when home is not in history, never pushes',
        (type) => {
            render(<PaymentSuccessView type={type} amount="5" />)
            fireEvent.click(screen.getByText('success.backToHome'))

            expect(mockReplace).toHaveBeenCalledWith('/home')
            expect(mockPush).not.toHaveBeenCalled()
        }
    )

    it('with the flow in history, rewinds past all of it to home', async () => {
        window.history.pushState({}, '', '/home')
        window.history.pushState({}, '', '/send')
        window.history.pushState({}, '', '/send/alice')
        render(<PaymentSuccessView type="SEND" amount="5" />)

        const popped = new Promise<void>((resolve) =>
            window.addEventListener('popstate', () => resolve(), { once: true })
        )
        fireEvent.click(screen.getByText('success.backToHome'))
        await act(() => popped)

        expect(window.location.pathname).toBe('/home')
        expect(mockReplace).not.toHaveBeenCalled()
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('keeps the caller redirect, still as a replace', () => {
        render(<PaymentSuccessView type="SEND" amount="5" redirectTo="/request" />)
        fireEvent.click(screen.getByText('success.backToHome'))

        expect(mockReplace).toHaveBeenCalledWith('/request')
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('names the provider only when the flow passes one', () => {
        const { rerender } = render(<PaymentSuccessView type="SEND" amount="5" />)
        expect(screen.queryByText(/^provider:/)).not.toBeInTheDocument()
        rerender(<PaymentSuccessView isWithdrawFlow amount="5" providerId="bridge-eea" />)
        expect(screen.getByText('provider:bridge-eea')).toBeInTheDocument()
    })
})
