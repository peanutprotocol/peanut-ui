import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { EmergencyGate } from '../kill-switches.types'

const SUPPORT_MAILTO = 'mailto:help@peanut.me'

// The real opener runs; only the two native plugins and Sentry are stubbed.
const mockLauncherOpenUrl = jest.fn()
const mockBrowserOpen = jest.fn()
const mockCaptureException = jest.fn()
jest.mock('@capacitor/app-launcher', () => ({ AppLauncher: { openUrl: (arg: unknown) => mockLauncherOpenUrl(arg) } }))
jest.mock('@capacitor/browser', () => ({ Browser: { open: (arg: unknown) => mockBrowserOpen(arg) } }))
jest.mock('@/components/Global/PeanutMascot', () => ({
    __esModule: true,
    default: ({ pose }: { pose: string }) => <div data-testid="mascot" data-pose={pose} />,
}))
const mockSetIsSupportModalOpen = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: mockSetIsSupportModalOpen }),
}))
jest.mock('@/components/Global/SupportDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/utils/sentry-lazy', () => ({
    captureException: (...args: unknown[]) => mockCaptureException(...args),
}))

import { EmergencyGateModal } from '../EmergencyGateModal'

const freeze: EmergencyGate = { active: true, mode: 'freeze', title: 'Temporarily paused', body: 'Check back shortly.' }

const setPlatform = (platform: 'ios' | 'android') => {
    window.Capacitor = { getPlatform: () => platform, isNativePlatform: () => true }
}

const tapSupport = () => fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))

describe('EmergencyGateModal support', () => {
    const originalLocation = window.location

    beforeEach(() => {
        mockLauncherOpenUrl.mockReset().mockResolvedValue({ completed: true })
        mockBrowserOpen.mockReset().mockResolvedValue(undefined)
        mockCaptureException.mockReset()
        mockSetIsSupportModalOpen.mockReset()
    })

    afterEach(() => {
        delete window.Capacitor
        Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    })

    it('opens the support drawer and shows no email address', () => {
        render(<EmergencyGateModal gate={freeze} />)
        tapSupport()
        expect(mockSetIsSupportModalOpen).toHaveBeenCalledWith(true)
        expect(screen.queryByText(/@peanut\.me/)).not.toBeInTheDocument()
        expect(mockLauncherOpenUrl).not.toHaveBeenCalled()
    })

    it('opens a mailto call to action through the OS on ios', async () => {
        setPlatform('ios')
        render(<EmergencyGateModal gate={{ ...freeze, ctaUrl: SUPPORT_MAILTO, ctaLabel: 'Email us' }} />)
        fireEvent.click(screen.getByRole('button', { name: 'Email us' }))
        await waitFor(() => expect(mockLauncherOpenUrl).toHaveBeenCalledWith({ url: SUPPORT_MAILTO }))
        expect(mockBrowserOpen).not.toHaveBeenCalled()
    })
})

describe('EmergencyGateModal mascot', () => {
    it.each([
        ['freeze', 'sad'],
        ['ota_now', 'waving-chill'],
        ['store_update', 'waving-chill'],
    ] as const)('a %s gate shows the %s peanut', (mode, pose) => {
        render(<EmergencyGateModal gate={{ ...freeze, mode }} />)
        expect(screen.getByTestId('mascot')).toHaveAttribute('data-pose', pose)
    })
})
