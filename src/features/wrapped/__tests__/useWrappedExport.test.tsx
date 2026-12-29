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

const TEXT = 'My 2026 on Peanut: Party starter. Join me: https://peanut.me/invite?code=ana'
const onTextShared = jest.fn()

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)'
const browser = (userAgent: string, maxTouchPoints = 0) => {
    jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: maxTouchPoints })
}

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
    return renderHook(({ posterKey }) => useWrappedExport(ref, posterKey, TEXT, onTextShared), {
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
    Reflect.deleteProperty(navigator, 'maxTouchPoints')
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

it.each([
    ['Android Chrome', `${ANDROID} Chrome/143.0.0.0 Mobile Safari/537.36`],
    ['desktop Chrome', `${MAC}/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36`],
])('shares the picture with the text on %s, inside the tap', async (_, userAgent) => {
    browser(userAgent)
    const { result } = await ready()
    expect(result.current).toMatchObject({ canShare: true, withText: true })

    act(() => result.current.share())
    expect(share).toHaveBeenCalledTimes(1)
    const data = share.mock.calls[0][0]
    expect(Object.keys(data).sort()).toEqual(['files', 'text'])
    expect(data.text).toBe(TEXT)
    expect(data.files).toHaveLength(1)
    expect(data.files[0]).toMatchObject({ name: 'peanut-wrapped-2026.png', type: 'image/png' })

    await settled(result)
    expect(onTextShared).toHaveBeenCalledTimes(1)
})

it.each([
    ['iPhone Safari', `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, 5],
    ['iPhone Chrome', `${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`, 5],
    ['iPad Safari', `${MAC}/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15`, 5],
    ['Mac Safari', `${MAC}/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15`, 0],
])('shares only the picture on %s, without a title', async (_, userAgent, touchPoints) => {
    browser(userAgent, touchPoints)
    const { result } = await ready()
    expect(result.current).toMatchObject({ canShare: true, withText: false })

    act(() => result.current.share())
    expect(Object.keys(share.mock.calls[0][0])).toEqual(['files'])
    await settled(result)
    expect(onTextShared).not.toHaveBeenCalled()
})

it('shares only the picture when the browser takes no text beside a file', async () => {
    canShare.mockImplementation((data: ShareData) => !data.text)
    const { result } = await ready()
    expect(result.current).toMatchObject({ canShare: true, withText: false })
    act(() => result.current.share())
    expect(Object.keys(share.mock.calls[0][0])).toEqual(['files'])
    await settled(result)
})

it('handles share dismissal', async () => {
    share.mockRejectedValueOnce(new DOMException('Canceled', 'AbortError'))
    const { result } = await ready()

    act(() => result.current.share())
    await settled(result)
    expect(onTextShared).not.toHaveBeenCalled()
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
    expect(mockSave).toHaveBeenCalledWith(expectedFile, undefined)
    expect(share).not.toHaveBeenCalled()
    expect(onTextShared).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ status: 'ready', withText: false, busy: false })
})

it.each([
    ['saved', 1],
    ['cancelled', 0],
] as const)('sends the text with the picture through the Android share sheet (%s)', async (outcome, count) => {
    native(true)
    mockSave.mockResolvedValue(outcome)
    const { result } = await ready()
    expect(result.current).toMatchObject({ canShare: true, withText: true })
    await act(async () => result.current.share())
    expect(mockSave).toHaveBeenCalledWith(expectedFile, TEXT)
    expect(onTextShared).toHaveBeenCalledTimes(count)
})

it('hides unavailable actions on older binaries', async () => {
    native(false, [])
    Object.assign(navigator, { share: undefined, canShare: undefined })
    const { result } = await ready()
    expect(result.current).toMatchObject({ canShare: false, canSave: false, withText: false })
})
