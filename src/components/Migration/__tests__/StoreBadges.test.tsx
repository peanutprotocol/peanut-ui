import { act, fireEvent, render, screen } from '@testing-library/react'
import StoreBadges from '../StoreBadges'
import { copyAndroidClipboardHandoff, copyClipboardHandoff, trackDeferredHandoffCreated } from '@/utils/deferred-link'

let mockDeviceType: 'web' | 'ios' | 'android' = 'web'
let mockNativeApp = false
jest.mock('@/hooks/useGetDeviceType', () => ({
    DeviceType: { WEB: 'web', IOS: 'ios', ANDROID: 'android' },
    useDeviceType: () => ({ deviceType: mockDeviceType }),
}))
jest.mock('@/utils/native-platform', () => ({
    useNativePlatform: () => ({
        isCapacitor: mockNativeApp,
        isNativeBridge: mockNativeApp,
        platform: mockNativeApp ? 'ios-native' : 'web',
        isIOSNative: mockNativeApp,
        isAndroidNative: false,
        isAndroidNativeBridge: false,
        isHydrated: true,
    }),
}))
jest.mock('@/utils/migration.utils', () => ({
    trackStoreClick: jest.fn(),
    storeForDevice: jest.requireActual('@/utils/migration.utils').storeForDevice,
    storeIcon: jest.requireActual('@/utils/migration.utils').storeIcon,
}))
jest.mock('@/utils/deferred-link', () => ({
    copyClipboardHandoff: jest.fn(),
    copyAndroidClipboardHandoff: jest.fn(),
    trackDeferredHandoffCreated: jest.fn(),
    playStoreUrlWithReferrer: (payload: string) => `https://play.google.com/store/apps?referrer=${payload}`,
}))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({ children, href }: { children: React.ReactNode; href?: string }) =>
        href ? <a href={href}>{children}</a> : <span>{children}</span>,
}))

const payload = 'pnutdl=1&badge_campaign=door&dest=%2Fcard'
beforeEach(() => {
    jest.clearAllMocks()
    mockDeviceType = 'web'
    mockNativeApp = false
    jest.mocked(copyClipboardHandoff).mockResolvedValue(undefined)
})

it('counts an Android handoff once when the visitor follows its store link', () => {
    render(<StoreBadges surface="landing_door" payload={payload} />)
    expect(trackDeferredHandoffCreated).not.toHaveBeenCalled()
    const link = screen.getByRole('link', { name: 'Google Play' })
    fireEvent.click(link)
    fireEvent.click(link)
    expect(trackDeferredHandoffCreated).toHaveBeenCalledTimes(1)
    expect(trackDeferredHandoffCreated).toHaveBeenCalledWith('android')
    // the clipboard fallback; it writes only when the payload names an inviter (deferred-link.test.ts)
    expect(copyAndroidClipboardHandoff).toHaveBeenCalledWith(payload)
})

it('counts an iOS handoff only after the clipboard write succeeds, once per payload', async () => {
    let copied!: () => void
    jest.mocked(copyClipboardHandoff).mockReturnValue(
        new Promise<void>((resolve) => {
            copied = resolve
        })
    )
    render(<StoreBadges surface="landing_door" payload={payload} />)
    fireEvent.click(screen.getByRole('link', { name: 'App Store' }))
    expect(copyClipboardHandoff).toHaveBeenCalledWith(payload)
    expect(trackDeferredHandoffCreated).not.toHaveBeenCalled()
    await act(async () => copied())
    expect(trackDeferredHandoffCreated).toHaveBeenCalledWith('ios')
    await act(async () => {
        fireEvent.click(screen.getByRole('link', { name: 'App Store' }))
    })
    expect(trackDeferredHandoffCreated).toHaveBeenCalledTimes(1)
})

it('copies the full iOS payload while keeping the Android store link bounded', async () => {
    const iosPayload = `${payload}&at=full-journey`
    render(<StoreBadges surface="landing_door" payload={payload} iosPayload={iosPayload} />)
    expect(screen.getByRole('link', { name: 'Google Play' })).toHaveAttribute(
        'href',
        `https://play.google.com/store/apps?referrer=${payload}`
    )
    await act(async () => {
        fireEvent.click(screen.getByRole('link', { name: 'App Store' }))
    })
    expect(copyClipboardHandoff).toHaveBeenCalledWith(iosPayload)
})

it('does not count a failed iOS clipboard write', async () => {
    jest.mocked(copyClipboardHandoff).mockRejectedValue(new Error('Clipboard denied'))
    render(<StoreBadges surface="landing_door" payload={payload} />)
    await act(async () => {
        fireEvent.click(screen.getByRole('link', { name: 'App Store' }))
    })
    expect(trackDeferredHandoffCreated).not.toHaveBeenCalled()
})

it('does not count bare store links as deferred handoffs', () => {
    render(<StoreBadges surface="landing_hero" />)
    fireEvent.click(screen.getByRole('link', { name: 'Google Play' }))
    fireEvent.click(screen.getByRole('link', { name: 'App Store' }))
    expect(trackDeferredHandoffCreated).not.toHaveBeenCalled()
    expect(copyClipboardHandoff).not.toHaveBeenCalled()
})

it('renders a secondary Open Peanut open.peanut.me CTA on iOS when a deferred payload is present', () => {
    mockDeviceType = 'ios'
    render(<StoreBadges surface="landing_door" payload={payload} iosPayload={`${payload}&invite=nita&fbclid=DROP`} />)
    const openLink = screen.getByRole('link', { name: 'Open Peanut' })
    const href = openLink.getAttribute('href') ?? ''
    expect(href).toContain('https://open.peanut.me/home?')
    expect(href).toContain('pnutdl=1')
    expect(href).toContain('invite=nita')
    expect(href).not.toContain('fbclid')
})

it('omits Open Peanut CTA on iOS when no deferred payload is present', () => {
    mockDeviceType = 'ios'
    render(<StoreBadges surface="landing_hero" />)
    expect(screen.queryByRole('link', { name: 'Open Peanut' })).not.toBeInTheDocument()
})

it('omits Open Peanut CTA on Android and inside the native app', () => {
    mockDeviceType = 'android'
    const { rerender } = render(<StoreBadges surface="landing_door" payload={payload} />)
    expect(screen.queryByRole('link', { name: 'Open Peanut' })).not.toBeInTheDocument()

    mockDeviceType = 'ios'
    mockNativeApp = true
    rerender(<StoreBadges surface="landing_door" payload={payload} />)
    expect(screen.queryByRole('link', { name: 'Open Peanut' })).not.toBeInTheDocument()
})
