import type { ReactNode } from 'react'
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { QR_DRAWER_EXPANDED_PX, QR_DRAWER_PEEK_PX } from '@/constants/qr-drawer.consts'
import QRBottomDrawer from '..'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
// the drawer stub shows which snap vaul was told to open at
jest.mock('@/components/Global/Drawer', () => {
    const pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
    return {
        Drawer: ({ children, activeSnapPoint }: { children?: ReactNode; activeSnapPoint?: string }) => (
            <div data-testid="drawer" data-snap={activeSnapPoint}>
                {children}
            </div>
        ),
        DrawerContent: pass,
        DrawerTitle: pass,
    }
})
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/0_Bruddle/Divider', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({ __esModule: true, default: () => null }))

const renderDrawer = (initiallyExpanded?: boolean) =>
    renderWithIntl(
        <QRBottomDrawer
            url="https://peanut.me/pay/demo"
            title="QR code"
            text="Let others scan this to pay you"
            buttonText="Share profile"
            source="scanner_my_qr"
            initiallyExpanded={initiallyExpanded}
        />
    )

// the scanner keeps the peek, so the paste actions stay where they are anchored
it('opens at the peek by default', () => {
    renderDrawer()
    expect(screen.getByTestId('drawer')).toHaveAttribute('data-snap', `${QR_DRAWER_PEEK_PX}px`)
})

it('opens at the full snap when asked, so the dev surface shows the share button', () => {
    renderDrawer(true)
    expect(screen.getByTestId('drawer')).toHaveAttribute('data-snap', `${QR_DRAWER_EXPANDED_PX}px`)
})
