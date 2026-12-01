/**
 * The web profile `/<username>` shows the user's own Activity, whose verification rows open their
 * drawer on the page they are on (TASK-25133). This layout is not the app layout, so it mounts the
 * drawer host itself: once, and only for a signed-in user.
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import PaymentLayoutWrapper from '../payment-layout-wrapper'

let mockUser: { user: { userId: string } } | null = null

jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('@/components/Global/AppShell', () => ({
    AppShell: ({ children, modals }: { children: React.ReactNode; modals: React.ReactNode }) => (
        <>
            {children}
            {modals}
        </>
    ),
}))
jest.mock('@/components/Global/BottomNav', () => ({ BottomNav: () => null }))
jest.mock('@/components/Global/GuestLoginModal', () => () => null)
jest.mock('@/components/Global/QRScannerOverlay', () => () => null)
jest.mock('@/components/Global/SupportDrawer', () => () => null)
jest.mock('@/components/Global/Banner/ShellBannerFallback', () => ({ ShellBannerFallback: () => null }))
jest.mock('@/features/verification/components/VerificationDrawerHost', () => ({
    VerificationDrawerHost: () => <div data-testid="verification-drawer-host" />,
}))

describe('PaymentLayoutWrapper', () => {
    it('mounts the verification drawer host once for a signed-in user', () => {
        mockUser = { user: { userId: 'user-1' } }
        render(<PaymentLayoutWrapper>profile</PaymentLayoutWrapper>)
        expect(screen.getAllByTestId('verification-drawer-host')).toHaveLength(1)
    })

    it('mounts no host for a guest, who has no Activity', () => {
        mockUser = null
        render(<PaymentLayoutWrapper>profile</PaymentLayoutWrapper>)
        expect(screen.queryByTestId('verification-drawer-host')).toBeNull()
    })
})
