import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import ShareButton from '../index'
import { renderWithIntl } from '@/test-utils/intl'
import posthog from 'posthog-js'
import { captureShareEvent } from '@/utils/share-events.utils'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'

const mockToastInfo = jest.fn()
const mockToastError = jest.fn()

jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ info: mockToastInfo, error: mockToastError }),
}))

jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({ children, className, onClick, type }: ComponentProps<'button'>) => (
        <button type={type} className={className} onClick={onClick}>
            {children}
        </button>
    ),
}))

jest.mock('@/components/Global/Icons/Icon', () => ({
    Icon: () => null,
}))

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const mockNativeShare = jest.fn()
const mockNativeClipboardWrite = jest.fn().mockResolvedValue(undefined)
jest.mock('@capacitor/share', () => ({ Share: { share: (opts: unknown) => mockNativeShare(opts) } }))
jest.mock('@capacitor/clipboard', () => ({ Clipboard: { write: (opts: unknown) => mockNativeClipboardWrite(opts) } }))

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share')
const originalSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext')
const originalExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand')
let consoleErrorSpy: jest.SpyInstance

function restoreProperty(target: object, key: string, descriptor?: PropertyDescriptor) {
    if (descriptor) Object.defineProperty(target, key, descriptor)
    else delete (target as Record<string, unknown>)[key]
}

beforeEach(() => {
    jest.clearAllMocks()
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
})

afterEach(() => {
    consoleErrorSpy.mockRestore()
})

afterAll(() => {
    restoreProperty(navigator, 'clipboard', originalClipboard)
    restoreProperty(navigator, 'share', originalShare)
    restoreProperty(window, 'isSecureContext', originalSecureContext)
    restoreProperty(document, 'execCommand', originalExecCommand)
})

