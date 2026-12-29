import { toBlob } from 'html-to-image'
import { DeviceType, detectDeviceType } from '@/hooks/useGetDeviceType'
import { isAndroidNativeBridge, isCapacitor } from '@/utils/capacitor'
import { downloadStatement, saveStatement } from '@/features/statements/statementDownload.utils'

export const POSTER_WIDTH = 1080
export const POSTER_HEIGHT = 1920
export const POSTER_FILE_NAME = 'peanut-wrapped-2026.png'

export type DeliveryOutcome = 'saved' | 'shared' | 'cancelled'

async function settleAssets(node: HTMLElement): Promise<void> {
    await Promise.all([
        typeof document !== 'undefined' ? document.fonts?.ready : undefined,
        ...Array.from(node.querySelectorAll('img'), (img) =>
            typeof img.decode === 'function' ? img.decode() : undefined
        ),
    ])
}

// Scale the clone itself so WebKit does not stretch a small raster.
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
    // Warm WebKit’s image cache to avoid missing stickers.
    await toBlob(node, options)
    const blob = await toBlob(node, options)
    if (!blob) throw new Error('Wrapped poster capture returned no image')
    return blob
}

function hasNativePlugin(name: string): boolean {
    return !!window.Capacitor?.isPluginAvailable?.(name)
}

const hasNativeSheet = () => isCapacitor() && hasNativePlugin('Filesystem') && hasNativePlugin('Share')

export function canSharePoster(file: File): boolean {
    if (typeof navigator === 'undefined') return false
    if (hasNativeSheet()) return true
    return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] })
}

// Apple's share sheet lists only the apps that take every item, and Instagram and TikTok take no text.
// So on iPhone, iPad and Safari the picture goes alone.
export function canShareText(file: File, text: string): boolean {
    if (!canSharePoster(file)) return false
    if (isCapacitor()) return hasNativeSheet() && isAndroidNativeBridge()
    const safari = /Safari\//.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent)
    return detectDeviceType() !== DeviceType.IOS && !safari && navigator.canShare({ files: [file], text })
}

// iOS Save and Share open the same sheet. Only Android can also write to Documents.
export function canSavePoster(): boolean {
    if (!isCapacitor()) return true
    return isAndroidNativeBridge() && hasNativePlugin('Filesystem')
}

// No title: Safari sends it as text. No await before navigator.share so the tap stays active.
export async function sharePoster(file: File, text?: string): Promise<DeliveryOutcome> {
    if (isCapacitor()) {
        const outcome = await saveStatement({ blob: file, fileName: file.name, byYear: false }, text)
        return outcome === 'cancelled' ? 'cancelled' : 'shared'
    }
    try {
        await navigator.share(text ? { files: [file], text } : { files: [file] })
    } catch (error) {
        if ((error as Error | undefined)?.name === 'AbortError') return 'cancelled'
        throw error
    }
    return 'shared'
}

export async function savePoster(file: File): Promise<DeliveryOutcome> {
    const outcome = await downloadStatement({ blob: file, fileName: file.name, byYear: false })
    if (outcome === 'cancelled') return outcome
    // Android falls back to the share sheet when writing to Documents fails.
    return isCapacitor() && outcome !== 'documents' ? 'shared' : 'saved'
}
