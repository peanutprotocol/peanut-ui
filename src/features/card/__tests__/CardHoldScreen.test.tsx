/**
 * @jest-environment jsdom
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import type { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import type { CardHoldReason } from '@/services/rain'
import { CardHoldScreen } from '../components/CardHoldScreen'

const mockOpenSupportWithMessage = jest.fn()
const mockOpenIdCheck = jest.fn()
const mockUseIdCheckGate = jest.fn()
let mockGate: 'start' | 'resume' | 'wait' | null = 'start'

jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: mockOpenSupportWithMessage }),
}))
jest.mock('@/features/verification/useIdCheckGate', () => ({
    useIdCheckGate: (...args: unknown[]) => {
        mockUseIdCheckGate(...args)
        return { gate: mockGate, open: mockOpenIdCheck, modals: <div data-testid="id-check-modals" /> }
    },
}))
// NavHeader reads useAuth; stub it so the screen renders alone.
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { accounts: [] }, fetchUser: jest.fn() }),
}))

const kycFlow = { handleRestartIdentity: jest.fn() } as unknown as ReturnType<typeof useMultiPhaseKycFlow>
const status = en.card.status
const renderHold = (holdReason: CardHoldReason | null) =>
    renderWithIntl(<CardHoldScreen holdReason={holdReason} kycFlow={kycFlow} onPrev={jest.fn()} />)

describe('CardHoldScreen (TASK-24764)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGate = 'start'
    })

    it("an ID check restart opens the Verification screen's start on the card flow's KYC flow", () => {
        renderHold('identity-restart')

        expect(screen.getByText(status.setupHoldIdCheckBody)).toBeInTheDocument()
        expect(mockUseIdCheckGate).toHaveBeenCalledWith(kycFlow, 'card')
        expect(screen.getByTestId('id-check-modals')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.home.gettingStarted.verifyIdentity }))
        expect(mockOpenIdCheck).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['identity-restart', status.setupHoldIdCheckBody, 'Card on hold: identity-restart'],
        ['in-review', status.setupHoldReviewBody, 'Card on hold: in-review'],
        ['sent-back', status.setupHoldSupportBody, 'Card on hold: sent-back'],
        ['residence-change', status.setupHoldSupportBody, 'Card on hold: residence-change'],
        ['unknown', status.setupHoldSupportBody, 'Card on hold: unknown'],
        [null, status.setupHoldSupportBody, 'Card on hold: unknown'],
    ] as const)('the hold %s links to support with a line for the agent', (holdReason, body, line) => {
        renderHold(holdReason)

        expect(screen.getByRole('heading', { name: status.setupHoldTitle })).toBeInTheDocument()
        expect(screen.getByText(body)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.common.contactSupport }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith(line)
    })
})
