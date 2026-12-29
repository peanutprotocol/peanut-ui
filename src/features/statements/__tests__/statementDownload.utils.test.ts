jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import {
    downloadFailure,
    downloadStatement,
    prepareStatement,
    prepareStatementWithBusyRetry,
    saveStatement,
} from '../statementDownload.utils'
import { serverFetch } from '@/utils/api-fetch'
import { isAndroidNativeBridge, isCapacitor } from '@/utils/capacitor'
import { saveToDocuments } from '@/utils/native-file.utils'
import { CapacitorHttp } from '@capacitor/core'
import { Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { downloadBlob } from '@/components/Card/share-asset/captureShareAsset'

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: jest.fn(), isAndroidNativeBridge: jest.fn() }))
// the Documents write itself is covered in native-file.utils.test.ts
jest.mock('@/utils/native-file.utils', () => ({ saveToDocuments: jest.fn() }))
const mockAuthHeaders = jest.fn((): Record<string, string> => ({ Authorization: 'Bearer owner-token' }))
jest.mock('@/utils/auth-token', () => ({
    authReady: jest.fn().mockResolvedValue(undefined),
    getAuthHeaders: () => mockAuthHeaders(),
}))
jest.mock('@/constants/general.consts', () => ({ PEANUT_API_URL: 'https://api.example.test' }))
jest.mock('@capacitor/core', () => ({ CapacitorHttp: { request: jest.fn() } }))
jest.mock('@capacitor/filesystem', () => ({
    Directory: { Cache: 'CACHE' },
    Filesystem: { writeFile: jest.fn(), rmdir: jest.fn(), readdir: jest.fn() },
}))
jest.mock('@capacitor/share', () => ({ Share: { share: jest.fn() } }))
jest.mock('@/components/Card/share-asset/captureShareAsset', () => ({ downloadBlob: jest.fn() }))
const fetchMock = serverFetch as jest.Mock
const native = isCapacitor as jest.Mock
const android = isAndroidNativeBridge as jest.Mock
const toDocuments = saveToDocuments as jest.Mock
/** An app binary with (or without) the Filesystem and Share plugins. */
const appShipsFilePlugins = (available: boolean) => {
    window.Capacitor = { getPlatform: () => 'android', isPluginAvailable: () => available }
}

const queryOf = (url: string) => new URLSearchParams(url.split('?')[1])

const fileResponse = (type: string, disposition: string | null = null) => ({
    ok: true,
    headers: { get: (name: string) => (name === 'content-type' ? type : disposition) },
    blob: async () => new Blob(['file'], { type }),
})
const pdfResponse = (disposition: string | null = null) => fileResponse('application/pdf', disposition)

beforeEach(() => {
    jest.clearAllMocks()
    native.mockReturnValue(false)
    android.mockReturnValue(false)
    toDocuments.mockResolvedValue('saved')
    delete window.Capacitor
    ;(Filesystem.readdir as jest.Mock).mockRejectedValue(new Error('Directory does not exist'))
    ;(Filesystem.writeFile as jest.Mock).mockResolvedValue({ uri: 'file:///cache/statements/activity.csv' })
    ;(Filesystem.rmdir as jest.Mock).mockResolvedValue(undefined)
    ;(Share.share as jest.Mock).mockResolvedValue({})
})

