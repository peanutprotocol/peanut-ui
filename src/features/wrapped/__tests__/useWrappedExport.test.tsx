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

const mockToBlob = jest.mocked(toBlob)
const mockIsCapacitor = jest.mocked(isCapacitor)
const mockIsAndroid = jest.mocked(isAndroidNativeBridge)
const mockSave = jest.mocked(saveStatement)
const mockDownload = jest.mocked(downloadStatement)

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

function setup(node: HTMLElement | null = posterNode()) {
    const ref = { current: node }
    return renderHook(({ posterKey }) => useWrappedExport(ref, posterKey, TITLE), {
        initialProps: { posterKey: 'en' },
    })
}

const settled = (result: ReturnType<typeof setup>['result'], status = 'ready') =>
    waitFor(() => expect(result.current).toMatchObject({ status, busy: false }))

async function ready() {
    const view = setup()
    await settled(view.result)
    return view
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

it('renders a story PNG without sharing', async () => {
    const { result } = setup()
    expect(result.current).toMatchObject({ busy: true, status: 'idle' })

    await settled(result)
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

it('retries a failed capture', async () => {
    mockToBlob.mockRejectedValueOnce(new Error('canvas tainted'))
    const { result } = setup()
    await settled(result, 'error')

    act(() => result.current.share())
    expect(share).not.toHaveBeenCalled()

    act(() => result.current.retry())
    await settled(result)
})

it.each([null, document.createElement('div')])('rejects a missing or unmeasurable poster %p', async (node) => {
    const { result } = setup(node)
    await settled(result, 'error')
    expect(mockToBlob).not.toHaveBeenCalled()
})

it('ignores stale renders', async () => {
    const stale = deferred<Blob | null>()
    const image = (label: string) => new Blob([label], { type: 'image/png' })
    mockToBlob
        .mockReturnValueOnce(stale.promise)
        .mockResolvedValueOnce(image('current'))
        .mockResolvedValueOnce(image('current'))
        .mockResolvedValueOnce(image('old'))
    const { result, rerender } = setup()
    await waitFor(() => expect(mockToBlob).toHaveBeenCalledTimes(1))

    rerender({ posterKey: 'es' })
    await settled(result)

    // the first run finishes last, with its own PNG
    await act(async () => stale.resolve(image('old')))
    await waitFor(() => expect(mockToBlob).toHaveBeenCalledTimes(4))
    await act(async () => {})
    expect(result.current).toMatchObject({ status: 'ready', busy: false })

    act(() => result.current.share())
    const shared = share.mock.calls[0][0].files[0] as File
    expect(shared.size).toBe('current'.length)
})

it('rejects saved callbacks after editing the preview, including a return to the same design', async () => {
    const { result, rerender } = await ready()
    const original = result.current
    for (const posterKey of ['es', 'en']) {
        rerender({ posterKey })
        expect(result.current).toMatchObject({ busy: true, status: 'idle' })
        act(() => original.share())
        await settled(result)
        act(() => {
            original.share()
            original.save()
        })
        expect(share).not.toHaveBeenCalled()
        expect(mockDownload).not.toHaveBeenCalled()
    }
    act(() => result.current.share())
    expect(share).toHaveBeenCalledTimes(1)
    await settled(result)
})

it('ignores stale render failures', async () => {
    const stale = deferred<Blob | null>()
    mockToBlob.mockReturnValueOnce(stale.promise)
    const { result, rerender } = setup()
    await waitFor(() => expect(mockToBlob).toHaveBeenCalledTimes(1))

    rerender({ posterKey: 'es' })
    await settled(result)
    await act(async () => stale.reject(new Error('late failure')))
    await act(async () => {})
    expect(result.current.status).toBe('ready')
})

it('shares only the image file, inside the tap', async () => {
    const { result } = await ready()
    expect(result.current.canShare).toBe(true)

    act(() => result.current.share())
    expect(share).toHaveBeenCalledTimes(1)
    const data = share.mock.calls[0][0]
    expect(Object.keys(data).sort()).toEqual(['files', 'title'])
    expect(data.title).toBe(TITLE)
    expect(data.files).toHaveLength(1)
    expect(data.files[0]).toMatchObject({ name: 'peanut-wrapped-2026.png', type: 'image/png' })

    await settled(result)
})

it('handles share dismissal', async () => {
    share.mockRejectedValueOnce(new DOMException('Canceled', 'AbortError'))
    const { result } = await ready()

    act(() => result.current.share())
    await settled(result)
})

it('reuses the PNG after a failed share', async () => {
    share.mockRejectedValueOnce(new Error('NotAllowedError'))
    const { result } = await ready()

    act(() => result.current.share())
    await settled(result, 'error')
    expect(result.current.canShare).toBe(true)

    act(() => result.current.share())
    await settled(result)
    expect(share).toHaveBeenCalledTimes(2)
})

it('ignores a second tap while the sheet is open', async () => {
    const open = deferred<void>()
    share.mockReturnValueOnce(open.promise)
    const { result } = await ready()

    act(() => result.current.share())
    expect(result.current.busy).toBe(true)
    act(() => result.current.share())
    expect(share).toHaveBeenCalledTimes(1)

    await act(async () => open.resolve())
    await settled(result)
})

it('drops a share result that ends after the key changed', async () => {
    const open = deferred<void>()
    share.mockReturnValueOnce(open.promise)
    const { result, rerender } = await ready()

    act(() => result.current.share())
    rerender({ posterKey: 'es' })
    await act(async () => open.resolve())
    await settled(result)
})

it.each([true, false])('keeps web save without file sharing (share API present: %s)', async (available) => {
    canShare.mockReturnValue(false)
    if (!available) Object.assign(navigator, { share: undefined, canShare: undefined })
    const { result } = await ready()
    expect(result.current).toMatchObject({ canShare: false, canSave: true })
})

const expectedFile = { blob: expect.any(File), fileName: 'peanut-wrapped-2026.png', byYear: false }

function native(android: boolean, plugins = ['Filesystem', 'Share']) {
    mockIsCapacitor.mockReturnValue(true)
    mockIsAndroid.mockReturnValue(android)
    Object.assign(window, { Capacitor: { isPluginAvailable: (name: string) => plugins.includes(name) } })
}

it.each([
    ['web', 'saved', 'saved'],
    ['web', 'cancelled', 'ready'],
    ['android', 'documents', 'saved'],
    ['android', 'saved', 'ready'],
    ['android', 'cancelled', 'ready'],
] as const)('on %s, download result %s leaves the poster %s', async (platform, outcome, status) => {
    if (platform === 'android') native(true)
    mockDownload.mockResolvedValue(outcome)
    const { result } = await ready()
    expect(result.current.canSave).toBe(true)
    await act(async () => result.current.save())
    expect(mockDownload).toHaveBeenCalledWith(expectedFile)
    expect(result.current.status).toBe(status)
})

it('surfaces a failed save', async () => {
    mockDownload.mockRejectedValue(new Error('disk full'))
    const { result } = await ready()
    await act(async () => result.current.save())
    expect(result.current.status).toBe('error')
})

it.each(['saved', 'cancelled'] as const)('uses the native share sheet on iOS (%s)', async (outcome) => {
    native(false)
    mockSave.mockResolvedValue(outcome)
    const { result } = await ready()
    expect(result.current).toMatchObject({ canSave: false, canShare: true })
    await act(async () => result.current.share())
    expect(mockSave).toHaveBeenCalledWith(expectedFile)
    expect(share).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ status: 'ready', busy: false })
})

it('hides unavailable actions on older binaries', async () => {
    native(false, [])
    Object.assign(navigator, { share: undefined, canShare: undefined })
    const { result } = await ready()
    expect(result.current).toMatchObject({ canShare: false, canSave: false })
})
