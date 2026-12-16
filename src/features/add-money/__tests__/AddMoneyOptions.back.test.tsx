/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import { renderWithIntl } from '@/test-utils/intl'
import { AddMoneyOptions } from '../AddMoneyOptions'

const mockReturnTo = jest.fn()
jest.mock('@/hooks/useSafeBack', () => ({ useReturnTo: (origin: string) => () => mockReturnTo(origin) }))
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ onPrev }: { onPrev: () => void }) => <button aria-label="Back" onClick={onPrev} />,
}))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: {} }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({ isTerminalFailure: false }) }))
const loading = new Proxy({}, { get: () => ({ kind: 'loading' }) })
jest.mock('../useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({
        ready: { account: [], transfer: [] },
        pickerMethods: [],
        isLoading: false,
        residenceIso2s: [],
        standingEnabled: true,
        topUpGates: loading,
    }),
}))
let mockAccounts: Record<string, unknown>
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    useDepositAccounts: () => ({
        isLoading: false,
        isError: false,
        corridors: [],
        accounts: {},
        claimable: {},
        gates: loading,
        unavailable: {},
        ...mockAccounts,
    }),
}))

const renderAt = (search: string) => {
    const Url = withNuqsTestingAdapter({ searchParams: search })
    return renderWithIntl(
        <Url>
            <AddMoneyOptions />
        </Url>
    )
}

beforeEach(() => {
    mockAccounts = {}
    mockReturnTo.mockClear()
    mockReplace.mockClear()
})

// TASK-25079: Home → Add → Bank accounts → Back opened /add-money ("More ways"), not Home.
// The Home drawer is the one entry that sends no returnTo; the picker always sends one.
it('goes back to Home when the entry sent no returnTo', () => {
    renderAt('?method=account')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(mockReturnTo).toHaveBeenCalledWith('/home')
})

it('goes back to the picker that sent the user here', () => {
    renderAt('?method=account&returnTo=%2Fadd-money')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(mockReturnTo).toHaveBeenCalledWith('/add-money')
})

// The owner, 25 Nov (Release 170.2): the one-time transfer lost its chooser to the picker's one bank row,
// so a link saved before then lands on the picker, never on an empty screen
it.each(['?method=transfer', '?method=transfer&ready=1'])('sends a stale %s link to the picker', (search) => {
    renderAt(search)
    expect(mockReplace).toHaveBeenCalledWith('/add-money')
    expect(screen.queryByTestId('add-money-options-list')).not.toBeInTheDocument()
})

it('shows the known limit and partner name for an opening choice', () => {
    mockAccounts = {
        slotsHeld: 0,
        accountLimit: 4,
        corridors: ['FASTER_PAYMENTS_GB'],
        gates: new Proxy({}, { get: () => ({ kind: 'ready' }) }),
    }
    renderAt('?method=account')
    expect(screen.getByTestId('account-counter')).toHaveTextContent('0 of 4 used')
    expect(screen.getByTestId('deposit-account-FASTER_PAYMENTS_GB')).toHaveTextContent('Held in our partner’s name')
    expect(screen.queryByText('One-time transfer')).toBeNull()
})

it.each([{}, { isLoading: true, accountLimit: 4 }, { isError: true, accountLimit: 4 }])(
    'omits the counter without a loaded cap (%j)',
    (state) => {
        mockAccounts = state
        renderAt('?method=account')
        expect(screen.queryByTestId('account-counter')).toBeNull()
    }
)
