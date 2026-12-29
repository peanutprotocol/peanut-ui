/** @jest-environment jsdom */
jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * QRScanner paste button — platform split (PEANUT-UI-PYW regression pin).
 *
 * The load-bearing claim: `Clipboard.read()` must NEVER run at scanner open
 * off Android-native. An un-gestured read raises the iOS "Allow Paste" alert,
 * which raced (and blocked) the camera permission dialog. iOS native and web
 * read only on the button TAP. Android reads at open, but only to name what
 * was copied on the button; the tap reads again and pays the fresh value.
 */
import React from 'react'
import { render as rtlRender, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { Clipboard } from '@capacitor/clipboard'
import { isAndroidNative, isCapacitor, isIOSNativeBridge } from '@/utils/capacitor'
import { Camera } from '@capacitor/camera'
import { captureException } from '@sentry/nextjs'
import { dispatchBackPress, resetBackHandlersForTests } from '@/utils/back-handler'
import { canOpenAppSettings, openAppSettings } from '@/utils/native-settings'

const mockToastError = jest.fn()

jest.mock('@capacitor/clipboard', () => ({ Clipboard: { read: jest.fn() } }))
const mockAppListeners: Array<(state: { isActive: boolean }) => void> = []
const mockRemoveAppListener = jest.fn()
jest.mock('@capacitor/app', () => ({
    App: {
        addListener: jest.fn(async (_event: string, cb: (state: { isActive: boolean }) => void) => {
            mockAppListeners.push(cb)
            return { remove: mockRemoveAppListener }
        }),
    },
}))
// isCapacitor: the DS Button's haptic asks on every tap
jest.mock('@/utils/capacitor', () => ({
    isAndroidNative: jest.fn(),
    isCapacitor: jest.fn(() => false),
    isIOSNativeBridge: jest.fn(() => false),
}))
// the native photo library: only reachable inside the app
jest.mock('@capacitor/camera', () => ({
    Camera: { getPhoto: jest.fn() },
    CameraResultType: { Uri: 'uri' },
    CameraSource: { Photos: 'PHOTOS' },
}))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/utils/native-settings', () => ({
    canOpenAppSettings: jest.fn(() => false),
    openAppSettings: jest.fn().mockResolvedValue(true),
}))
// jsdom has no canvas to decode with; the library boundary stands in
jest.mock('qr-scanner', () => ({ __esModule: true, default: { scanImage: jest.fn() } }))
// general.utils transitively imports env-requiring constants; the scanner uses none of it
jest.mock('@/utils/general.utils', () => ({}))
jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ error: mockToastError, info: jest.fn() }),
}))
jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: { alt?: string }) => <img alt={props.alt ?? ''} />,
}))
// Stands in for the real modal's paste CTA: the modal owns the whole screen in
// the denied state, so paste is only reachable if it is rendered inside it.
jest.mock('../CameraPermissionDrawer', () => ({
    __esModule: true,
    // mirrors the real contract: Try again + Dismiss, and a paste button ONLY
    // if a caller were to pass onPaste (it must not — the assertion relies on it)
    default: ({
        onRetry,
        onClose,
        onPaste,
        onUploadImage,
    }: {
        onRetry: () => void
        onClose: () => void
        onPaste?: () => void
        onUploadImage: () => void
    }) => (
        <div>
            <button onClick={onRetry}>{'Try again'}</button>
            <button onClick={onClose}>{'Dismiss'}</button>
            <button onClick={onUploadImage}>{'Photos'}</button>
            {onPaste && <button onClick={onPaste}>{'Paste'}</button>}
        </div>
    ),
}))
const cameraState = { error: null as string | null, isPermissionDenied: false }
const mockClose = jest.fn()
// stable like the hook's own ref: a new object each render would end the session every render
const mockScanLock = { current: false }
jest.mock('../useQRScanner', () => ({
    useQRScanner: () => ({
        ...cameraState,
        isScanning: true,
        isCameraReady: true,
        videoRef: { current: null },
        close: mockClose,
        toggleCamera: jest.fn(),
        retryCamera: jest.fn(),
        scanLockRef: mockScanLock,
    }),
}))

