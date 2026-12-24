import QrScannerLib from 'qr-scanner'
import { captureException } from '@sentry/nextjs'
import { pixQrHost } from '@/utils/pix-qr-host'

export function qrTelemetry(data: string) {
    const qrKind = data.startsWith('000201')
        ? data.toLowerCase().includes('br.gov.bcb.pix')
            ? 'pix'
            : 'emv'
        : /^https?:\/\//i.test(data)
          ? 'url'
          : data.length > 0 && data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(data)
            ? 'base64-like'
            : 'other'
    const qrLengthBucket =
        data.length === 0
            ? 'empty'
            : data.length < 64
              ? '1-63'
              : data.length < 256
                ? '64-255'
                : data.length < 1024
                  ? '256-1023'
                  : '1024+'
    return { qrKind, qrLengthBucket, ...(qrKind === 'pix' ? { pix_qr_host: pixQrHost(data) } : {}) }
}

export function reportQrScanError(data: string): void {
    const { qrKind, qrLengthBucket } = qrTelemetry(data)
    captureException(new Error('QR scan processing failed'), {
        tags: { error_type: 'qr_scan_processing' },
        extra: { qrKind, qrLengthBucket },
    })
}

// A QR in a 12-48 MP phone photo is still hundreds of pixels wide at this
// size. At full size the decode is slow, can hit qr-scanner's 10 s worker
// timeout and can pass iOS's canvas size limit.
export const MAX_DECODE_SIDE_PX = 1600

/** The whole image, drawn no larger than MAX_DECODE_SIDE_PX on its long side. */
export function downscaledScanRegion(width: number, height: number): QrScannerLib.ScanRegion {
    const scale = Math.min(1, MAX_DECODE_SIDE_PX / Math.max(width, height))
    return {
        x: 0,
        y: 0,
        width,
        height,
        downScaledWidth: Math.round(width * scale),
        downScaledHeight: Math.round(height * scale),
    }
}

// scanImage rejects when the image holds no readable QR, and that is the only
// failure a user can act on (pick another image), so every rejection reads as
// "no QR found".
export async function decodeQrImage(file: File): Promise<string | null> {
    let bitmap: ImageBitmap | null = null
    try {
        // decoded once here; scanImage draws the bitmap without decoding the file again
        bitmap = await createImageBitmap(file)
        const { data } = await QrScannerLib.scanImage(bitmap, {
            scanRegion: downscaledScanRegion(bitmap.width, bitmap.height),
            returnDetailedScanResult: true,
        })
        return data.trim() || null
    } catch {
        return null
    } finally {
        bitmap?.close()
    }
}
