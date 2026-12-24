import { act, renderHook, waitFor } from '@testing-library/react'
import { toBlob } from 'html-to-image'
import { isAndroidNativeBridge, isCapacitor } from '@/utils/capacitor'
import { downloadStatement, saveStatement } from '@/features/statements/statementDownload.utils'
import { useWrappedExport } from '../useWrappedExport'

jest.mock('html-to-image', () => ({ toBlob: jest.fn() }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: jest.fn(), isAndroidNativeBridge: jest.fn() }))
jest.mock('@/utils/sentry-lazy', () => ({ captureException: jest.fn() }))
jest.mock('@/features/statements/statementDownload.utils', () => ({
    saveStatement: jest.fn(),
    downloadStatement: jest.fn(),
}))

const mockToBlob = toBlob as jest.MockedFunction<typeof toBlob>
const mockIsCapacitor = isCapacitor as jest.MockedFunction<typeof isCapacitor>
const mockIsAndroid = isAndroidNativeBridge as jest.MockedFunction<typeof isAndroidNativeBridge>
const mockSave = saveStatement as jest.MockedFunction<typeof saveStatement>
const mockDownload = downloadStatement as jest.MockedFunction<typeof downloadStatement>

const TITLE = 'Peanut Wrapped 2026'

function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

function posterNode(): HTMLElement {
    const node = document.createElement('div')
    Object.defineProperty(node, 'offsetWidth', { value: 360 })
    Object.defineProperty(node, 'offsetHeight', { value: 640 })
    return node
}

function abortError() {
    const error = new Error('Share canceled')
    error.name = 'AbortError'
    return error
}

function setup(node: HTMLElement | null = posterNode()) {
    const ref = { current: node }
    return renderHook(({ posterKey }) => useWrappedExport(ref, posterKey, TITLE), {
        initialProps: { posterKey: 'en' },
    })
}

let share: jest.Mock
let canShare: jest.Mock

beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, 'error').mockImplementation(() => {})
    mockIsCapacitor.mockReturnValue(false)
    mockIsAndroid.mockReturnValue(false)
    mockToBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
    share = jest.fn().mockResolvedValue(undefined)
    canShare = jest.fn().mockReturnValue(true)
    Object.assign(navigator, { share, canShare })
})

afterEach(() => {
    Object.assign(navigator, { share: undefined, canShare: undefined })
    delete (window as { Capacitor?: unknown }).Capacitor
    jest.restoreAllMocks()
})

describe('useWrappedExport: render', () => {
    it('renders a 1080 × 1920 PNG on mount and shares nothing on its own', async () => {
        const { result } = setup()
        expect(result.current).toMatchObject({ busy: true, status: 'idle' })

        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.busy).toBe(false)
        expect(mockToBlob).toHaveBeenLastCalledWith(
            expect.any(HTMLElement),
            expect.objectContaining({
                width: 1080,
                height: 1920,
                pixelRatio: 1,
                style: expect.objectContaining({ transform: 'scale(3)', width: '360px', height: '640px' }),
            })
        )
        expect(share).not.toHaveBeenCalled()
        expect(mockDownload).not.toHaveBeenCalled()
    })

    it('fails when the capture throws, and retry renders again', async () => {
        mockToBlob.mockRejectedValueOnce(new Error('canvas tainted'))
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('error'))
        expect(result.current.busy).toBe(false)

        // no PNG yet: share does nothing
        act(() => result.current.share())
        expect(share).not.toHaveBeenCalled()

        act(() => result.current.retry())
        await waitFor(() => expect(result.current.status).toBe('ready'))
    })

    it('fails when the poster is not mounted', async () => {
        const { result } = setup(null)
        await waitFor(() => expect(result.current.status).toBe('error'))
        expect(mockToBlob).not.toHaveBeenCalled()
    })

    it('fails when the poster has no layout size', async () => {
        const { result } = setup(document.createElement('div'))
        await waitFor(() => expect(result.current.status).toBe('error'))
        expect(mockToBlob).not.toHaveBeenCalled()
    })

    it('drops a render that finishes after the key changed', async () => {
        const stale = deferred<Blob | null>()
        let gated = true
        let label = 'old'
        mockToBlob.mockImplementation(() =>
            gated ? stale.promise : Promise.resolve(new Blob([label], { type: 'image/png' }))
        )
        const { result, rerender } = setup()
        await waitFor(() => expect(mockToBlob).toHaveBeenCalledTimes(1))

        gated = false
        label = 'current'
        rerender({ posterKey: 'es' })
        await waitFor(() => expect(result.current.status).toBe('ready'))

        // the first run finishes last, with its own PNG
        label = 'old'
        await act(async () => stale.resolve(new Blob(['old'], { type: 'image/png' })))
        await waitFor(() => expect(mockToBlob).toHaveBeenCalledTimes(4))
        await act(async () => {})
        expect(result.current).toMatchObject({ status: 'ready', busy: false })

        act(() => result.current.share())
        const shared = share.mock.calls[0][0].files[0] as File
        expect(shared.size).toBe('current'.length)
    })

    it('drops a render failure that ends after the key changed', async () => {
        const stale = deferred<Blob | null>()
        mockToBlob.mockReturnValueOnce(stale.promise)
        const { result, rerender } = setup()
        await waitFor(() => expect(mockToBlob).toHaveBeenCalledTimes(1))

        rerender({ posterKey: 'es' })
        await waitFor(() => expect(result.current.status).toBe('ready'))
        await act(async () => stale.reject(new Error('late failure')))
        await act(async () => {})
        expect(result.current.status).toBe('ready')
    })
})

