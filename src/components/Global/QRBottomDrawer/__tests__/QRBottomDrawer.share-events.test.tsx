import type { ReactNode } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import QRBottomDrawer from '..'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/components/Global/Drawer', () => {
    const pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
    return { Drawer: pass, DrawerContent: pass, DrawerTitle: pass }
})
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/0_Bruddle/Divider', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: ({ onSuccess }: { onSuccess?: (channel: string) => void }) => (
        <button onClick={() => onSuccess?.('native_share')}>share</button>
    ),
}))

const capture = posthog.capture as jest.Mock
const props = { source: 'scanner_my_qr', link_type: 'payment_link' }
const renderDrawer = () =>
    renderWithIntl(
        <QRBottomDrawer
            url="https://peanut.me/pay/satoshi"
            title="My QR"
            text="Let others scan this"
            buttonText="Share"
            source="scanner_my_qr"
        />
    )

beforeEach(() => capture.mockClear())

it('marks the open drawer as a shown QR, once', () => {
    renderDrawer()

    expect(capture).toHaveBeenCalledTimes(1)
    expect(capture).toHaveBeenCalledWith('referral_cta_shown', { ...props, channel: 'qr_shown' })
})

it('reports the share with its channel', () => {
    renderDrawer()
    fireEvent.click(screen.getByRole('button', { name: 'share' }))

    expect(capture).toHaveBeenCalledWith('invite_link_shared', { ...props, channel: 'native_share' })
})
