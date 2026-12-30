/**
 * A link out of a verification drawer. The drawer lives in the URL, so closing it is a URL write. A write
 * that lands after `router.push` has started makes Next drop the navigation (TASK-24960): the tap then
 * closed the drawer and went nowhere. The push waits for the write.
 */
import { act, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { AccountsDrawerModel } from '../accountsDrawerModel'
import { VerificationDrawerHost } from '../components/VerificationDrawerHost'

let resolveClose: () => void
const mockClose = jest.fn(() => new Promise<void>((resolve) => (resolveClose = resolve)))
const mockPush = jest.fn()
const mockOpenSupport = jest.fn()
let mockDrawer: string | null = 'crypto'
let mockSubject = 'bank'
const mockBankSetupMount = jest.fn()
let mockCapabilities: Record<string, unknown> = {}
let mockIdCheck: 'start' | 'resume' | 'wait' | null = null
const mockOpenIdCheck = jest.fn()
const mockOpenIdCheckForQr = jest.fn()
let mockVerified = true

// the cap-nudge flow reads the limits and the user; it plays no part here
jest.mock('@/features/limits/useCapNudge', () => ({
    useCapNudge: () => ({
        nudge: undefined,
        showsCta: false,
        isStarting: false,
        error: null,
        start: jest.fn(),
        sdk: null,
    }),
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({ useMultiPhaseKycFlow: () => ({}) }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('../useIdCheckGate', () => ({
    useIdCheckGate: () => ({
        gate: mockIdCheck,
        open: mockOpenIdCheck,
        openForQr: mockOpenIdCheckForQr,
        modals: null,
    }),
}))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
// the Accounts drawer mounts "Providers and limits", which reads the limits
jest.mock('@/hooks/useLimits', () => ({ useLimits: () => ({ limits: null }) }))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ capabilities: mockCapabilities, nextActions: [] }),
}))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isTerminalFailure: false, identity: {} }),
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: mockVerified }) }))
jest.mock('@/features/deposit-accounts/useResidenceIso2s', () => ({ useResidenceIso2s: () => ['AR'] }))
jest.mock('@/features/deposit-accounts/useDepositGateRemediation', () => ({
    useDepositGateRemediation: () => ({ resolveGate: jest.fn(), verifyCorridor: jest.fn(), modals: null }),
}))
let mockDeposit = { isLoading: false, accounts: {}, gates: {} }
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({ useDepositAccounts: () => mockDeposit }))
let mockAccountsModel: AccountsDrawerModel | null = null
jest.mock('../useAccountsDrawerModel', () => ({
    useAccountsDrawerModel: () => ({ model: mockAccountsModel, deposit: mockDeposit }),
}))
jest.mock('../verificationDrawerParams', () => ({
    ...jest.requireActual('../verificationDrawerParams'),
    useVerificationDrawer: () => ({ drawer: mockDrawer, subject: mockSubject, open: jest.fn(), close: mockClose }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }) }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
// the closed-row drawer reads half the app and plays no part here
jest.mock('@/features/deposit-accounts/components/ClosedRowDrawer', () => ({ ClosedRowDrawer: () => null }))
jest.mock('@/features/paperwork-verification/components/BankSetupLauncher', () => {
    const React = require('react')
    return {
        BankSetupLauncher: ({ openPage }: { openPage: () => void }) => {
            React.useEffect(() => {
                mockBankSetupMount()
            }, [])
            return <button data-testid="bank-setup-launcher" onClick={openPage} />
        },
    }
})

beforeEach(() => {
    jest.clearAllMocks()
    mockDrawer = 'crypto'
    mockSubject = 'bank'
    mockCapabilities = {}
    mockIdCheck = null
    mockVerified = true
    mockAccountsModel = null
    mockDeposit = { isLoading: false, accounts: {}, gates: {} }
})

describe('a link out of a verification drawer', () => {
    it('closes the current sheet in place and reverses on a quick reopen', () => {
        const view = renderWithIntl(<VerificationDrawerHost />)
        const sheet = screen.getByRole('dialog')
        mockDrawer = null
        view.rerender(<VerificationDrawerHost />)
        expect(sheet).toHaveAttribute('data-state', 'closed')
        expect(sheet).toHaveTextContent('Deposit crypto')
        mockDrawer = 'crypto'
        view.rerender(<VerificationDrawerHost />)
        expect(sheet).toHaveAttribute('data-state', 'open')
        mockDrawer = 'qr'
        view.rerender(<VerificationDrawerHost />)
        expect(screen.queryByTestId('verification-crypto-drawer')).not.toBeInTheDocument()
        expect(screen.getAllByRole('dialog')).toHaveLength(1)
    })

    it('dismisses a loading account sheet without swapping it to another screen', () => {
        mockDrawer = 'accounts'
        mockDeposit = { isLoading: true, accounts: {}, gates: {} }
        const view = renderWithIntl(<VerificationDrawerHost />)
        const pending = screen.getByTestId('verification-drawer-loading')
        mockDrawer = null
        mockDeposit = { isLoading: false, accounts: {}, gates: {} }
        view.rerender(<VerificationDrawerHost />)
        expect(pending.closest('[role="dialog"]')).toHaveAttribute('data-state', 'closed')
        expect(screen.getByTestId('verification-drawer-loading')).toBe(pending)
    })

    it('navigates only after the drawer has left the URL', async () => {
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByRole('button', { name: 'Deposit crypto' }))
        expect(mockClose).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()

        await act(async () => resolveClose())
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
    })
})