describe('useWrappedExport: web share', () => {
    it('shares only the image file, inside the tap', async () => {
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.canShare).toBe(true)

        act(() => result.current.share())
        // called synchronously within the tap, before any await
        expect(share).toHaveBeenCalledTimes(1)
        const data = share.mock.calls[0][0]
        expect(Object.keys(data).sort()).toEqual(['files', 'title'])
        expect(data.title).toBe(TITLE)
        expect(data.files).toHaveLength(1)
        expect(data.files[0]).toMatchObject({ name: 'peanut-wrapped-2026.png', type: 'image/png' })

        await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', busy: false }))
        expect(result.current.busy).toBe(false)
    })

    it('keeps the state when the share sheet is dismissed', async () => {
        share.mockRejectedValueOnce(abortError())
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))

        act(() => result.current.share())
        await waitFor(() => expect(result.current.busy).toBe(false))
        expect(result.current.status).toBe('ready')
    })

    it('fails when the share fails, keeps the PNG, and can share again', async () => {
        share.mockRejectedValueOnce(new Error('NotAllowedError'))
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))

        act(() => result.current.share())
        await waitFor(() => expect(result.current.status).toBe('error'))
        expect(result.current.canShare).toBe(true)

        act(() => result.current.share())
        await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', busy: false }))
        expect(share).toHaveBeenCalledTimes(2)
    })

    it('ignores a second tap while the sheet is open', async () => {
        const open = deferred<void>()
        share.mockReturnValueOnce(open.promise)
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))

        act(() => result.current.share())
        expect(result.current.busy).toBe(true)
        act(() => result.current.share())
        expect(share).toHaveBeenCalledTimes(1)

        await act(async () => open.resolve())
        await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', busy: false }))
    })

    it('drops a share result that ends after the key changed', async () => {
        const open = deferred<void>()
        share.mockReturnValueOnce(open.promise)
        const { result, rerender } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))

        act(() => result.current.share())
        rerender({ posterKey: 'es' })
        await act(async () => open.resolve())
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.busy).toBe(false)
    })

    it('hides Share where the browser cannot share files', async () => {
        canShare.mockReturnValue(false)
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.canShare).toBe(false)
        expect(result.current.canSave).toBe(true)
    })

    it('hides Share where the browser has no share sheet', async () => {
        Object.assign(navigator, { share: undefined, canShare: undefined })
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.canShare).toBe(false)
    })
})

describe('useWrappedExport: save', () => {
    it('saves the PNG with the neutral file name', async () => {
        mockDownload.mockResolvedValue('saved')
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))

        act(() => result.current.save())
        expect(mockDownload).toHaveBeenCalledWith({
            blob: expect.any(File),
            fileName: 'peanut-wrapped-2026.png',
            byYear: false,
        })
        await waitFor(() => expect(result.current.status).toBe('saved'))
    })

    it('keeps the state when the save sheet is dismissed', async () => {
        mockDownload.mockResolvedValue('cancelled')
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))

        act(() => result.current.save())
        await waitFor(() => expect(result.current.busy).toBe(false))
        expect(result.current.status).toBe('ready')
    })

    it('fails when the save fails', async () => {
        mockDownload.mockRejectedValue(new Error('disk full'))
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))

        act(() => result.current.save())
        await waitFor(() => expect(result.current.status).toBe('error'))
    })
})

describe('useWrappedExport: app', () => {
    function nativePlugins(available: string[]) {
        ;(window as { Capacitor?: unknown }).Capacitor = {
            isPluginAvailable: (name: string) => available.includes(name),
        }
    }

    it('shares through the native share sheet', async () => {
        mockIsCapacitor.mockReturnValue(true)
        nativePlugins(['Filesystem', 'Share'])
        mockSave.mockResolvedValue('saved')
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.canShare).toBe(true)

        act(() => result.current.share())
        expect(mockSave).toHaveBeenCalledWith({
            blob: expect.any(File),
            fileName: 'peanut-wrapped-2026.png',
            byYear: false,
        })
        expect(share).not.toHaveBeenCalled()
        await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', busy: false }))
    })

    it('keeps the state when the native sheet is dismissed', async () => {
        mockIsCapacitor.mockReturnValue(true)
        nativePlugins(['Filesystem', 'Share'])
        mockSave.mockResolvedValue('cancelled')
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))

        act(() => result.current.share())
        await waitFor(() => expect(result.current.busy).toBe(false))
        expect(result.current.status).toBe('ready')
    })

    it('offers Save on Android, which writes to Documents', async () => {
        mockIsCapacitor.mockReturnValue(true)
        mockIsAndroid.mockReturnValue(true)
        nativePlugins(['Filesystem', 'Share'])
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.canSave).toBe(true)
    })

    it('hides Save on iOS, where it would open the same sheet as Share', async () => {
        mockIsCapacitor.mockReturnValue(true)
        nativePlugins(['Filesystem', 'Share'])
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.canSave).toBe(false)
        expect(result.current.canShare).toBe(true)
    })

    it('hides Share on an old binary without the plugins or a web share sheet', async () => {
        mockIsCapacitor.mockReturnValue(true)
        nativePlugins([])
        Object.assign(navigator, { share: undefined, canShare: undefined })
        const { result } = setup()
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.canShare).toBe(false)
    })
})
