/**
 * The web profile `/<username>` shows the user's own Activity, whose verification rows open their
 * drawer on the page they are on (TASK-25133). This layout is not the app layout, so it mounts the
 * drawer host itself: once, and only for a signed-in user.
 */
import React from 'react'
import { act, render, screen } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import PaymentLayoutWrapper from '../payment-layout-wrapper'

let mockUser: { user: { userId: string } } | null = null

jest.mock('react-dom/server', () => jest.requireActual('react-dom/server.node'))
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

    it('hydrates a logged-out server render with a saved profile on the client, then shows the host', async () => {
        mockUser = null
        const container = document.createElement('div')
        document.body.appendChild(container)
        container.innerHTML = renderToString(<PaymentLayoutWrapper>profile</PaymentLayoutWrapper>)
        mockUser = { user: { userId: 'user-1' } }
        const onRecoverableError = jest.fn()

        let root: ReturnType<typeof hydrateRoot> | undefined
        await act(async () => {
            root = hydrateRoot(container, <PaymentLayoutWrapper>profile</PaymentLayoutWrapper>, { onRecoverableError })
        })

        expect(onRecoverableError).not.toHaveBeenCalled()
        expect(container.querySelectorAll('[data-testid="verification-drawer-host"]')).toHaveLength(1)
        act(() => root!.unmount())
        container.remove()
    })
})