import QrScannerLib from 'qr-scanner'
import QRScanner from '../index'

const render = (ui: React.ReactElement, options?: Omit<Parameters<typeof rtlRender>[1], 'wrapper'>) =>
    rtlRender(ui, { wrapper: IntlWrapper, ...options })

const mockRead = Clipboard.read as jest.MockedFunction<typeof Clipboard.read>
const mockIsAndroidNative = isAndroidNative as jest.MockedFunction<typeof isAndroidNative>
const mockIsCapacitor = isCapacitor as jest.MockedFunction<typeof isCapacitor>
const mockIsIOSNativeBridge = isIOSNativeBridge as jest.MockedFunction<typeof isIOSNativeBridge>
const mockGetPhoto = Camera.getPhoto as jest.Mock
const mockCaptureException = captureException as jest.MockedFunction<typeof captureException>
const mockScanImage = QrScannerLib.scanImage as unknown as jest.Mock

// all-lowercase: viem isAddress enforces checksum on mixed-case forms
const ADDRESS = '0xab5801a7d398351b8be11c439e05c5b3259aec9b'
// a Pix "copia e cola" payload
const PIX_CODE =
    '00020126580014BR.GOV.BCB.PIX0136123e4567-e12b-3456-7890-123456789abc5204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D'
const PIX_PAYLOAD = '00020101021226' + '0014br.gov.bcb.pix' + 'x'.repeat(68)

const renderScanner = (onScan = jest.fn().mockResolvedValue({ success: true })) => {
    render(<QRScanner onScan={onScan} />)
    return onScan
}

beforeEach(() => {
    jest.clearAllMocks()
    resetBackHandlersForTests()
    cameraState.error = null
    cameraState.isPermissionDenied = false
    mockScanLock.current = false
    ;(canOpenAppSettings as jest.Mock).mockReturnValue(false)
})

// The camera-unavailable ERROR view keeps a paste path (pasting a Pix code
// needs no camera). The permission-denied MODAL deliberately does not any
// more: two secondary CTAs broke the modal recipe (ruled 2026-09-03, kush) —
// it offers Try again + Dismiss only. The accepted trade-off: a native user
// with a sticky camera denial pastes via the error view, not this modal.
describe('camera unavailable: paste stays reachable', () => {
    it('pastes a Pix code without a working camera', async () => {
        Object.assign(cameraState, { isPermissionDenied: false, error: 'Camera unavailable' })
        mockIsAndroidNative.mockReturnValue(false)
        mockRead.mockResolvedValue({ value: PIX_CODE, type: 'text/plain' })

        const onScan = renderScanner()

        await act(async () => {
            fireEvent.click(await screen.findByText('Paste'))
        })
        expect(onScan).toHaveBeenCalledWith(PIX_CODE)
    })
})

describe('camera permission denied: the modal keeps one primary + Dismiss', () => {
    it('offers Try again and Dismiss, and no paste CTA', async () => {
        Object.assign(cameraState, { isPermissionDenied: true, error: null })
        mockIsAndroidNative.mockReturnValue(false)

        renderScanner()

        expect(await screen.findByText('Try again')).toBeInTheDocument()
        expect(screen.getByText('Dismiss')).toBeInTheDocument()
        expect(screen.queryByText('Paste')).toBeNull()
    })
})