describe('statement downloads', () => {
    it('asks the export endpoint for the format, period, locale and time zone', async () => {
        fetchMock.mockResolvedValue(fileResponse('text/csv; charset=utf-8'))
        const file = await prepareStatement({
            format: 'csv',
            locale: 'pt-BR',
            fromIso: '2026-08-01T00:00:00.000Z',
            toIso: '2026-08-31T23:59:59.999Z',
        })
        // no Content-Disposition: the file falls back to the API's own name family
        expect(file.fileName).toBe('peanut-activity.csv')

        const [url] = fetchMock.mock.calls[0]
        expect(url.split('?')[0]).toBe('/users/history/export')
        const query = queryOf(url)
        expect(query.get('format')).toBe('csv')
        expect(query.get('locale')).toBe('pt-BR')
        expect(query.get('timeZone')).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
        expect(query.get('from')).toBe('2026-08-01T00:00:00.000Z')
        // `to` is exclusive on the API: the end of the last day plus 1 ms
        expect(query.get('to')).toBe('2026-09-01T00:00:00.000Z')
    })

    it('sends no bounds for all time', async () => {
        fetchMock.mockResolvedValue(pdfResponse())
        await prepareStatement({ format: 'pdf', locale: 'en' })
        const query = queryOf(fetchMock.mock.calls[0][0])
        expect(query.has('from')).toBe(false)
        expect(query.has('to')).toBe(false)
    })

    it('fetches private bytes through the authenticated client with telemetry redacted', async () => {
        fetchMock.mockResolvedValue(pdfResponse('attachment; filename="activity.pdf"'))
        const prepared = await prepareStatement({ format: 'pdf', locale: 'en' })
        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringContaining('format=pdf&timeZone='),
            expect.objectContaining({ redactTelemetry: true, cache: 'no-store' })
        )
        expect(prepared.fileName).toBe('activity.pdf')
        expect(downloadBlob).not.toHaveBeenCalled()
        expect(await saveStatement(prepared)).toBe('saved')
        expect(downloadBlob).toHaveBeenCalledWith(prepared.blob, 'activity.pdf')
    })

    // the API accepts exactly these four values, so each one must reach it unchanged
    it.each(['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const)(
        'asks for the file in %s on the web and on native',
        async (locale) => {
            fetchMock.mockResolvedValue(pdfResponse())
            await prepareStatement({ format: 'pdf', locale })
            expect(queryOf(fetchMock.mock.calls[0][0]).get('locale')).toBe(locale)

            native.mockReturnValue(true)
            ;(CapacitorHttp.request as jest.Mock).mockResolvedValue({ status: 200, data: btoa('%PDF'), headers: {} })
            await prepareStatement({ format: 'pdf', locale })
            expect(queryOf((CapacitorHttp.request as jest.Mock).mock.calls[0][0].url).get('locale')).toBe(locale)
        }
    )

    it('takes a zip from the web API as a statement of one file per year, whatever the format', async () => {
        fetchMock.mockResolvedValue(
            fileResponse('application/zip', 'attachment; filename="peanut-activity_2025-03-01_2026-02-28.zip"')
        )
        const file = await prepareStatement({ format: 'pdf', locale: 'en' })
        expect(file.byYear).toBe(true)
        expect(file.fileName).toBe('peanut-activity_2025-03-01_2026-02-28.zip')
        expect(file.blob.type).toBe('application/zip')
        // the zip is saved as the one file it is
        expect(await saveStatement(file)).toBe('saved')
        expect(downloadBlob).toHaveBeenCalledWith(file.blob, 'peanut-activity_2025-03-01_2026-02-28.zip')

        // a plain file is not one
        fetchMock.mockResolvedValue(pdfResponse())
        expect((await prepareStatement({ format: 'pdf', locale: 'en' })).byYear).toBe(false)
    })

    it('names a zip that came without a name as a zip', async () => {
        fetchMock.mockResolvedValue(fileResponse('application/zip'))
        expect((await prepareStatement({ format: 'xlsx', locale: 'en' })).fileName).toBe('peanut-activity.zip')
    })

    it.each(['Content-Type', 'content-type'])(
        'takes a native zip by its %s header and shares it as one file',
        async (header) => {
            native.mockReturnValue(true)
            appShipsFilePlugins(true)
            ;(CapacitorHttp.request as jest.Mock).mockResolvedValue({
                status: 200,
                data: btoa('PK archive'),
                headers: {
                    [header]: 'application/zip',
                    'Content-Disposition': 'attachment; filename="peanut-activity_2025-03-01_2026-02-28.zip"',
                },
            })
            const file = await prepareStatement({ format: 'csv', locale: 'en' })
            expect(file.byYear).toBe(true)
            expect(file.blob.type).toBe('application/zip')

            expect(await saveStatement(file)).toBe('saved')
            expect(Filesystem.writeFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    path: expect.stringMatching(
                        /^statements\/[0-9a-f]{32}\/peanut-activity_2025-03-01_2026-02-28\.zip$/
                    ),
                    data: btoa('PK archive'),
                })
            )
            expect(Share.share).toHaveBeenCalledTimes(1)
        }
    )

    it('keeps the format of a native file that names no type', async () => {
        native.mockReturnValue(true)
        ;(CapacitorHttp.request as jest.Mock).mockResolvedValue({ status: 200, data: btoa('%PDF'), headers: {} })
        const file = await prepareStatement({ format: 'pdf', locale: 'en' })
        expect(file.byYear).toBe(false)
        expect(file.blob.type).toBe('application/pdf')
    })

    it('keeps server validation failures out of downloaded files', async () => {
        fetchMock.mockResolvedValue({
            ok: false,
            json: async () => ({ code: 'EXPORT_UNVERIFIED', reason: 'reward-credit-missing' }),
        })
        await expect(prepareStatement({ format: 'xlsx', locale: 'en' })).rejects.toMatchObject({
            message: 'EXPORT_UNVERIFIED',
            refusal: 'reward-credit-missing',
        })
        expect(downloadBlob).not.toHaveBeenCalled()
    })

    it('refuses a body that is not the requested file type', async () => {
        fetchMock.mockResolvedValue({
            ok: true,
            headers: { get: () => 'application/json' },
            blob: async () => new Blob(['{}']),
        })
        await expect(prepareStatement({ format: 'pdf', locale: 'en' })).rejects.toThrow('EXPORT_FAILED')
    })

    it('maps native status codes to the API codes', async () => {
        native.mockReturnValue(true)
        const request = CapacitorHttp.request as jest.Mock
        request.mockResolvedValueOnce({ status: 413, data: btoa('{}'), headers: {} })
        await expect(prepareStatement({ format: 'pdf', locale: 'en' })).rejects.toThrow('EXPORT_TOO_LARGE')
        request.mockResolvedValueOnce({
            status: 409,
            data: btoa(JSON.stringify({ code: 'EXPORT_UNVERIFIED', reason: 'balance-mismatch' })),
            headers: {},
        })
        await expect(prepareStatement({ format: 'pdf', locale: 'en' })).rejects.toMatchObject({
            message: 'EXPORT_UNVERIFIED',
            refusal: 'balance-mismatch',
        })
        request.mockResolvedValueOnce({ status: 429, data: btoa(JSON.stringify({ code: 'EXPORT_BUSY' })), headers: {} })
        await expect(prepareStatement({ format: 'pdf', locale: 'en' })).rejects.toThrow('EXPORT_BUSY')
        // the route's IP rate limit is a 429 too, with no export code: not a busy export
        request.mockResolvedValueOnce({
            status: 429,
            data: btoa(JSON.stringify({ statusCode: 429, error: 'Too Many Requests' })),
            headers: {},
        })
        await expect(prepareStatement({ format: 'pdf', locale: 'en' })).rejects.toThrow('EXPORT_FAILED')
    })

    it('fetches native XLSX as a binary with owner auth', async () => {
        native.mockReturnValue(true)
        ;(CapacitorHttp.request as jest.Mock).mockResolvedValue({
            status: 200,
            data: btoa('PK workbook'),
            headers: { 'Content-Disposition': 'attachment; filename="activity.xlsx"' },
        })
        const file = await prepareStatement({ format: 'xlsx', locale: 'en' })
        expect(CapacitorHttp.request).toHaveBeenCalledWith(
            expect.objectContaining({ responseType: 'arraybuffer', headers: { Authorization: 'Bearer owner-token' } })
        )
        expect(file.blob.type).toContain('spreadsheetml.sheet')
        expect(file.fileName).toBe('activity.xlsx')
        expect(downloadBlob).not.toHaveBeenCalled()
    })

    // a legacy native session keeps its JWT only in the OS cookie jar, which the
    // OS HTTP client attaches; no readable token must not stop the download
    it('sends the native request on the cookie transport when no bearer token is readable', async () => {
        native.mockReturnValue(true)
        mockAuthHeaders.mockReturnValueOnce({})
        ;(CapacitorHttp.request as jest.Mock).mockResolvedValue({ status: 200, data: btoa('%PDF'), headers: {} })
        const file = await prepareStatement({ format: 'pdf', locale: 'en' })
        expect(CapacitorHttp.request).toHaveBeenCalledWith(expect.objectContaining({ headers: {} }))
        expect(file.fileName).toBe('peanut-activity.pdf')
    })

    it('reports a signed-out native session as a plain failure', async () => {
        native.mockReturnValue(true)
        mockAuthHeaders.mockReturnValueOnce({})
        ;(CapacitorHttp.request as jest.Mock).mockResolvedValue({ status: 401, data: btoa('{}'), headers: {} })
        await expect(prepareStatement({ format: 'pdf', locale: 'en' })).rejects.toThrow('EXPORT_FAILED')
    })

    it('saves through the native file plugins when the app ships them', async () => {
        native.mockReturnValue(true)
        appShipsFilePlugins(true)
        const webShare = jest.fn()
        Object.defineProperty(navigator, 'share', { configurable: true, value: webShare })
        expect(await saveStatement({ blob: new Blob(['file']), fileName: 'activity.csv', byYear: false })).toBe('saved')
        // 'file' in base64, written under the statement's own name in a folder of its own
        expect(Filesystem.writeFile).toHaveBeenCalledWith({
            path: expect.stringMatching(/^statements\/[0-9a-f]{32}\/activity\.csv$/),
            directory: 'CACHE',
            data: 'ZmlsZQ==',
            recursive: true,
        })
        expect(Share.share).toHaveBeenCalledWith({ files: ['file:///cache/statements/activity.csv'] })
        expect(webShare).not.toHaveBeenCalled()
        expect(downloadBlob).not.toHaveBeenCalled()
    })

    it('hands a caller’s text to the native share sheet beside the file, and sends none by default', async () => {
        native.mockReturnValue(true)
        appShipsFilePlugins(true)
        const file = { blob: new Blob(['file']), fileName: 'poster.png', byYear: false }
        await saveStatement(file, 'Join me')
        await saveStatement(file)
        const [[withText], [alone]] = (Share.share as jest.Mock).mock.calls
        expect(withText).toEqual({ files: [expect.any(String)], text: 'Join me' })
        expect(Object.keys(alone)).toEqual(['files'])
    })

    it('does not claim success when the native plugin share sheet is dismissed', async () => {
        native.mockReturnValue(true)
        appShipsFilePlugins(true)
        ;(Share.share as jest.Mock).mockRejectedValue(new Error('Share canceled'))
        expect(await saveStatement({ blob: new Blob(['file']), fileName: 'activity.csv', byYear: false })).toBe(
            'cancelled'
        )
    })

    it('reports a native share that fails as a failure, not as a save', async () => {
        native.mockReturnValue(true)
        appShipsFilePlugins(true)
        ;(Share.share as jest.Mock).mockRejectedValue(new Error('No app can open this file'))
        await expect(
            saveStatement({ blob: new Blob(['file']), fileName: 'activity.csv', byYear: false })
        ).rejects.toThrow('No app can open this file')
    })

    it('gives the same statement saved twice two cache files, so the first share keeps its bytes', async () => {
        native.mockReturnValue(true)
        appShipsFilePlugins(true)
        await saveStatement({ blob: new Blob(['first']), fileName: 'activity.csv', byYear: false })
        await saveStatement({ blob: new Blob(['second']), fileName: 'activity.csv', byYear: false })
        const [first, second] = (Filesystem.writeFile as jest.Mock).mock.calls.map(([options]) => options.path)
        expect(first).not.toBe(second)
        expect(first.endsWith('/activity.csv') && second.endsWith('/activity.csv')).toBe(true)
    })

    it('removes saves older than a day from the cache, and keeps a recent one', async () => {
        native.mockReturnValue(true)
        appShipsFilePlugins(true)
        const hour = 60 * 60 * 1000
        ;(Filesystem.readdir as jest.Mock).mockResolvedValue({
            files: [
                { name: 'old-save', type: 'directory', mtime: Date.now() - 25 * hour },
                { name: 'recent-save', type: 'directory', mtime: Date.now() - hour },
            ],
        })
        await saveStatement({ blob: new Blob(['file']), fileName: 'activity.csv', byYear: false })
        expect(Filesystem.rmdir).toHaveBeenCalledTimes(1)
        expect(Filesystem.rmdir).toHaveBeenCalledWith({
            path: 'statements/old-save',
            directory: 'CACHE',
            recursive: true,
        })
    })

    it('keeps the web share sheet in an app built before the file plugins, and does not claim a cancelled one', async () => {
        native.mockReturnValue(true)
        appShipsFilePlugins(false)
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: jest.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError')),
        })
        expect(await saveStatement({ blob: new Blob(['file']), fileName: 'activity.csv', byYear: false })).toBe(
            'cancelled'
        )
        expect(downloadBlob).not.toHaveBeenCalled()
        expect(Share.share).not.toHaveBeenCalled()
    })

    it('fails explicitly when an app without the file plugins cannot share, rather than silently using an unsupported anchor', async () => {
        native.mockReturnValue(true)
        appShipsFilePlugins(false)
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false })
        await expect(
            saveStatement({ blob: new Blob(['file']), fileName: 'activity.csv', byYear: false })
        ).rejects.toThrow('EXPORT_SAVE_UNAVAILABLE')
    })
})

