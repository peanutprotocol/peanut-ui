/** @jest-environment jsdom */
import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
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
