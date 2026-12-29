import { captureException } from '@sentry/nextjs'
import QrScannerLib from 'qr-scanner'
import { decodeQrImage, qrTelemetry, reportQrScanError } from '../utils'

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
// jsdom has no canvas to decode with; the library boundary stands in
jest.mock('qr-scanner', () => ({ __esModule: true, default: { scanImage: jest.fn() } }))
const mockCaptureException = jest.mocked(captureException)
beforeEach(() => jest.clearAllMocks())

it.each([
    ['pix', '000201010212260014br.gov.bcb.pix' + 'private-bank-value'.repeat(5), '64-255'],
    ['pix', '000201010212260014BR.GOV.BCB.PIX', '1-63'],
    ['emv', '0002010014com.mercadolibreprivate-merchant', '1-63'],
    ['url', 'https://peanut.me/claim?id=42#p=secret', '1-63'],
    ['base64-like', 'cHJpdmF0ZS1wYXltZW50'.repeat(22) + 'AAAA', '256-1023'],
    ['other', 'private-user@example.test', '1-63'],
    ['other', '', 'empty'],
])('reports only finite metadata for %s', (kind, payload, bucket) => {
    reportQrScanError(payload)
    const [error, context] = mockCaptureException.mock.calls[0]
    expect(error).toEqual(new Error('QR scan processing failed'))
    expect(error).not.toHaveProperty('cause')
    expect(context).toEqual({
        tags: { error_type: 'qr_scan_processing' },
        extra: { qrKind: kind, qrLengthBucket: bucket },
    })
    expect(context).not.toHaveProperty('extra.qrPayload')
    if (payload) expect(JSON.stringify(context)).not.toContain(payload)
})

it('coarsens long payloads without retaining identifiers or exact lengths', () => {
    expect(qrTelemetry('sensitive '.repeat(200))).toEqual({ qrKind: 'other', qrLengthBucket: '1024+' })
})

describe('decodeQrImage', () => {
    const mockScanImage = QrScannerLib.scanImage as unknown as jest.Mock
    const bitmapOf = (width: number, height: number) => ({ width, height, close: jest.fn() })

    it('draws a 48 MP portrait photo at 1600 px on its long side, not at full size', async () => {
        const photo = bitmapOf(6000, 8000)
        global.createImageBitmap = jest.fn().mockResolvedValue(photo)
        mockScanImage.mockResolvedValue({ data: ' 000201pix ', cornerPoints: [] })

        await expect(decodeQrImage(new File(['jpeg'], 'IMG_0001.jpg', { type: 'image/jpeg' }))).resolves.toBe(
            '000201pix'
        )
        expect(mockScanImage).toHaveBeenCalledWith(photo, {
            scanRegion: { x: 0, y: 0, width: 6000, height: 8000, downScaledWidth: 1200, downScaledHeight: 1600 },
            returnDetailedScanResult: true,
        })
        expect(photo.close).toHaveBeenCalled()
    })

    it('keeps a screenshot smaller than the cap at its own size', async () => {
        global.createImageBitmap = jest.fn().mockResolvedValue(bitmapOf(750, 1334))
        mockScanImage.mockResolvedValue({ data: 'x', cornerPoints: [] })
        await decodeQrImage(new File(['png'], 'shot.png', { type: 'image/png' }))
        expect(mockScanImage.mock.calls[0][1].scanRegion).toMatchObject({
            downScaledWidth: 750,
            downScaledHeight: 1334,
        })
    })

    it('an image the browser cannot open reads as no QR', async () => {
        global.createImageBitmap = jest
            .fn()
            .mockRejectedValue(new DOMException('The source image could not be decoded.'))
        await expect(decodeQrImage(new File(['heic'], 'IMG.heic', { type: 'image/heic' }))).resolves.toBeNull()
        expect(mockScanImage).not.toHaveBeenCalled()
    })
})