describe('ShareButton', () => {
    it('runs onClick on the tap, before the share, whatever the share then does', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
        })
        const order: string[] = []
        const onClick = jest.fn(() => order.push('click'))
        const onError = jest.fn(() => order.push('error'))

        renderWithIntl(
            <ShareButton url="https://peanut.me/receipt/1" onClick={onClick} onError={onError}>
                Share receipt
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share receipt' }))

        expect(onClick).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
        expect(order).toEqual(['click', 'error'])
    })

    it('does not report success when desktop clipboard copying fails', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
        })
        const onSuccess = jest.fn()
        const onError = jest.fn()

        renderWithIntl(
            <ShareButton
                generateText={() => Promise.resolve('Badge share text')}
                onSuccess={onSuccess}
                onError={onError}
            >
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
        expect(onSuccess).not.toHaveBeenCalled()
        expect(mockToastError).toHaveBeenCalledTimes(1)
    })

    it('does not report success when the legacy copy fallback returns false', async () => {
        Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false })
        Object.defineProperty(document, 'execCommand', {
            configurable: true,
            value: jest.fn().mockReturnValue(false),
        })
        const onSuccess = jest.fn()
        const onError = jest.fn()

        renderWithIntl(
            <ShareButton
                generateText={() => Promise.resolve('Badge share text')}
                onSuccess={onSuccess}
                onError={onError}
            >
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
        expect(onSuccess).not.toHaveBeenCalled()
        expect(mockToastError).toHaveBeenCalledTimes(1)
        expect(document.querySelector('textarea')).toBeNull()
    })

    it('reports success after desktop clipboard copying succeeds', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockResolvedValue(undefined) },
        })
        const onSuccess = jest.fn()

        renderWithIntl(
            <ShareButton generateText={() => Promise.resolve('Badge share text')} onSuccess={onSuccess}>
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        // no share sheet in this browser: only the clipboard carried it
        expect(onSuccess).toHaveBeenCalledWith('copy_link')
        expect(mockToastInfo).toHaveBeenCalledTimes(1)
        expect(mockToastError).not.toHaveBeenCalled()
    })

    it('reports the native_share channel when the web share sheet completes', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockResolvedValue(undefined) },
        })
        Object.defineProperty(navigator, 'share', { configurable: true, value: jest.fn().mockResolvedValue(undefined) })
        const onSuccess = jest.fn()

        renderWithIntl(
            <ShareButton url="https://peanut.me/invite?code=satoshi" onSuccess={onSuccess}>
                Share invite
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share invite' }))

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(onSuccess).toHaveBeenCalledWith('native_share')
    })

    // A cancelled share sheet after a successful copy is still an outcome: the
    // content is on the clipboard and the "copied" toast already showed, so
    // consumers capturing INVITE_LINK_SHARED on onSuccess must count it.
    it('reports success when the share sheet is cancelled after the copy landed', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockResolvedValue(undefined) },
        })
        const abort = new Error('cancelled')
        abort.name = 'AbortError'
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: jest.fn().mockRejectedValue(abort),
        })
        const onSuccess = jest.fn()
        const onError = jest.fn()

        renderWithIntl(
            <ShareButton
                generateText={() => Promise.resolve('Badge share text')}
                onSuccess={onSuccess}
                onError={onError}
            >
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        // the sheet was dismissed, so the copy is the only way it left
        expect(onSuccess).toHaveBeenCalledWith('copy_link')
        expect(onError).not.toHaveBeenCalled()
        expect(mockToastError).not.toHaveBeenCalled()
    })

    it('reports copy_link once when the copy landed and the sheet then fails', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockResolvedValue(undefined) },
        })
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: jest.fn().mockRejectedValue(new Error('share failed')),
        })
        const onSuccess = jest.fn()
        const onError = jest.fn()

        renderWithIntl(
            <ShareButton url="https://peanut.me/invite?code=satoshi" onSuccess={onSuccess} onError={onError}>
                Share invite
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share invite' }))

        await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('copy_link'))
        expect(onSuccess).toHaveBeenCalledTimes(1)
        expect(onError).not.toHaveBeenCalled()
        expect(mockToastError).not.toHaveBeenCalled()
    })

    it('reports native_share when the clipboard fails but the sheet completes', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
        })
        Object.defineProperty(document, 'execCommand', { configurable: true, value: jest.fn().mockReturnValue(false) })
        Object.defineProperty(navigator, 'share', { configurable: true, value: jest.fn().mockResolvedValue(undefined) })
        const onSuccess = jest.fn()

        renderWithIntl(
            <ShareButton url="https://peanut.me/invite?code=satoshi" onSuccess={onSuccess}>
                Share invite
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share invite' }))

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(onSuccess).toHaveBeenCalledWith('native_share')
    })

    // the reservation is opened inside the click, so a failure before the text
    // exists must still settle it — WebKit holds a pending write otherwise
    it('settles the reserved clipboard write when the share url cannot be generated', async () => {
        const write = jest.fn().mockReturnValue(new Promise(() => {}))
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { write, writeText: jest.fn() },
        })
        ;(globalThis as { ClipboardItem?: unknown }).ClipboardItem = class {
            constructor(public data: Record<string, Promise<Blob>>) {}
        }
        const onError = jest.fn()
        const onSuccess = jest.fn()

        renderWithIntl(
            <ShareButton
                generateUrl={() => Promise.reject(new Error('offline'))}
                onSuccess={onSuccess}
                onError={onError}
            >
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
        expect(onSuccess).not.toHaveBeenCalled()
        expect(mockToastError).toHaveBeenCalledTimes(1)

        const item = write.mock.calls[0][0][0] as { data: Record<string, Promise<Blob>> }
        await expect(item.data['text/plain']).rejects.toThrow()

        delete (globalThis as { ClipboardItem?: unknown }).ClipboardItem
    })

    // a copy that lands only after the sheet failed still
    // hands the user the link, so it records the share and is no error
    describe('when the first copy fails and the share sheet errors', () => {
        function renderInviteShare(writeText: jest.Mock) {
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
            Object.defineProperty(document, 'execCommand', {
                configurable: true,
                value: jest.fn().mockReturnValue(false),
            })
            Object.defineProperty(navigator, 'share', {
                configurable: true,
                value: jest.fn().mockRejectedValue(new Error('share failed')),
            })
            const onError = jest.fn()
            renderWithIntl(
                <ShareButton
                    url="https://peanut.me/invite?code=satoshi"
                    onSuccess={(channel) => captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, { channel })}
                    onError={onError}
                >
                    Share invite
                </ShareButton>
            )
            fireEvent.click(screen.getByRole('button', { name: 'Share invite' }))
            return onError
        }

        it('records one copy_link share when the fallback copy lands', async () => {
            const writeText = jest.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined)
            const onError = renderInviteShare(writeText)

            await waitFor(() => expect(posthog.capture).toHaveBeenCalledTimes(1))
            expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_LINK_SHARED, { channel: 'copy_link' })
            expect(writeText).toHaveBeenCalledTimes(2)
            expect(onError).not.toHaveBeenCalled()
            expect(mockToastInfo).toHaveBeenCalledTimes(1)
            expect(mockToastError).not.toHaveBeenCalled()
        })

        it('reports the error and records no share when the fallback copy fails too', async () => {
            const onError = renderInviteShare(jest.fn().mockRejectedValue(new Error('denied')))

            await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
            expect(posthog.capture).not.toHaveBeenCalled()
            expect(mockToastError).toHaveBeenCalledTimes(1)
        })
    })

    it('stays quiet when the share sheet is cancelled and nothing was copied', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
        })
        Object.defineProperty(document, 'execCommand', {
            configurable: true,
            value: jest.fn().mockReturnValue(false),
        })
        const abort = new Error('cancelled')
        abort.name = 'AbortError'
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: jest.fn().mockRejectedValue(abort),
        })
        const onSuccess = jest.fn()
        const onError = jest.fn()

        renderWithIntl(
            <ShareButton
                generateText={() => Promise.resolve('Badge share text')}
                onSuccess={onSuccess}
                onError={onError}
            >
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        // cancellation is not an error — but with no copy there is no success either
        await waitFor(() => expect(navigator.share).toHaveBeenCalledTimes(1))
        expect(onSuccess).not.toHaveBeenCalled()
        expect(onError).not.toHaveBeenCalled()
    })
})