it('names the close and switch-camera buttons for screen readers', async () => {
    mockIsAndroidNative.mockReturnValue(false)
    renderScanner()
    expect(await screen.findByRole('button', { name: 'Close' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Switch camera' })).toBeInTheDocument()
})

describe('Android hardware back', () => {
    it('closes the scanner instead of falling through to minimizeApp', async () => {
        mockIsAndroidNative.mockReturnValue(false)

        renderScanner()

        expect(dispatchBackPress()).toBe(true)
        expect(mockClose).toHaveBeenCalledTimes(1)
    })
})

const tapPaste = async (label = 'Paste') => {
    const button = await screen.findByRole('button', { name: label })
    await act(async () => {
        fireEvent.click(button)
    })
}

it('web and iOS: never reads the clipboard at open; the read happens on the tap', async () => {
    mockIsAndroidNative.mockReturnValue(false)
    mockRead.mockResolvedValue({ value: ADDRESS, type: 'text/plain' })

    const onScan = renderScanner()

    await screen.findByRole('button', { name: 'Paste' })
    expect(mockRead).not.toHaveBeenCalled() // the PYW pin: no read before the tap

    await tapPaste()
    expect(mockRead).toHaveBeenCalledTimes(1)
    expect(onScan).toHaveBeenCalledWith(ADDRESS)
})

it('a pasted Pix code reaches onScan verbatim', async () => {
    mockIsAndroidNative.mockReturnValue(false)
    mockRead.mockResolvedValue({ value: PIX_CODE, type: 'text/plain' })

    const onScan = renderScanner()

    await tapPaste()
    // the button must not filter by type: recognizeQr decides what is payable
    expect(onScan).toHaveBeenCalledWith(PIX_CODE)
    expect(mockToastError).not.toHaveBeenCalled()
})

it('is one enabled control, with no second paste chip', async () => {
    mockIsAndroidNative.mockReturnValue(false)

    renderScanner()

    const buttons = (await screen.findAllByRole('button')).filter((button) => /paste|copied/i.test(button.textContent!))
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toBeEnabled()
})

describe('Android native: the button names what was copied', () => {
    it('names a copied Pix code', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        mockRead.mockResolvedValue({ value: PIX_CODE, type: 'text/plain' })

        renderScanner()

        expect(await screen.findByRole('button', { name: 'Paste Pix code' })).toBeInTheDocument()
    })

    it('names a copied address', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        mockRead.mockResolvedValue({ value: ADDRESS, type: 'text/plain' })

        renderScanner()

        expect(await screen.findByRole('button', { name: 'Paste address' })).toBeInTheDocument()
    })

    it('keeps the plain label for unrelated text', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        mockRead.mockResolvedValueOnce({ value: 'milk, bread, coffee', type: 'text/plain' })

        renderScanner()

        await act(async () => {})
        expect(mockRead).toHaveBeenCalledTimes(1)
        expect(screen.getByRole('button', { name: 'Paste' })).toBeEnabled()
    })

    // The stale-value bug this replaces: the old chip paid the address read at
    // open even after the user copied something else.
    it('pays what the clipboard holds at the tap, not what it held at open', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        mockRead.mockResolvedValueOnce({ value: ADDRESS, type: 'text/plain' })

        const onScan = renderScanner()
        await screen.findByRole('button', { name: 'Paste address' })

        mockRead.mockResolvedValueOnce({ value: PIX_CODE, type: 'text/plain' })
        await tapPaste('Paste address')

        expect(onScan).toHaveBeenCalledTimes(1)
        expect(onScan).toHaveBeenCalledWith(PIX_CODE)
    })
})

it('a double tap opens the payment once', async () => {
    mockIsAndroidNative.mockReturnValue(false)
    mockRead.mockResolvedValue({ value: PIX_CODE, type: 'text/plain' })

    const onScan = renderScanner()

    const button = await screen.findByRole('button', { name: 'Paste' })
    await act(async () => {
        fireEvent.click(button)
        fireEvent.click(button)
    })
    expect(onScan).toHaveBeenCalledTimes(1)

    // and the guard releases: a later tap works again
    await tapPaste()
    expect(onScan).toHaveBeenCalledTimes(2)
})

it('onScan failure is not misreported as a clipboard error', async () => {
    mockIsAndroidNative.mockReturnValue(false)
    mockRead.mockResolvedValue({ value: PIX_PAYLOAD, type: 'text/plain' })

    const onScan = jest.fn().mockRejectedValue(new Error('routing exploded'))
    renderScanner(onScan)

    await tapPaste()
    expect(onScan).toHaveBeenCalledWith(PIX_PAYLOAD)
    expect(mockToastError).toHaveBeenCalledWith('Error processing QR code')
    expect(mockToastError).not.toHaveBeenCalledWith('Could not access clipboard')
    // The failure stays searchable without copying the scanned value: only the
    // coarse payload family and length bucket are sent.
    expect(mockCaptureException).toHaveBeenCalledWith(
        new Error('QR scan processing failed'),
        expect.objectContaining({
            tags: { error_type: 'qr_scan_processing' },
            extra: { qrLengthBucket: '64-255', qrKind: 'pix' },
        })
    )
})

