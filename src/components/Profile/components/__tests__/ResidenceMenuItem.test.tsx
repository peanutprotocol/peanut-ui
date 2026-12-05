/** @jest-environment jsdom */
import { fireEvent, render as rtlRender, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { IntlWrapper } from '@/test-utils/intl'
import { normalizeResidence } from '@/utils/residence-profile'
import ResidenceMenuItem from '../ResidenceMenuItem'

/**
 * The residence row in Profile (Slava, 2026-10-27: "Move Residence to
 * Profile"): the country, its status, and the drawer behind it. An approved residence
 * changes through support only (TASK-25678).
 */

let mockOpenView: string | null = null
const mockSetOpenView = jest.fn()
jest.mock('nuqs', () => ({ parseAsString: {}, useQueryState: () => [mockOpenView, mockSetOpenView] }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => '/profile' }))

let mockResidence: ReturnType<typeof normalizeResidence> | null = null
jest.mock('@/hooks/useBankRows', () => ({
    useBankRows: () => ({
        residence: mockResidence,
        residenceIso2: mockResidence?.verified?.country ?? mockResidence?.declared?.country ?? null,
        secondResidenceIso2: null,
    }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'u1' } }, fetchUser: jest.fn() }),
}))
jest.mock('@/components/Profile/views/ResidenceChangeDrawer', () => ({
    __esModule: true,
    default: ({
        visible,
        onClose,
        approved,
        supportOnly,
        move,
    }: {
        visible: boolean
        onClose: () => void
        approved: string | null
        supportOnly?: boolean
        move?: { country: string; state: string } | null
    }) =>
        visible ? (
            <div>
                change-modal-open
                <span>approved:{approved ?? 'none'}</span>
                <span>supportOnly:{String(!!supportOnly)}</span>
                <span>move:{move ? `${move.country}/${move.state}` : 'none'}</span>
                <button onClick={onClose}>close residence</button>
            </div>
        ) : null,
}))

const render = () =>
    rtlRender(
        <QueryClientProvider client={new QueryClient()}>
            <ResidenceMenuItem />
        </QueryClientProvider>,
        { wrapper: IntlWrapper }
    )

beforeEach(() => {
    jest.clearAllMocks()
    mockOpenView = null
    mockResidence = null
})

it('names an approved residence with no status badge, and the tap opens the drawer with it', () => {
    mockResidence = normalizeResidence({ declared: 'BR', verified: 'BR' })
    render()
    expect(screen.getByText('Residence')).toBeInTheDocument()
    expect(screen.getByText('Brazil')).toBeInTheDocument()
    expect(screen.queryByText('Not confirmed')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Residence'))
    expect(screen.getByText('change-modal-open')).toBeInTheDocument()
    expect(screen.getByText('approved:BR')).toBeInTheDocument()
})

it('an approved residence with a move on file still reads as the approved country', () => {
    mockResidence = normalizeResidence({ declared: 'BR', verified: 'BR', pending: 'ES' })
    render()
    expect(screen.getByText('Brazil')).toBeInTheDocument()
    expect(screen.queryByText(/pending verification/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Residence'))
    expect(screen.getByText('approved:BR')).toBeInTheDocument()
})

it('an unconfirmed residence says so, and the drawer is the declaration', () => {
    mockResidence = normalizeResidence({ declared: 'BR', verified: null })
    render()
    expect(screen.getByText('Not confirmed')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Residence'))
    expect(screen.getByText('approved:none')).toBeInTheDocument()
})

// TASK-25678 C10: the API refuses the editor's write for a missing, ended or Sumsub-only approval too.
it('a support-only residence with no verified country has no "Not confirmed" badge and opens the support note', () => {
    const declared = normalizeResidence({ declared: 'BR', verified: null })
    mockResidence = declared && { ...declared, supportOnly: true }
    render()
    expect(screen.queryByText('Not confirmed')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Residence'))
    expect(screen.getByText('supportOnly:true')).toBeInTheDocument()
})

// TASK-25678 C11: the drawer gets the move support opened.
it('passes a move under review to the drawer', () => {
    mockResidence = normalizeResidence({
        declared: 'BR',
        verified: 'BR',
        pending: 'ES',
        pendingStatus: 'REVIEW_PENDING',
    })
    render()
    fireEvent.click(screen.getByText('Residence'))
    expect(screen.getByText('move:ES/in_review')).toBeInTheDocument()
})

it('opens from the card recovery and Add money deep link, and clears it on close', () => {
    mockOpenView = 'residence'
    render()
    expect(screen.getByText('change-modal-open')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'close residence' }))
    expect(mockSetOpenView).toHaveBeenCalledWith(null, { history: 'replace' })
})
