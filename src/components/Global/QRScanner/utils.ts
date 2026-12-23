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

// scanImage rejects when the image holds no readable QR, and that is the only
// failure a user can act on (pick another image), so every rejection reads as
// "no QR found".
export async function decodeQrImage(file: File): Promise<string | null> {
    try {
        const { data } = await QrScannerLib.scanImage(file, { returnDetailedScanResult: true })
        return data.trim() || null
    } catch {
        return null
    }
}
