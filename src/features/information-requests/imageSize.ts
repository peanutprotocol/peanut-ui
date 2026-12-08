/**
 * The pixel size of a picked JPG or PNG, read in the browser; null when the browser cannot decode it, and the
 * API then decides (a HEIC photo is never measured here).
 */
export async function imageSize(file: Blob): Promise<{ width: number; height: number } | null> {
    if (typeof createImageBitmap !== 'function') return null
    try {
        const bitmap = await createImageBitmap(file)
        const size = { width: bitmap.width, height: bitmap.height }
        bitmap.close()
        return size
    } catch {
        return null
    }
}