// TASK-23176: the share sheet needs the click's user activation, so it must
// open before the clipboard write settles, and on native it goes through the
// share plugin because android's webview has no navigator.share
describe('ShareButton share sheet', () => {
    afterEach(() => {
        delete (globalThis as { ClipboardItem?: unknown }).ClipboardItem
        delete (window as { Capacitor?: unknown }).Capacitor
    })

    it('opens the web share sheet without waiting for the clipboard write', async () => {
        // a write that never settles: the old code awaited it before sharing
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { write: jest.fn().mockReturnValue(new Promise(() => {})), writeText: jest.fn() },
        })
        ;(globalThis as { ClipboardItem?: unknown }).ClipboardItem = class {
            constructor(public data: Record<string, Promise<Blob>>) {}
        }
        const share = jest.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'share', { configurable: true, value: share })

        renderWithIntl(
            <ShareButton title="" generateText={() => Promise.resolve('Badge share text')}>
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        await waitFor(() => expect(share).toHaveBeenCalledWith({ title: '', text: 'Badge share text' }))
    })

    it('uses the native share plugin inside the app', async () => {
        ;(window as { Capacitor?: unknown }).Capacitor = {
            isNativePlatform: () => true,
            isPluginAvailable: (name: string) => name === 'Share',
        }
        mockNativeShare.mockResolvedValue({})
        Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
        const onSuccess = jest.fn()

        renderWithIntl(
            <ShareButton title="" generateText={() => Promise.resolve('Badge share text')} onSuccess={onSuccess}>
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(onSuccess).toHaveBeenCalledWith('native_share')
        expect(mockNativeShare).toHaveBeenCalledWith({ title: '', text: 'Badge share text' })
        expect(mockNativeClipboardWrite).toHaveBeenCalledWith({ string: 'Badge share text' })
    })

    it('treats a dismissed native share sheet as a cancel, not an error', async () => {
        ;(window as { Capacitor?: unknown }).Capacitor = {
            isNativePlatform: () => true,
            isPluginAvailable: (name: string) => name === 'Share',
        }
        mockNativeShare.mockRejectedValue(new Error('Share canceled'))
        const onSuccess = jest.fn()
        const onError = jest.fn()

        renderWithIntl(
            <ShareButton
                generateText={() => Promise.resolve('Badge share text')}
                onSuccess={onSuccess}
                onError={onError}
            >
                Share badge
            </ShareButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Share badge' }))

        await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('copy_link'))
        expect(mockNativeShare).toHaveBeenCalledTimes(1)
        expect(onError).not.toHaveBeenCalled()
        expect(mockToastError).not.toHaveBeenCalled()
    })

    it('ignores a second click while a web share sheet is still open, then allows sharing again once it closes', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: jest.fn().mockResolvedValue(undefined) },
        })
        let finishShare: (() => void) | undefined
        const share = jest
            .fn()
            .mockImplementationOnce(
                () =>
                    new Promise<void>((resolve) => {
                        finishShare = resolve
                    })
            )
            .mockResolvedValueOnce(undefined)
        Object.defineProperty(navigator, 'share', { configurable: true, value: share })
        const onSuccess = jest.fn()

        renderWithIntl(
            <ShareButton url="https://peanut.me/invite?code=satoshi" onSuccess={onSuccess}>
                Share invite
            </ShareButton>
        )
        const button = screen.getByRole('button', { name: 'Share invite' })
        fireEvent.click(button)
        fireEvent.click(button)

        await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
        expect(mockToastInfo).toHaveBeenCalledTimes(1)

        finishShare?.()
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))

        fireEvent.click(button)
        await waitFor(() => expect(share).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(2))
    })

    it('ignores a second click while a native share sheet is still open', async () => {
        ;(window as { Capacitor?: unknown }).Capacitor = {
            isNativePlatform: () => true,
            isPluginAvailable: (name: string) => name === 'Share',
        }
        let finishNativeShare: ((value: unknown) => void) | undefined
        mockNativeShare
            .mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finishNativeShare = resolve
                    })
            )
            .mockResolvedValueOnce({})
        const onSuccess = jest.fn()

        renderWithIntl(
            <ShareButton url="https://peanut.me/invite?code=satoshi" onSuccess={onSuccess}>
                Share invite
            </ShareButton>
        )
        const button = screen.getByRole('button', { name: 'Share invite' })
        fireEvent.click(button)
        fireEvent.click(button)

        await waitFor(() => expect(mockNativeShare).toHaveBeenCalledTimes(1))
        expect(mockNativeClipboardWrite).toHaveBeenCalledTimes(1)

        finishNativeShare?.({})
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))

        fireEvent.click(button)
        await waitFor(() => expect(mockNativeShare).toHaveBeenCalledTimes(2))
    })

    it('releases the native share guard after the app backgrounds and returns so a dropped activityResult never deadlocks the button', async () => {
        ;(window as { Capacitor?: unknown }).Capacitor = {
            isNativePlatform: () => true,
            isPluginAvailable: (name: string) => name === 'Share',
        }
        // first native share hangs forever (simulates android singleTask dropping activityResult)
        mockNativeShare.mockImplementationOnce(() => new Promise(() => {})).mockResolvedValueOnce({})
        const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState')
        const setVisibility = (state: DocumentVisibilityState) => {
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
            document.dispatchEvent(new Event('visibilitychange'))
        }

        try {
            setVisibility('visible')
            const onSuccess = jest.fn()
            renderWithIntl(
                <ShareButton url="https://peanut.me/invite?code=satoshi" onSuccess={onSuccess}>
                    Share invite
                </ShareButton>
            )
            const button = screen.getByRole('button', { name: 'Share invite' })

            fireEvent.click(button)
            await waitFor(() => expect(mockNativeShare).toHaveBeenCalledTimes(1))

            // still blocked before the app hides and resumes
            fireEvent.click(button)
            expect(mockNativeShare).toHaveBeenCalledTimes(1)

            // user shares in another app and returns to peanut
            setVisibility('hidden')
            setVisibility('visible')

            fireEvent.click(button)
            await waitFor(() => expect(mockNativeShare).toHaveBeenCalledTimes(2))
            await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('native_share'))
        } finally {
            restoreProperty(document, 'visibilityState', originalVisibility)
        }
    })
})
