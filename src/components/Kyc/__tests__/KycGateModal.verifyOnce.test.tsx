/** @jest-environment jsdom */
import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { KycGateModal } from '../KycGateModal'

const mockPush = jest.fn()
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
    usePathname: () => '/add-money',
}))
jest.mock('@/hooks/useResidenceRestrictions', () => ({ useResidenceRestrictions: () => ({ banking: false }) }))
let mockRegionRestricted = false
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isRegionRestricted: mockRegionRestricted }),
}))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/components/Kyc/modals/KycRegionRestrictedModal', () => ({
    KycRegionRestrictedModal: () => <div>region-restricted</div>,
}))
const mockEntryRoute = jest.fn<Promise<string | null>, unknown[]>(async () => '/verify')
jest.mock('@/features/paperwork-verification/paperworkVerificationEntry', () => ({
    ...jest.requireActual('@/features/paperwork-verification/paperworkVerificationEntry'),
    paperworkVerificationEntryRoute: (...args: unknown[]) => mockEntryRoute(...args),
}))

const renderModal = (presentation: 'page' | 'modal' = 'page') =>
    render(
        <IntlWrapper>
            <KycGateModal
                visible
                presentation={presentation}
                navTitle="Add money"
                onClose={jest.fn()}
                onVerify={jest.fn()}
                verifyEntry={{ corridor: 'SEPA_EU' }}
            />
        </IntlWrapper>
    )

beforeEach(() => {
    jest.clearAllMocks()
    mockRegionRestricted = false
    mockEntryRoute.mockResolvedValue('/verify')
})

it('sends page unlock offers straight to /verify with replace and yields to region-restricted', async () => {
    renderModal('page')

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verify'))
    expect(mockPush).not.toHaveBeenCalled()

    mockRegionRestricted = true
    mockEntryRoute.mockClear()
    renderModal('page')
    expect(screen.getAllByText('region-restricted').length).toBeGreaterThan(0)
    expect(mockEntryRoute).not.toHaveBeenCalled()
})

it('keeps the opener in history when the unlock is a modal', async () => {
    renderModal('modal')

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/verify'))
    expect(mockReplace).not.toHaveBeenCalled()
})

it('renders a non-null recovery card on page presentation when entry route resolves to null', async () => {
    mockEntryRoute.mockResolvedValue(null)
    const onContactSupport = jest.fn()
    render(
        <IntlWrapper>
            <KycGateModal
                visible
                presentation="page"
                variant="cross_region"
                navTitle="Add money"
                onClose={jest.fn()}
                onVerify={jest.fn()}
                onContactSupport={onContactSupport}
                verifyEntry={{ corridor: 'ACH_US' }}
            />
        </IntlWrapper>
    )

    const continueBtn = await screen.findByRole('button', { name: 'Continue' })
    expect(continueBtn).toBeInTheDocument()
    fireEvent.click(continueBtn)
    expect(mockPush).toHaveBeenCalledWith('/verify?feature=bank')

    const supportBtn = screen.getByRole('button', { name: 'Contact support' })
    fireEvent.click(supportBtn)
    expect(onContactSupport).toHaveBeenCalledTimes(1)
})

it('renders a non-null recovery drawer on modal presentation when entry route resolves to null', async () => {
    mockEntryRoute.mockResolvedValue(null)
    const onClose = jest.fn()
    render(
        <IntlWrapper>
            <KycGateModal
                visible
                presentation="modal"
                variant="default"
                onClose={onClose}
                onVerify={jest.fn()}
                verifyEntry={{}}
            />
        </IntlWrapper>
    )

    const continueBtn = await screen.findByRole('button', { name: 'Continue' })
    expect(continueBtn).toBeInTheDocument()
    fireEvent.click(continueBtn)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mockPush).toHaveBeenCalledWith('/verify')

    // Drawers never render a Close control (design.md / noCloseX.test.ts).
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
})
