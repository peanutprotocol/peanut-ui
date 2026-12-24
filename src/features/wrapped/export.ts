import { toBlob } from 'html-to-image'
import { isAndroidNativeBridge, isCapacitor } from '@/utils/capacitor'
import { downloadStatement, saveStatement } from '@/features/statements/statementDownload.utils'

/** Story size: 9:16 portrait, the size Instagram and WhatsApp stories expect. */
export const POSTER_WIDTH = 1080
export const POSTER_HEIGHT = 1920
/** Neutral on purpose: the name says nothing about the user. */
export const POSTER_FILE_NAME = 'peanut-wrapped-2026.png'

export type DeliveryOutcome = 'done' | 'cancelled'

/** Waits for the web fonts and every poster image, so the capture does not miss them. */
async function settleAssets(node: HTMLElement): Promise<void> {
    await Promise.all([
        typeof document !== 'undefined' ? document.fonts?.ready : undefined,
        ...Array.from(node.querySelectorAll('img'), (img) =>
            typeof img.decode === 'function' ? img.decode() : undefined
        ),
    ])
}

/**
 * Renders the poster node to a 1080 × 1920 PNG. The clone is scaled with a CSS
 * transform, not drawn small and stretched, so text and art stay sharp in
 * every browser (WebKit rasterizes a stretched SVG at its small size).
 */
export async function renderPosterPng(node: HTMLElement): Promise<Blob> {
    await settleAssets(node)
    const width = node.offsetWidth
    const height = node.offsetHeight
    if (!width || !height) throw new Error('Wrapped poster has no layout size')
    const scale = POSTER_WIDTH / width
    const options = {
        width: POSTER_WIDTH,
        height: POSTER_HEIGHT,
        pixelRatio: 1,
        style: {
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            width: `${width}px`,
            height: `${height}px`,
        },
    }
    // WebKit can leave images out of the first capture of a node; the first
    // pass warms its image cache and the second one is kept
    await toBlob(node, options)
    const blob = await toBlob(node, options)
    if (!blob) throw new Error('Wrapped poster capture returned no image')
    return blob
}

function hasNativePlugin(name: string): boolean {
    return !!window.Capacitor?.isPluginAvailable?.(name)
}

/** Whether Share can hand this file to the system share sheet. */
export function canSharePoster(file: File): boolean {
    if (typeof navigator === 'undefined') return false
    if (isCapacitor() && hasNativePlugin('Filesystem') && hasNativePlugin('Share')) return true
    return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] })
}

/**
 * Whether Save puts the file on the device without a share sheet: a download
 * on the web, the Documents folder on Android. The iOS app has no such folder
 * and its Save would open the same sheet as Share, so it shows Share only.
 */
export function canSavePoster(): boolean {
    if (!isCapacitor()) return true
    return isAndroidNativeBridge() && hasNativePlugin('Filesystem')
}

/**
 * Opens the system share sheet with the image only: no text and no link, so
 * nothing but the poster leaves the app. On the web `navigator.share` runs
 * before any await, inside the tap's user activation.
 */
export async function sharePoster(file: File, title: string): Promise<DeliveryOutcome> {
    if (isCapacitor()) {
        const outcome = await saveStatement({ blob: file, fileName: file.name, byYear: false })
        return outcome === 'cancelled' ? 'cancelled' : 'done'
    }
    try {
        await navigator.share({ files: [file], title })
    } catch (error) {
        if ((error as Error | undefined)?.name === 'AbortError') return 'cancelled'
        throw error
    }
    return 'done'
}

/** Saves the file to the device: a download on the web, the Documents folder on Android. */
export async function savePoster(file: File): Promise<DeliveryOutcome> {
    const outcome = await downloadStatement({ blob: file, fileName: file.name, byYear: false })
    return outcome === 'cancelled' ? 'cancelled' : 'done'
}