/**
 * TASK-25514: Add money's rows before the ID check open "This opens after the ID check." Its one button
 * starts the check, or continues one left before the scan was sent; a sent check in review only says so.
 */
describe('the "after the ID check" drawer', () => {
    beforeEach(() => {
        mockDrawer = 'after-id-check'
    })

    it.each([
        ['start', 'Verify identity'],
        ['resume', 'Continue'],
    ] as const)('%s: its button opens the ID check once the drawer has left the URL', async (idCheck, label) => {
        mockIdCheck = idCheck
        renderWithIntl(<VerificationDrawerHost />)
        expect(screen.getByText('This opens after the ID check.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: label }))
        expect(mockClose).toHaveBeenCalledTimes(1)
        expect(mockOpenIdCheck).not.toHaveBeenCalled()

        await act(async () => resolveClose())
        expect(mockOpenIdCheck).toHaveBeenCalledTimes(1)
    })

    // api#2653: where only QR payments are open, the API accepts the check only from the QR start
    it.each([
        ['start', 'Verify identity'],
        ['resume', 'Continue'],
    ] as const)('%s on QR payments: its button opens the QR start, after the drawer', async (idCheck, label) => {
        mockDrawer = 'qr'
        mockVerified = false
        mockIdCheck = idCheck
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByRole('button', { name: label }))
        expect(mockClose).toHaveBeenCalledTimes(1)
        expect(mockOpenIdCheckForQr).not.toHaveBeenCalled()

        await act(async () => resolveClose())
        expect(mockOpenIdCheckForQr).toHaveBeenCalledTimes(1)
        expect(mockOpenIdCheck).not.toHaveBeenCalled()
    })

    it('wait: says the documents are in review and offers no check to start', () => {
        mockIdCheck = 'wait'
        renderWithIntl(<VerificationDrawerHost />)
        expect(screen.getByText('Documents in review. Nothing to do for now.')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Verify identity' })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
        expect(mockClose).toHaveBeenCalled()
        expect(mockOpenIdCheck).not.toHaveBeenCalled()
    })
})

// Release 171 review round 2 (finding 6): Settings and the retired /profile/accounts land on the Accounts drawer
describe('the Accounts drawer', () => {
    it('an Available account opens its bank details once the drawer has left the URL', async () => {
        mockDrawer = 'accounts'
        mockAccountsModel = {
            word: 'available',
            mine: [{ corridor: 'ACH_US', currency: 'USD', word: 'available', link: 'details' }],
            holders: { user: ['USD'], provider: [] },
            transfers: [],
            arsPay: null,
            pixSend: null,
            otherWays: false,
            hasWorkingBank: true,
            lateWait: false,
            limit: 2,
        }
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByRole('button', { name: /USD account/ }))
        expect(mockClose).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()

        await act(async () => resolveClose())
        expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&step=details&corridor=ACH_US')
    })

    it('renders a loading drawer immediately while deposit accounts are still loading', () => {
        mockDrawer = 'accounts'
        mockAccountsModel = null
        mockDeposit = { isLoading: true, accounts: {}, gates: {} }
        renderWithIntl(<VerificationDrawerHost />)
        expect(screen.getByTestId('verification-drawer-loading')).toBeInTheDocument()
    })

    it('routes from a refused Accounts drawer straight to a working add-money route (crypto)', async () => {
        mockDrawer = 'accounts'
        mockAccountsModel = {
            word: 'not_approved',
            mine: [{ corridor: 'ACH_US', currency: 'USD', word: 'not_approved' }],
            supportCase: { lines: [{ kind: 'refused', currencies: ['USD'] }], about: 'USD account not approved' },
            holders: { user: ['USD'], provider: [] },
            transfers: [],
            arsPay: null,
            pixSend: null,
            otherWays: true,
            hasWorkingBank: false,
            lateWait: false,
            limit: 2,
        }
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByTestId('verification-working-route-cta'))
        expect(mockClose).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()

        await act(async () => resolveClose())
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
    })

    it('support opened from a refused Accounts drawer hears which account it is about', () => {
        mockDrawer = 'accounts'
        mockAccountsModel = {
            word: 'not_approved',
            mine: [
                { corridor: 'ACH_US', currency: 'USD', word: 'not_approved' },
                { corridor: 'SEPA_EU', currency: 'EUR', word: 'closed' },
            ],
            supportCase: {
                lines: [
                    { kind: 'refused', currencies: ['USD'] },
                    { kind: 'closed', currencies: ['EUR'] },
                ],
                about: 'USD account not approved, EUR account closed',
            },
            holders: { user: ['USD', 'EUR'], provider: [] },
            transfers: [],
            arsPay: null,
            pixSend: null,
            otherWays: true,
            hasWorkingBank: false,
            lateWait: false,
            limit: 2,
        }
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByTestId('verification-support-cta'))
        expect(mockOpenSupport).toHaveBeenCalledWith('Verification: USD account not approved, EUR account closed')
    })

    it('routes from an under_review Accounts drawer with no working account to the working route (crypto)', async () => {
        mockDrawer = 'accounts'
        mockAccountsModel = {
            word: 'under_review',
            mine: [{ corridor: 'ACH_US', currency: 'USD', word: 'under_review' }],
            holders: { user: ['USD'], provider: [] },
            transfers: [],
            arsPay: null,
            pixSend: null,
            otherWays: true,
            hasWorkingBank: false,
            lateWait: false,
            limit: 2,
        }
        renderWithIntl(<VerificationDrawerHost />)
        expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull()
        fireEvent.click(screen.getByTestId('verification-working-route-cta'))
        await act(async () => resolveClose())
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
    })
})

