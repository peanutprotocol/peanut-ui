/** @jest-environment jsdom */
jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * TASK-23068: showing "Unrecognized QR code" closes the scanner, so the message offers the way back into it.
 */
import React from 'react'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'

jest.mock('@/assets', () => ({}))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush }),
    usePathname: () => '/home',
    useSearchParams: () => new URLSearchParams(),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('use-haptic', () => ({ useHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/app/actions/ens', () => ({ resolveEns: jest.fn() }))
jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))
jest.mock('@/utils/capacitor', () => ({
    isCapacitor: () => false,
    isAndroidNative: () => false,
    openExternalUrl: jest.fn(),
}))
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-1', username: 'satoshi' } } }),
}))
jest.mock('@/context/ModalsContext', () => {
    const { useState } = jest.requireActual('react')
    return {
        useModalsContext: () => {
            const [isQRScannerOpen, setIsQRScannerOpen] = useState(true)
            return { isQRScannerOpen, setIsQRScannerOpen }
        },
    }
})
jest.mock('@/components/Global/QRBottomDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Modal', () => ({
    __esModule: true,
    default: ({ title, visible, children }: { title?: string; visible: boolean; children: React.ReactNode }) =>
        visible ? (
            <div>
                <h1>{title}</h1>
                {children}
            </div>
        ) : null,
}))

let onScan: (data: string) => Promise<{ success: boolean; error?: string }>
jest.mock('@/components/Global/QRScanner', () => ({
    __esModule: true,
    default: (props: { onScan: (data: string) => Promise<{ success: boolean; error?: string }> }) => {
        onScan = props.onScan
        return <div>scanner open</div>
    },
}))

import QRScannerOverlay from '../index'

const scan = async (data: string) => {
    await act(async () => {
        await onScan(data)
    })
}
const button = (name: string) => screen.queryByRole('button', { name })

beforeEach(() => {
    mockPush.mockClear()
    renderWithIntl(<QRScannerOverlay />)
})

it('reopens the scanner from the unrecognized message, and the next code routes', async () => {
    await scan('not a code')
    expect(screen.getByText('Unrecognized QR code')).toBeInTheDocument()
    expect(screen.queryByText('scanner open')).not.toBeInTheDocument()

    fireEvent.click(button('Try again')!)
    expect(screen.getByText('scanner open')).toBeInTheDocument()
    expect(screen.queryByText('Unrecognized QR code')).not.toBeInTheDocument()

    await scan('https://peanut.me/satoshi')
    expect(mockPush).toHaveBeenCalledWith('/satoshi')
})

it('Close leaves the scanner shut', async () => {
    await scan('not a code')
    fireEvent.click(button('Close')!)
    expect(screen.queryByText('Unrecognized QR code')).not.toBeInTheDocument()
    expect(screen.queryByText('scanner open')).not.toBeInTheDocument()
})

it('offers no retry on the other result messages', async () => {
    await scan('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh')
    expect(button('Try again')).not.toBeInTheDocument()
    fireEvent.click(button('Close')!)
    expect(screen.queryByText('scanner open')).not.toBeInTheDocument()
})