it('empty clipboard: says so and keeps the button', async () => {
    mockIsAndroidNative.mockReturnValue(false)
    mockRead.mockRejectedValue(new Error('There is no data on the clipboard'))

    const onScan = renderScanner()

    await tapPaste()
    expect(mockToastError).toHaveBeenCalledWith('Clipboard is empty')
    expect(onScan).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Paste' })).toBeEnabled()
})

/*
 * The pills and the paste button hang off the scan square (top-full + mt-6),
 * not off the drawer peek. jsdom has no layout, so what is pinned here is the
 * anchoring: the group lives inside the square's container and is positioned
 * from its bottom edge.
 */
it('pills and paste button hang below the scan square', async () => {
    mockIsAndroidNative.mockReturnValue(false)

    renderScanner()

    const button = await screen.findByRole('button', { name: 'Paste' })
    const anchored = button.closest('.top-full') as HTMLElement | null
    expect(anchored).not.toBeNull()
    expect(anchored!.className).toContain('mt-6')
    expect(anchored!.className).toContain('absolute')
    // the pills come first, the button after them
    const list = screen.getByRole('list', { name: 'Supported QR codes' })
    expect(anchored).toContainElement(list)
    expect(list.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

describe('network pills', () => {
    const pill = (name: string) => screen.getByText(name).closest('li')!

    it('shows no visible caption: the pills are labelled for screen readers only', () => {
        mockIsAndroidNative.mockReturnValue(false)
        renderScanner()
        expect(screen.queryByText('Supported QR codes')).toBeNull()
        expect(screen.getByRole('list', { name: 'Supported QR codes' })).toBeInTheDocument()
    })

    it('are informational, not controls', () => {
        mockIsAndroidNative.mockReturnValue(false)
        renderScanner()
        for (const name of ['Peanut', 'Mercado Pago', 'Pix', 'ETH & EVMs']) {
            expect(pill(name).closest('button, a')).toBeNull()
        }
    })

    it('leaves Pix out when Pix is paused for the user', () => {
        mockIsAndroidNative.mockReturnValue(false)
        render(<QRScanner onScan={jest.fn()} hidePix />)
        expect(screen.queryByText('Pix')).not.toBeInTheDocument()
        expect(screen.getByText('Mercado Pago')).toBeInTheDocument()
    })

    // three pills: the odd last one spans both columns and centres itself, instead of hanging left
    it('centres the last of three pills on its own row', () => {
        mockIsAndroidNative.mockReturnValue(false)
        render(<QRScanner onScan={jest.fn()} hidePix />)
        const pills = ['Peanut', 'Mercado Pago', 'ETH & EVMs'].map(pill)
        expect(pills.slice(0, 2).map((item) => item.className)).not.toContainEqual(
            expect.stringContaining('col-span-2')
        )
        expect(pills[2].className).toContain('col-span-2')
        expect(pills[2].className).toContain('justify-self-center')
    })

    it('keeps four pills in the 2×2 grid, none spanning a row', () => {
        mockIsAndroidNative.mockReturnValue(false)
        renderScanner()
        for (const name of ['Peanut', 'Mercado Pago', 'Pix', 'ETH & EVMs']) {
            expect(pill(name).className).not.toContain('col-span-2')
        }
    })
})

describe('short phones', () => {
    const stubViewport = (matching: string[]) => {
        window.matchMedia = ((query: string) => ({
            matches: matching.includes(query),
            addEventListener: jest.fn(),
            removeEventListener: jest.fn(),
        })) as unknown as typeof window.matchMedia
    }
    afterEach(() => {
        // jsdom ships no matchMedia; put that back for the other tests
        delete (window as { matchMedia?: unknown }).matchMedia
    })

    it('under 730px: pills compact, still one paste button below them', async () => {
        mockIsAndroidNative.mockReturnValue(false)
        stubViewport(['(max-height: 729px)'])

        renderScanner()

        expect(await screen.findAllByRole('button', { name: 'Paste' })).toHaveLength(1)
        expect(screen.getByText('Pix').closest('li')!.className).toContain('min-h-6')
    })

    it('under 667px: no pills, one paste button anchored above the drawer peek', async () => {
        mockIsAndroidNative.mockReturnValue(false)
        stubViewport(['(max-height: 729px)', '(max-height: 666px)'])
        mockRead.mockResolvedValue({ value: PIX_CODE, type: 'text/plain' })

        const onScan = renderScanner()

        const buttons = await screen.findAllByRole('button', { name: 'Paste' })
        expect(buttons).toHaveLength(1)
        expect(screen.queryByRole('list')).toBeNull()
        // outside the transformed square, or position:fixed would resolve against it
        expect(buttons[0].closest('.top-full')).toBeNull()
        expect((buttons[0].closest('.fixed') as HTMLElement).style.bottom).toBe('166px')

        await tapPaste()
        expect(onScan).toHaveBeenCalledWith(PIX_CODE)
    })
})

it('Android: re-reads the label when the user comes back to the app', async () => {
    mockIsAndroidNative.mockReturnValue(true)
    mockRead.mockResolvedValueOnce({ value: ADDRESS, type: 'text/plain' })

    renderScanner()
    await screen.findByRole('button', { name: 'Paste address' })

    mockRead.mockResolvedValueOnce({ value: PIX_CODE, type: 'text/plain' })
    await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(await screen.findByRole('button', { name: 'Paste Pix code' })).toBeInTheDocument()
})

it('Android: re-reads the label on native resume, and stops listening on close', async () => {
    mockIsAndroidNative.mockReturnValue(true)
    mockAppListeners.length = 0
    mockRead.mockResolvedValueOnce({ value: ADDRESS, type: 'text/plain' })

    const { unmount } = render(<QRScanner onScan={jest.fn()} />)
    await screen.findByRole('button', { name: 'Paste address' })
    await waitFor(() => expect(mockAppListeners).toHaveLength(1))

    mockRead.mockResolvedValueOnce({ value: PIX_CODE, type: 'text/plain' })
    await act(async () => {
        mockAppListeners[0]({ isActive: true })
    })
    expect(await screen.findByRole('button', { name: 'Paste Pix code' })).toBeInTheDocument()

    unmount()
    expect(mockRemoveAppListener).toHaveBeenCalled()
})

describe('upload image', () => {
    const bitmap = { width: 400, height: 400, close: jest.fn() }
    beforeEach(() => {
        // jsdom has no image decoding; the size is all decodeQrImage reads from it
        global.createImageBitmap = jest.fn().mockResolvedValue(bitmap)
        mockIsCapacitor.mockReturnValue(false)
        mockIsIOSNativeBridge.mockReturnValue(false)
    })

    const pickImage = async () => {
        const input = document.querySelector<HTMLInputElement>('[data-testid="qr-image-input"]')!
        const file = new File(['png'], 'qr.png', { type: 'image/png' })
        await act(async () => {
            fireEvent.change(input, { target: { files: [file] } })
        })
        return file
    }

    it('the button opens the image picker', async () => {
        mockIsAndroidNative.mockReturnValue(false)
        renderScanner()
        const input = document.querySelector<HTMLInputElement>('[data-testid="qr-image-input"]')!
        const openPicker = jest.spyOn(input, 'click')

        fireEvent.click(await screen.findByRole('button', { name: 'Photos' }))
        expect(openPicker).toHaveBeenCalledTimes(1)
        expect(input).toHaveAttribute('accept', 'image/*')
    })

    it('a decoded Pix QR goes down the same path as paste', async () => {
        mockIsAndroidNative.mockReturnValue(false)
        mockScanImage.mockResolvedValue({ data: PIX_CODE, cornerPoints: [] })

        const onScan = renderScanner()
        const file = await pickImage()

        expect(global.createImageBitmap).toHaveBeenCalledWith(file)
        expect(mockScanImage).toHaveBeenCalledWith(bitmap, expect.objectContaining({ returnDetailedScanResult: true }))
        expect(onScan).toHaveBeenCalledWith(PIX_CODE)
        expect(mockToastError).not.toHaveBeenCalled()
    })

    it('while an image decodes, Photos shows a spinner, Paste waits and a second pick is not offered', async () => {
        mockIsAndroidNative.mockReturnValue(false)
        let finishDecode: (value: { data: string; cornerPoints: [] }) => void = () => {}
        mockScanImage.mockReturnValue(new Promise((resolve) => (finishDecode = resolve)))

        const onScan = renderScanner()
        const photos = await screen.findByRole('button', { name: 'Photos' })
        const paste = screen.getByRole('button', { name: 'Paste' })
        await pickImage()
        const input = document.querySelector<HTMLInputElement>('[data-testid="qr-image-input"]')!
        const openPicker = jest.spyOn(input, 'click')

        expect(within(photos).getByRole('status')).toBeInTheDocument()
        expect(paste).toBeDisabled()
        fireEvent.click(photos)
        expect(openPicker).not.toHaveBeenCalled()

        await act(async () => finishDecode({ data: PIX_CODE, cornerPoints: [] }))
        expect(onScan).toHaveBeenCalledTimes(1)
        expect(paste).toBeEnabled()
        expect(within(photos).queryByRole('status')).toBeNull()
        fireEvent.click(photos)
        expect(openPicker).toHaveBeenCalledTimes(1)
    })

    it('while the camera routes a code, Photos and Paste do nothing', async () => {
        mockIsAndroidNative.mockReturnValue(false)
        mockScanLock.current = true
        const onScan = renderScanner()
        const input = document.querySelector<HTMLInputElement>('[data-testid="qr-image-input"]')!
        const openPicker = jest.spyOn(input, 'click')

        fireEvent.click(await screen.findByRole('button', { name: 'Photos' }))
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Paste' })))
        expect(openPicker).not.toHaveBeenCalled()
        expect(Clipboard.read).not.toHaveBeenCalled()
        expect(onScan).not.toHaveBeenCalled()
    })

    it('a decode that finishes after the scanner closed pays nothing and says nothing', async () => {
        mockIsAndroidNative.mockReturnValue(false)
        let finishDecode: (value: { data: string; cornerPoints: [] }) => void = () => {}
        mockScanImage.mockReturnValue(new Promise((resolve) => (finishDecode = resolve)))
        const onScan = jest.fn().mockResolvedValue({ success: true })
        const { unmount } = render(<QRScanner onScan={onScan} />)
        await screen.findByRole('button', { name: 'Photos' })

        await pickImage()
        expect(mockScanLock.current).toBe(true)
        unmount()
        expect(mockScanLock.current).toBe(false)

        await act(async () => finishDecode({ data: PIX_CODE, cornerPoints: [] }))
        expect(onScan).not.toHaveBeenCalled()
        expect(mockToastError).not.toHaveBeenCalled()
    })

    it('an image with no QR says so above the buttons until the next pick, and pays nothing', async () => {
        mockIsAndroidNative.mockReturnValue(false)
        mockScanImage.mockRejectedValue('No QR code found')

        const onScan = renderScanner()
        await pickImage()

        expect(onScan).not.toHaveBeenCalled()
        expect(mockToastError).not.toHaveBeenCalled()
        const message = screen.getByTestId('qr-photo-message')
        expect(message).toHaveTextContent('No QR code in this photo. Try another one.')
        // above the Photos button in document order
        expect(
            message.compareDocumentPosition(screen.getByRole('button', { name: 'Photos' })) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy()

        mockScanImage.mockResolvedValue({ data: PIX_CODE, cornerPoints: [] })
        await pickImage()
        expect(screen.queryByTestId('qr-photo-message')).toBeNull()
        expect(onScan).toHaveBeenCalledWith(PIX_CODE)
    })

    it('stays reachable when the camera permission is denied', async () => {
        Object.assign(cameraState, { isPermissionDenied: true, error: null })
        mockIsAndroidNative.mockReturnValue(false)
        renderScanner()
        const input = document.querySelector<HTMLInputElement>('[data-testid="qr-image-input"]')!
        const openPicker = jest.spyOn(input, 'click')

        fireEvent.click(await screen.findByText('Photos'))
        expect(openPicker).toHaveBeenCalledTimes(1)
    })

    it('the Android app keeps the file input: its old shell crashes inside the camera plugin', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        mockIsCapacitor.mockReturnValue(true)
        renderScanner()
        const input = document.querySelector<HTMLInputElement>('[data-testid="qr-image-input"]')!
        const openPicker = jest.spyOn(input, 'click')

        fireEvent.click(await screen.findByRole('button', { name: /Photos/ }))
        expect(openPicker).toHaveBeenCalledTimes(1)
        expect(mockGetPhoto).not.toHaveBeenCalled()
    })

    describe('in the iOS app', () => {
        const photoBlob = new Blob(['jpeg'], { type: 'image/jpeg' })
        beforeEach(() => {
            mockIsAndroidNative.mockReturnValue(false)
            mockIsCapacitor.mockReturnValue(true)
            mockIsIOSNativeBridge.mockReturnValue(true)
            global.fetch = jest.fn().mockResolvedValue({ blob: async () => photoBlob }) as jest.Mock
        })

        it('opens the photo library itself, not the file input with its second camera', async () => {
            mockGetPhoto.mockResolvedValue({ webPath: 'capacitor://localhost/_capacitor_file_/photo.jpg' })
            mockScanImage.mockResolvedValue({ data: PIX_CODE, cornerPoints: [] })
            const onScan = renderScanner()
            const input = document.querySelector<HTMLInputElement>('[data-testid="qr-image-input"]')!
            const openFileInput = jest.spyOn(input, 'click')

            await act(async () => {
                fireEvent.click(await screen.findByRole('button', { name: 'Photos' }))
            })

            expect(openFileInput).not.toHaveBeenCalled()
            expect(mockGetPhoto).toHaveBeenCalledWith({ source: 'PHOTOS', resultType: 'uri', width: 1600 })
            expect(global.createImageBitmap).toHaveBeenCalledWith(photoBlob)
            expect(onScan).toHaveBeenCalledWith(PIX_CODE)
        })

        it('a cancelled pick says nothing and leaves Photos ready', async () => {
            mockGetPhoto.mockRejectedValueOnce(new Error('User cancelled photos app'))
            const onScan = renderScanner()
            const photos = await screen.findByRole('button', { name: 'Photos' })

            await act(async () => fireEvent.click(photos))
            expect(onScan).not.toHaveBeenCalled()
            expect(mockToastError).not.toHaveBeenCalled()

            mockGetPhoto.mockResolvedValueOnce({ webPath: 'capacitor://localhost/_capacitor_file_/photo.jpg' })
            mockScanImage.mockResolvedValue({ data: PIX_CODE, cornerPoints: [] })
            await act(async () => fireEvent.click(photos))
            expect(onScan).toHaveBeenCalledWith(PIX_CODE)
        })

        it('a picker failure shows the generic error and pays nothing', async () => {
            mockGetPhoto.mockRejectedValueOnce(new Error('Unable to access photo library'))
            const onScan = renderScanner()
            await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Photos' })))
            expect(onScan).not.toHaveBeenCalled()
            expect(mockToastError).toHaveBeenCalledWith('Something went wrong. Please try again or contact support.')
        })

        it('a denied photo grant stays on screen with Open Settings and is not reported as a bug', async () => {
            ;(canOpenAppSettings as jest.Mock).mockReturnValue(true)
            mockGetPhoto.mockRejectedValueOnce(new Error('User denied access to photos'))
            mockCaptureException.mockClear()
            const onScan = renderScanner()
            await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Photos' })))
            expect(onScan).not.toHaveBeenCalled()
            expect(mockToastError).not.toHaveBeenCalled()
            expect(screen.getByTestId('qr-photo-message')).toHaveTextContent(
                'Peanut can’t open your photos. Allow Photos access in Settings.'
            )
            fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
            expect(openAppSettings).toHaveBeenCalledTimes(1)
            expect(mockCaptureException).not.toHaveBeenCalled()
        })
    })
})