describe('the one-account drawer under review', () => {
    const reviewing = (currency: 'USD' | 'EUR') => {
        mockDrawer = 'account'
        mockSubject = currency
        mockCapabilities = {
            features: {
                qr: { state: 'on' },
                card: { state: 'ready' },
                bank: {
                    state: 'setting_up',
                    accounts: { USD: { state: 'on' }, [currency]: { state: 'setting_up', inReview: true } },
                },
                local: { state: 'refused', accounts: {} },
            },
        }
    }
    const accounts = (hasWorkingBank: boolean): AccountsDrawerModel => ({
        word: hasWorkingBank ? 'available' : 'under_review',
        mine: [],
        holders: { user: [], provider: [] },
        transfers: [],
        arsPay: null,
        pixSend: null,
        otherWays: !hasWorkingBank,
        hasWorkingBank,
        lateWait: false,
        limit: 2,
    })

    it('offers the working route while no bank account works', async () => {
        reviewing('USD')
        mockAccountsModel = accounts(false)
        renderWithIntl(<VerificationDrawerHost />)
        const drawer = screen.getByTestId('verification-account-drawer')
        expect(drawer).toHaveTextContent('Under review')
        expect(drawer).not.toHaveTextContent('Nothing to do for now.')
        fireEvent.click(screen.getByTestId('account-drawer-working-route'))
        await act(async () => resolveClose())
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
    })

    it('keeps Got it when another bank account works', () => {
        reviewing('EUR')
        mockAccountsModel = accounts(true)
        renderWithIntl(<VerificationDrawerHost />)
        expect(screen.getByTestId('verification-account-drawer')).toHaveTextContent('Nothing to do for now.')
        expect(screen.queryByTestId('account-drawer-working-route')).toBeNull()
        expect(screen.getByRole('button', { name: 'Got it' })).toBeInTheDocument()
    })
})