describe('the app’s Download', () => {
    const FILE = { blob: new Blob(['file']), fileName: 'activity.pdf', byYear: false }
    beforeEach(() => {
        native.mockReturnValue(true)
        appShipsFilePlugins(true)
    })

    it('puts the file in Documents on Android, with no share sheet', async () => {
        android.mockReturnValue(true)
        expect(await downloadStatement(FILE)).toBe('documents')
        expect(toDocuments).toHaveBeenCalledWith(FILE)
        expect(Share.share).not.toHaveBeenCalled()
    })

    it('opens the share sheet when Android cannot write to Documents, and does not call it a Documents save', async () => {
        android.mockReturnValue(true)
        toDocuments.mockResolvedValue('unavailable')
        expect(await downloadStatement(FILE)).toBe('saved')
        expect(Share.share).toHaveBeenCalledTimes(1)
    })

    it('opens the share sheet on iOS without trying Documents', async () => {
        expect(await downloadStatement(FILE)).toBe('saved')
        expect(toDocuments).not.toHaveBeenCalled()
        expect(Share.share).toHaveBeenCalledTimes(1)
    })

    it('reports a dismissed fallback share sheet as cancelled', async () => {
        android.mockReturnValue(true)
        toDocuments.mockResolvedValue('unavailable')
        ;(Share.share as jest.Mock).mockRejectedValue(new Error('Share canceled'))
        expect(await downloadStatement(FILE)).toBe('cancelled')
    })
})