describe('the one-account drawer transitions while open', () => {
    it('closes cleanly when a preparing ARS rail finishes and becomes available', () => {
        mockDrawer = 'account'
        mockSubject = 'ARS'
        mockCapabilities = {
            features: {
                qr: { state: 'on' },
                card: { state: 'ready' },
                bank: { state: 'ready', accounts: {} },
                local: { state: 'setting_up', accounts: { ARS: { state: 'setting_up', offered: true } } },
            },
        }
        const view = renderWithIntl(<VerificationDrawerHost />)
        expect(screen.getByTestId('verification-account-drawer')).toBeInTheDocument()
        expect(mockClose).not.toHaveBeenCalled()

        mockCapabilities = {
            features: {
                qr: { state: 'on' },
                card: { state: 'ready' },
                bank: { state: 'ready', accounts: {} },
                local: { state: 'on', accounts: { ARS: { state: 'on', offered: true } } },
            },
        }
        view.rerender(<VerificationDrawerHost />)
        expect(mockClose).toHaveBeenCalledTimes(1)
    })

    it('shows Not approved and a working crypto route for a FAILED ARS rail even if report lags', async () => {
        mockDrawer = 'account'
        mockSubject = 'ARS'
        mockCapabilities = {
            rails: [{ id: 'manteca.bank_transfer_ar', status: 'blocked' }],
            features: {
                qr: { state: 'on' },
                card: { state: 'ready' },
                bank: { state: 'ready', accounts: {} },
                local: { state: 'setting_up', accounts: { ARS: { state: 'setting_up', offered: true } } },
            },
        }
        renderWithIntl(<VerificationDrawerHost />)
        const drawer = screen.getByTestId('verification-account-drawer')
        expect(drawer).toHaveTextContent('Not approved')
        expect(drawer).not.toHaveTextContent('Getting ready')
        fireEvent.click(screen.getByTestId('account-drawer-working-route'))
        await act(async () => resolveClose())
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
    })

    it('shows Not approved and a working crypto route for a provider-refused Pix route', async () => {
        mockDrawer = 'account'
        mockSubject = 'BRL'
        mockCapabilities = {
            routes: [
                {
                    operation: 'deposit',
                    method: 'PIX_BR',
                    provider: null,
                    state: 'refused',
                    reason: { code: 'provider_setup_failed', userMessage: 'Setup failed.' },
                },
            ],
            features: {
                qr: { state: 'on' },
                card: { state: 'ready' },
                bank: { state: 'ready', accounts: {} },
                local: { state: 'setting_up', accounts: { BRL: { state: 'setting_up', offered: true } } },
            },
        }
        renderWithIntl(<VerificationDrawerHost />)
        const drawer = screen.getByTestId('verification-account-drawer')
        expect(drawer).toHaveTextContent('Not approved')
        expect(drawer).not.toHaveTextContent('Getting ready')
        fireEvent.click(screen.getByTestId('account-drawer-working-route'))
        await act(async () => resolveClose())
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
    })

    it('clears bankSetup state when Accounts drawer closes so reopening never auto-restarts activation (F0570)', () => {
        mockDrawer = 'accounts'
        mockAccountsModel = {
            word: 'not_set_up',
            mine: [{ corridor: 'ACH_US', currency: 'USD', word: 'not_set_up', link: 'set-up' }],
            holders: { user: [], provider: [] },
            transfers: [],
            arsPay: null,
            pixSend: null,
            otherWays: false,
            hasWorkingBank: false,
            lateWait: false,
            limit: 2,
        }
        const view = renderWithIntl(<VerificationDrawerHost />)
        expect(mockBankSetupMount).not.toHaveBeenCalled()

        fireEvent.click(screen.getByTestId('verification-account-link-USD'))
        expect(mockBankSetupMount).toHaveBeenCalledTimes(1)

        // Closing the Accounts drawer clears bankSetup so reopening it does not remount BankSetupLauncher.
        mockDrawer = null
        view.rerender(<VerificationDrawerHost />)
        mockDrawer = 'accounts'
        view.rerender(<VerificationDrawerHost />)
        expect(mockBankSetupMount).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('bank-setup-launcher')).not.toBeInTheDocument()
    })
})