describe('a busy export', () => {
    // the API's 429 while it renders two other statements
    const refused = (body: unknown) => ({ ok: false, json: async (): Promise<unknown> => body })
    const busyResponse = refused({ code: 'EXPORT_BUSY' })
    const request = { format: 'pdf', locale: 'en' } as const
    let random: jest.SpyInstance

    beforeEach(() => {
        jest.useFakeTimers()
        // no jitter, so the waits are exactly 2, 4, 6, 8 and 10 s
        random = jest.spyOn(Math, 'random').mockReturnValue(0.5)
    })
    afterEach(() => {
        jest.useRealTimers()
        random.mockRestore()
    })

    it('is tried again after a wait and returns the file once the API is free', async () => {
        fetchMock
            .mockResolvedValueOnce(busyResponse)
            .mockResolvedValueOnce(busyResponse)
            .mockResolvedValue(pdfResponse())
        const pending = prepareStatementWithBusyRetry(request, new AbortController().signal)

        await jest.advanceTimersByTimeAsync(1_999)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        await jest.advanceTimersByTimeAsync(1)
        expect(fetchMock).toHaveBeenCalledTimes(2)
        await jest.advanceTimersByTimeAsync(4_000)

        const file = await pending
        expect(file.fileName).toBe('peanut-activity.pdf')
        expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('ends in the busy error after about 30 s, one request at a time', async () => {
        let inFlight = 0
        let mostInFlight = 0
        fetchMock.mockImplementation(async () => {
            mostInFlight = Math.max(mostInFlight, ++inFlight)
            await Promise.resolve()
            inFlight--
            return busyResponse
        })
        const pending = prepareStatementWithBusyRetry(request, new AbortController().signal)
        const outcome = expect(pending).rejects.toThrow('EXPORT_BUSY')

        await jest.advanceTimersByTimeAsync(29_999)
        expect(fetchMock).toHaveBeenCalledTimes(5)
        await jest.advanceTimersByTimeAsync(1)
        await outcome
        // the first try and five more, never two at once
        expect(fetchMock).toHaveBeenCalledTimes(6)
        expect(mostInFlight).toBe(1)
    })

    it('moves each wait by at most a quarter second', async () => {
        random.mockReturnValue(0)
        fetchMock.mockResolvedValueOnce(busyResponse).mockResolvedValue(pdfResponse())
        const pending = prepareStatementWithBusyRetry(request, new AbortController().signal)
        await jest.advanceTimersByTimeAsync(1_749)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        await jest.advanceTimersByTimeAsync(1)
        await pending
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it.each([
        ['EXPORT_TOO_LARGE', refused({ code: 'EXPORT_TOO_LARGE' })],
        ['EXPORT_UNVERIFIED', refused({ code: 'EXPORT_UNVERIFIED' })],
        // a 5xx has no export code
        ['EXPORT_FAILED', refused(null)],
    ])('does not try %s again', async (code, response) => {
        fetchMock.mockResolvedValue(response)
        await expect(prepareStatementWithBusyRetry(request, new AbortController().signal)).rejects.toThrow(code)
        await jest.advanceTimersByTimeAsync(60_000)
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('retries a busy export in the app, and not the rate limit', async () => {
        native.mockReturnValue(true)
        const request429 = (body: unknown) => ({ status: 429, data: btoa(JSON.stringify(body)), headers: {} })
        const nativeRequest = CapacitorHttp.request as jest.Mock
        nativeRequest
            .mockResolvedValueOnce(request429({ code: 'EXPORT_BUSY' }))
            .mockResolvedValueOnce({ status: 200, data: btoa('%PDF'), headers: { 'content-type': 'application/pdf' } })
        const pending = prepareStatementWithBusyRetry(request, new AbortController().signal)
        await jest.advanceTimersByTimeAsync(2_000)
        expect((await pending).blob.type).toBe('application/pdf')
        expect(nativeRequest).toHaveBeenCalledTimes(2)

        nativeRequest.mockClear()
        nativeRequest.mockResolvedValue(request429({ statusCode: 429, error: 'Too Many Requests' }))
        await expect(prepareStatementWithBusyRetry(request, new AbortController().signal)).rejects.toThrow(
            'EXPORT_FAILED'
        )
        await jest.advanceTimersByTimeAsync(60_000)
        expect(nativeRequest).toHaveBeenCalledTimes(1)
    })

    it('stops trying when the user leaves', async () => {
        fetchMock.mockResolvedValue(busyResponse)
        const controller = new AbortController()
        const pending = prepareStatementWithBusyRetry(request, controller.signal)

        await jest.advanceTimersByTimeAsync(2_000)
        expect(fetchMock).toHaveBeenCalledTimes(2)
        controller.abort()
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
        await jest.advanceTimersByTimeAsync(60_000)
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })
})

describe('downloadFailure', () => {
    it('names the failure the page shows for each code', () => {
        expect(downloadFailure('EXPORT_TOO_LARGE')).toBe('tooLarge')
        expect(downloadFailure('EXPORT_UNVERIFIED')).toBe('unverified')
        expect(downloadFailure('EXPORT_BUSY')).toBe('busy')
        expect(downloadFailure('EXPORT_SAVE_UNAVAILABLE')).toBe('saveUnavailable')
        expect(downloadFailure('INVALID_RANGE')).toBe('failed')
        expect(downloadFailure('EXPORT_FAILED')).toBe('failed')
    })
})

it('opts out of transport draining and finishes a slow statement without regenerating it', async () => {
    jest.useFakeTimers()
    try {
        let finish!: (blob: Blob) => void
        const blob = new Blob(['large statement'], { type: 'application/pdf' })
        fetchMock.mockResolvedValue({
            ...pdfResponse(),
            blob: () =>
                new Promise<Blob>((resolve) => {
                    finish = resolve
                }),
        })
        const pending = prepareStatement({ format: 'pdf', locale: 'en' })
        await jest.advanceTimersByTimeAsync(60_001)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(fetchMock).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ drainResponseBody: false })
        )
        finish(blob)
        const result = await pending
        expect(result.blob).toBe(blob)
        expect(result.fileName).toBe('peanut-activity.pdf')
        expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
        jest.useRealTimers()
    }
})
